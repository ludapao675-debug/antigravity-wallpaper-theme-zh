'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {parseRange, checkedFile, createMediaServer} = require('../daemon/media');
const {ImportStore, MAX_SIZE} = require('../daemon/imports');
const {StaticFolder} = require('../daemon/static-folder');
const {configStore} = require('../daemon/preferences');
const {trustedTarget, trustedDocument} = require('../daemon/attachment');

async function temporary(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-theme-fixture-'));
    t.after(() => fs.rm(root, {recursive:true, force:true}));
    return root;
}
test('Range suffix, open end, clamping and malformed requests', () => {
    assert.deepEqual(parseRange('bytes=-4', 10), {start:6,end:9});
    assert.deepEqual(parseRange('bytes=2-', 10), {start:2,end:9});
    assert.deepEqual(parseRange('bytes=2-15', 10), {start:2,end:9});
    for (const range of ['bytes=-0','bytes=10-','bytes=5-2','bytes=-','bytes=1-2,4-5','foo']) assert.throws(() => parseRange(range,10));
});
test('media stays under the item after canonicalizing junctions', async t => {
    const root = await temporary(t);
    const item = path.join(root, '1');
    await fs.mkdir(item);
    const other = path.join(root,'12');
    await fs.mkdir(other);
    await fs.writeFile(path.join(other,'test.jpg'),'bytes');
    await fs.symlink(other,path.join(item,'link'),'junction');
    for (const file of ['../12/test.jpg','link/test.jpg','../12','C:temp','file.jpg:secret']) {
        await assert.rejects(checkedFile(root, '1', file));
    }
});
test('session-scoped media supports GET, HEAD and slices with no HTTP controls', async t => {
    const root = await temporary(t);
    const file = path.join(root,'file');
    await fs.writeFile(file,'padding123456after');
    const server = createMediaServer({token:'xyz', resolve:async (id,rel) => {
        assert.equal(id,'12');assert.equal(rel,'clip.mp4');
        return {path:file, offset:7, length:6, mime:'video/mp4'};
    }});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
    const origin = 'http://127.0.0.1:'+server.address().port;
    const url = origin+'/xyz/we/12/clip.mp4';
    const res = await fetch(url, {headers:{range:'bytes=-3'}});
    assert.equal(res.status,206);assert.equal(await res.text(),'456');
    assert.equal(res.headers.get('content-range'),'bytes 3-5/6');
    const head = await fetch(url, {method:'HEAD', headers:{range:'bytes=0-1'}});
    assert.equal(head.headers.get('content-length'),'2');assert.equal(await head.text(),'');
    assert.equal((await fetch(url,{headers:{range:'bytes=6-'}})).status,416);
    assert.equal((await fetch(origin+'/we/12/clip.mp4')).status,404);
    assert.equal((await fetch(origin+'/xyz/api/theme/kill')).status,404);
    assert.equal((await fetch(url,{method:'POST'})).status,405);
});
test('video chunk import validates size, sequence, signatures and survives restart', async t => {
    const root = await temporary(t);
    const store = new ImportStore(root);
    t.after(()=>store.close());
    const bytes = Buffer.from('000000186674797069736f6d0000000069736f6d69736f32','hex');
    await assert.rejects(store.start({name:'bad.mp4',size:MAX_SIZE+1,type:'video/mp4'}));
    await assert.rejects(store.start({name:'../outside.mp4',size:24,type:'video/mp4'}));
    const {uploadId} = await store.start({name:'视频.mp4',size:bytes.length,type:'video/mp4'});
    await assert.rejects(store.append({uploadId,offset:1,base64:bytes.toString('base64')}));
    await assert.rejects(store.finish({uploadId}));
    await store.append({uploadId,offset:0,base64:bytes.toString('base64')});
    const {item} = await store.finish({uploadId});
    assert.equal(item.title,'视频.mp4');assert.equal(item.type,'video');assert.equal(item.size,24);
    assert.deepEqual((await new ImportStore(root).list()).items,[item]);
    const bad = await store.start({name:'fake.webm',size:10,type:'video/webm'});
    await store.append({...bad,offset:0,base64:Buffer.alloc(10).toString('base64')});
    await assert.rejects(store.finish(bad));
    await store.abort(bad);
});
test('canceling uploads while video chunks are being written frees all queue slots', async t => {
    const root = await temporary(t);
    const store = new ImportStore(root);
    const input = {name:'video.mp4',size:1024*1024,type:'video/mp4'};
    const base64 = Buffer.alloc(256*1024).toString('base64');
    try {
        const uploads = await Promise.all(Array.from({length:3},()=>store.start(input)));
        for (const {uploadId} of uploads) {
            const responses=await Promise.all([store.append({uploadId,offset:0,base64}),store.abort({uploadId})]);
            assert.deepEqual(responses,[{ok:true},{ok:true}]);
        }
        assert.deepEqual(await fs.readdir(root),[]);
        const next = await store.start(input);
        assert.ok(next.uploadId);
        await store.abort(next);
    } finally {await store.close();}
});
test('new and existing imports keep separate covers and deleting a copy is idempotent', async t => {
    const root = await temporary(t);
    const imports = path.join(root,'imports');
    const store = new ImportStore(imports);
    t.after(()=>store.close());
    const bytes = Buffer.from('000000186674797069736f6d0000000069736f6d69736f32','hex');
    const cover = 'UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoQABAAAMAWJaACdLoB+AH4AAPIAP7y63/9tDOqEv+Cb/7/VeL+B/64AAA=';
    const original = path.join(root,'original.mp4');
    await fs.writeFile(original,bytes);
    async function importVideo(name, preview) {
        const {uploadId}=await store.start({name,size:bytes.length,type:'video/mp4'});
        await store.append({uploadId,offset:0,base64:bytes.toString('base64')});
        return (await store.finish({uploadId,cover:preview})).item;
    }
    const newVideo=await importVideo('new.mp4',cover);
    assert.equal(newVideo.previewFile,'cover.webp');
    const oldVideo=await importVideo('old.mp4');
    assert.equal(oldVideo.previewFile,undefined);
    await assert.rejects(store.saveCover({id:oldVideo.id,cover:bytes.toString('base64')}));
    assert.deepEqual(await store.saveCover({id:oldVideo.id,cover}),{ok:true,previewFile:'cover.webp'});
    const fromDisk=await new ImportStore(imports).list();
    assert.equal(fromDisk.items.length,2);
    for (const item of fromDisk.items) {
        assert.equal(item.previewFile,'cover.webp');
        assert.deepEqual(await fs.readFile(path.join(imports,item.id,item.previewFile)),Buffer.from(cover,'base64'));
    }
    const linkedId='import-00000000000000000000000000000000';
    await fs.symlink(root,path.join(imports,linkedId),'junction');
    await assert.rejects(store.remove({id:linkedId}));
    await assert.rejects(store.remove({id:'../original.mp4'}));
    const removals=await Promise.all([store.remove({id:oldVideo.id}),store.remove({id:oldVideo.id})]);
    assert.deepEqual(removals.map(result=>result.removed),[true,false]);
    assert.deepEqual((await store.list()).items,[newVideo]);
    assert.deepEqual(await fs.readFile(original),bytes);
    await assert.rejects(fs.stat(path.join(imports,oldVideo.id)),{code:'ENOENT'});
});
test('invalid config is preserved and a later save merges old preferences', async t => {
    const root = await temporary(t);
    const file = path.join(root,'theme_config.json');
    const store = configStore(file);
    await fs.writeFile(file,'{oops');
    assert.deepEqual(store.read(),{});
    store.save({themeName:'legacy'});
    assert.ok((await fs.readdir(root)).some(x=>x.includes('.corrupt-')));
    store.save({performanceMode:'quality',palette:{primary:'#ffffff',secondary:'#000000'},workshop:{favorites:['a'],recent:[],profiles:[]}});
    assert.equal(store.read().themeName,'legacy');
    assert.equal(store.read().palette.primary,'#ffffff');
    assert.throws(()=>store.save({performanceMode:'unsafe'}));
});
test('typography preferences persist through the save whitelist', async t => {
    const root = await temporary(t);
    const store = configStore(path.join(root,'theme_config.json'));
    const typo = {fontFamily:'songti', fontSize:16, lineHeight:1.6, letterSpacing:0.5, paragraphSpacing:12, chatWidth:900};
    store.save(typo);
    assert.deepEqual(store.read(), typo);
    store.save({dimming:60});
    assert.equal(store.read().fontSize,16);
    assert.equal(store.read().fontFamily,'songti');
});
test('static uploads preserve original image bytes and retain layout and rotation preferences', async t => {
    const root=await temporary(t);
    const images=new ImportStore(path.join(root,'images'),{type:'image'});
    t.after(()=>images.close());
    const original=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Wn4QAAAAASUVORK5CYII=','base64');
    const {uploadId}=await images.start({name:'原图.png',size:original.length,type:'image/png'});
    await images.append({uploadId,offset:0,base64:original.toString('base64')});
    const {item}=await images.finish({uploadId});
    assert.match(item.id,/^still-/);
    assert.deepEqual(await fs.readFile(path.join(images.root,item.id,item.relFile)),original);
    const prefs=configStore(path.join(root,'theme_config.json'));
    const settings={staticWallpaper:{id:item.id,title:item.title,relFile:item.relFile},staticLayout:'center',staticInterval:5,staticOrder:'random'};
    prefs.save(settings);
    assert.deepEqual(prefs.read(),settings);
    assert.throws(()=>prefs.save({staticLayout:'invalid'}));
    assert.throws(()=>prefs.save({staticWallpaper:{...settings.staticWallpaper,relFile:'../other.png'}}));
});
test('an approved wallpaper folder persists across restarts and never serves a different directory', async t => {
    const root=await temporary(t);
    const collection=path.join(root,'桌面图库'),empty=path.join(root,'空文件夹');
    await fs.mkdir(collection);
    await fs.mkdir(empty);
    await fs.writeFile(path.join(collection,'10.png'),'ten');
    await fs.writeFile(path.join(collection,'2.jpg'),'two');
    await fs.writeFile(path.join(collection,'ignore.txt'),'unlisted');
    await fs.symlink(root,path.join(collection,'escape.png'),'junction');
    let chosen=collection;
    const index=path.join(root,'folder.json');
    const library=new StaticFolder(index,async()=>chosen);
    const picked=await library.pick();
    assert.equal(picked.name,'桌面图库');
    assert.deepEqual(picked.items.map(item=>item.title),['2.jpg','10.png']);
    const restart=new StaticFolder(index,async()=>chosen);
    assert.deepEqual((await restart.list()).items,picked.items);
    const media=await restart.media(picked.items[0].id,'image');
    assert.equal(media.mime,'image/jpeg');
    assert.equal(await fs.readFile(media.path,'utf8'),'two');
    await assert.rejects(restart.media(picked.items[0].id,'../ignore.txt'));
    await fs.writeFile(path.join(collection,'3.webp'),'three');
    assert.deepEqual((await restart.list(true)).items.map(item=>item.title),['2.jpg','3.webp','10.png']);
    chosen=empty;
    assert.equal((await restart.pick()).empty,true);
    chosen='';
    assert.equal((await restart.pick()).canceled,true);
    assert.equal((await restart.list()).name,'桌面图库');
});
test('attach authorization checks pinned frontend origin, main route and debugger endpoint', () => {
    const url='https://127.0.0.1:51333';
    const target={id:'ABC',type:'page',url:url+'/',webSocketDebuggerUrl:'ws://127.0.0.1:51111/devtools/page/ABC'};
    assert.ok(trustedTarget(target,51111,new Set([url])));
    assert.ok(trustedDocument(url+'/c/981c99e1-0dc5-48e4-a9c5-a8171199c171',url));
    assert.equal(trustedDocument(url+'/we/42/index.html',url),false);
    assert.equal(trustedTarget({...target,url:'https://example.org/workbench'},51111,new Set([url])),false);
    assert.equal(trustedTarget(target,51111,new Set()),false);
    assert.equal(trustedTarget({...target,webSocketDebuggerUrl:'ws://127.0.0.1:51112/devtools/page/ABC'},51111,new Set([url])),false);
});

test('Windows distinguishes a reused process ID from an active workshop', {skip:process.platform!=='win32'}, async t => {
    const {spawn} = require('node:child_process');
    const {once} = require('node:events');
    const {setTimeout:delay} = require('node:timers/promises');
    const root = await temporary(t);
    const file = path.join(root,'daemon.pid');
    await fs.cp(path.resolve(__dirname,'../daemon'),path.join(root,'daemon'),{recursive:true});
    const start = () => spawn(process.execPath,['daemon/theme_daemon.js'],{
        cwd:root, windowsHide:true, stdio:'ignore', timeout:15000,
        env:{...process.env, AGY_PORT_FILE:path.join(root,'port'), AGY_CONFIG_PATH:path.join(root,'config.json'),
            AGY_ENABLE_MARKER:'', ANTIGRAVITY_SIDECAR_WEB_PORT:''}
    });
    // 让锁先于测试进程存在，模拟 Windows 把旧号码分给了其他进程。
    await fs.writeFile(file,String(process.pid));
    await fs.utimes(file,1,1);
    const first = start();
    try {
        for (let i=0;i<100 && first.exitCode===null;i++) {
            if (await fs.readFile(file,'utf8').catch(()=>'')===String(first.pid)) break;
            await delay(80);
        }
        assert.equal(await fs.readFile(file,'utf8'),String(first.pid));
        const second = start();
        const [code] = await once(second,'exit');
        assert.equal(code,0);
        assert.equal(first.exitCode,null);
        assert.equal(await fs.readFile(file,'utf8'),String(first.pid));
    } finally {
        if (first.exitCode===null && first.signalCode===null) {
            const closed = once(first,'close');
            first.kill();
            await closed;
        }
    }
});
