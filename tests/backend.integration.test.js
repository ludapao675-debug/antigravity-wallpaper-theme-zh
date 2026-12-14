'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

for (const scheme of ['https', 'http']) test(scheme + ': daemon starts private media, verifies the desktop main frame, and detaches on marker removal', async t => {
    // The former daemon ran immediately on require, which is inappropriate in this fixture.
    const daemonPath = require.resolve('../daemon/theme_daemon');
    assert.match(await fs.readFile(daemonPath, 'utf8'), /require\.main === module/);
    const {createDaemon} = require(daemonPath);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-daemon-integration-'));
    const origin = scheme + '://127.0.0.1:51001';
    const browser = '/devtools/browser/01234567-abcd-abcd-abcd-0123456789ab';
    const portFile = path.join(root, 'port');
    const frontendLog = path.join(root, 'main.log');
    const enableMarker = path.join(root, 'enabled.json');
    const configFile = path.join(root, 'theme.json');
    const workshop = path.join(root, 'workshop');
    const pictures = path.join(root, '图片');
    const commands = [];
    let currentSocket;
    let debuggerVerified = false;
    let usableMainFrame = false;
    let mainPath = '/customizations/installed';
    let versionRequests = 0;

    const discovery = http.createServer((req, res) => {
        const base = `ws://127.0.0.1:${discovery.address().port}`;
        const url = origin + mainPath;
        let body;
        if (req.url === '/json/version') {
            ++versionRequests;
            body = {webSocketDebuggerUrl: base + (debuggerVerified ? browser : '/wrong-browser')};
        }
        else if (req.url === '/json/list') body = [
            {id:'OTHER', type:'page', url:'https://127.0.0.1:51002/', webSocketDebuggerUrl:base+'/devtools/page/OTHER'},
            {id:'PAGE', type:'page', url, webSocketDebuggerUrl:base+'/devtools/page/PAGE'},
        ];
        else return res.writeHead(404).end();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
    });
    await new Promise(resolve => discovery.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        discovery.closeAllConnections();
        await new Promise(resolve => discovery.close(resolve));
        await fs.rm(root, {recursive:true, force:true});
    });

    class MockSocket extends EventTarget {
        constructor(url) {
            super();
            assert.match(url, /\/devtools\/page\/PAGE$/);
            this.readyState = 0;
            currentSocket = this;
            queueMicrotask(() => {
                this.readyState = 1;
                this.dispatchEvent(new Event('open'));
            });
        }
        message(message) {
            this.dispatchEvent(new MessageEvent('message', {data:JSON.stringify(message)}));
        }
        send(source) {
            const command = JSON.parse(source);
            commands.push(command);
            const result = command.method === 'Page.getFrameTree'
                ? {frameTree:{frame:{id:'main', url:usableMainFrame ? origin + mainPath : 'https://127.0.0.1:51002/'}}}
                : {};
            queueMicrotask(() => {
                if (command.method === 'Runtime.enable') {
                    for (const [id, frameId] of [[2,'subframe'], [1,'main']]) {
                        this.message({method:'Runtime.executionContextCreated', params:{context:{id, uniqueId:frameId, origin, auxData:{isDefault:true, frameId}}}});
                    }
                }
                this.message({id:command.id, result});
            });
        }
        close() {
            this.readyState = 3;
            this.dispatchEvent(new Event('close'));
        }
    }

    await fs.mkdir(path.join(root,'dist','assets'), {recursive:true});
    await fs.mkdir(path.join(workshop,'123'), {recursive:true});
    await fs.mkdir(pictures);
    const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkioAAAAASUVORK5CYII=', 'base64');
    await fs.writeFile(path.join(pictures, '原图.png'), picture);
    const existingWorkshop = process.env.AGY_WE_WORKSHOP_DIR;
    process.env.AGY_WE_WORKSHOP_DIR = workshop;
    t.after(() => {
        if (existingWorkshop===undefined) delete process.env.AGY_WE_WORKSHOP_DIR;
        else process.env.AGY_WE_WORKSHOP_DIR=existingWorkshop;
    });
    await fs.writeFile(path.join(workshop,'123','project.json'), JSON.stringify({type:'video',title:'Fixture',file:'clip.mp4'}));
    await fs.writeFile(path.join(workshop,'123','clip.mp4'), 'catalog clip');
    await fs.writeFile(path.join(root,'dist','theme_payload.js'), 'window.themeFixture = true;');
    const asset = 'wallpaper-0123456789abcdef.webp';
    await fs.writeFile(path.join(root,'dist','assets',asset), 'fixture');
    await fs.writeFile(portFile, `${discovery.address().port}\n${browser}\n`);
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,23).replace('T',' ');
    const record = stamp => `[${stamp}] [info]  [AuthBootstrap] Loading Hub window URL: ${origin}/#t=REDACTED\n`;
    await fs.writeFile(frontendLog, record(local));
    await fs.writeFile(enableMarker, JSON.stringify({owner:'ludapao-theme-workshop', daemon:daemonPath}));

    const app = createDaemon({
        root, configFile, portFile, frontendLog, enableMarker, pickWallpaperFolder:async () => pictures,
        WebSocketImpl:MockSocket, pollMs:25, log() {}
    });
    await app.start();
    t.after(() => app.stop());
    async function until(predicate) {
        for (let i = 0; i < 100; i++) {
            const result = predicate();
            if (result) return result;
            await delay(20);
        }
        assert.fail('Daemon did not reach expected state');
    }

    await delay(70);
    assert.equal(commands.length, 0);
    await fs.writeFile(frontendLog, record('2000-01-01 00:00:00.000'));
    debuggerVerified = true;
    await delay(100);
    assert.equal(commands.length, 0);
    await fs.writeFile(frontendLog, record(local));
    await until(() => commands.some(c => c.method === 'Page.getFrameTree'));
    assert.equal(commands.some(c => c.method === 'Runtime.addBinding'), false);
    usableMainFrame = true;
    const injection = await until(() => commands.find(c => c.params.expression?.includes('window.themeFixture')));
    assert.equal(injection.params.uniqueContextId, 'main');
    assert.equal(commands.some(c => c.method === 'Page.setBypassCSP'), false);
    const mediaBase = JSON.parse(injection.params.expression.match(/window\.__AGY_MEDIA_BASE__ = ([^\n]+);/)[1]);
    const media = await fetch(`${mediaBase}/assets/${asset}`);
    assert.equal(await media.text(),'fixture');
    assert.equal((await fetch(`${mediaBase}/api/theme/import/list`)).status, 404);
    assert.equal((await fetch(`${mediaBase}/assets/${asset}`, {headers:{origin:'https://example.invalid'}})).status, 403);
    const corsAsset = await fetch(`${mediaBase}/assets/${asset}`, {headers:{origin}});
    assert.equal(corsAsset.headers.get('access-control-allow-origin'), origin);
    await corsAsset.arrayBuffer();

    function bind(id, name, data) {
        currentSocket.message({method:'Runtime.bindingCalled', params:{executionContextId:id, name, payload:JSON.stringify(data)}});
    }
    bind(2, 'agySaveThemeConfig', {performanceMode:'quality'});
    await assert.rejects(fs.stat(configFile), {code:'ENOENT'});
    bind(1, 'agySaveThemeConfig', {performanceMode:'balanced'});
    assert.equal(JSON.parse(await fs.readFile(configFile,'utf8')).performanceMode, 'balanced');
    async function request(reqId, path, data=null) {
        bind(1, 'agyBridgeCall', {reqId,path,data});
        const prefix=`window.__AGY_BRIDGE_RESOLVE__?.(${JSON.stringify(reqId)},`;
        const command=await until(() => commands.find(c => c.params.expression?.startsWith(prefix)));
        return JSON.parse(JSON.parse(command.params.expression.slice(prefix.length,-1)));
    }
    assert.deepEqual(await request('import-list','/api/theme/import/list'),{ok:true,items:[]});
    assert.deepEqual(await request('static-empty','/api/theme/static/folder'),{ok:true,name:'',items:[]});
    const folder = await request('static-pick','/api/theme/static/pick-folder');
    assert.equal(folder.name,'图片');
    assert.equal(folder.items[0].title,'原图.png');
    assert.equal((await request('static-refresh','/api/theme/static/folder?refresh=1')).items[0].id, folder.items[0].id);
    const localImage = await fetch(`${mediaBase}/we/${folder.items[0].id}/image`);
    assert.equal(localImage.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await localImage.arrayBuffer()), picture);
    const {uploadId:stillId} = await request('still-start','/api/theme/static/import/start',{
        name:'原图.png',size:picture.length,type:'image/png'
    });
    assert.deepEqual(await request('still-append','/api/theme/static/import/append',{
        uploadId:stillId,offset:0,base64:picture.toString('base64')
    }),{ok:true});
    const {item:still} = await request('still-finish','/api/theme/static/import/finish',{uploadId:stillId});
    const importedImage = await fetch(`${mediaBase}/we/${still.id}/${still.relFile}`);
    assert.equal(importedImage.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await importedImage.arrayBuffer()), picture);
    const staticImports = await request('static-imports','/api/theme/static/import/list');
    assert.deepEqual(staticImports, {ok:true,items:[still]});
    assert.match((await request('unexpected-control','/api/we/activate-scene?id=10')).error,/Unsupported theme request/);
    assert.match((await request('bad-query','/api/we/list?_t=5&_t=6')).error,/Invalid theme request/);
    const catalog = await request('catalog','/api/we/list?refresh=1&_t=6');
    assert.equal(catalog.workshopDir,true);
    assert.equal(catalog.items[0].title,'Fixture');
    assert.equal(await (await fetch(`${mediaBase}/we/123/clip.mp4`)).text(), 'catalog clip');
    const video = Buffer.from('000000186674797069736f6d0000000069736f6d69736f32','hex');
    const {uploadId} = await request('start','/api/theme/import/start',{name:'fixture.mp4',size:video.length,type:'video/mp4'});
    assert.ok(uploadId);
    assert.deepEqual(await request('append','/api/theme/import/append',{uploadId,offset:0,base64:video.toString('base64')}),{ok:true});
    const cover = 'UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoQABAAAMAWJaACdLoB+AH4AAPIAP7y63/9tDOqEv+Cb/7/VeL+B/64AAA=';
    const {item} = await request('finish','/api/theme/import/finish',{uploadId,cover});
    assert.equal(item.id,uploadId);
    assert.equal(item.previewFile,'cover.webp');
    const imported = await fetch(`${mediaBase}/we/${item.id}/${item.relFile}`,{headers:{range:'bytes=4-7'}});
    assert.equal(imported.status,206);
    assert.equal(await imported.text(),'ftyp');
    assert.deepEqual(await request('import-list-after','/api/theme/import/list'),{ok:true,items:[item]});
    const coverUrl = `${mediaBase}/we/${item.id}/${item.previewFile}`;
    const preview = await fetch(coverUrl, {headers:{origin}});
    assert.equal(preview.headers.get('content-type'),'image/webp');
    assert.equal(Buffer.from(await preview.arrayBuffer()).toString('base64'),cover);
    const selection = {
        liveWp:item,
        workshop:{recent:[item.id,'123'],favorites:[item.id],profiles:[{name:'副本参数',videoId:item.id,settings:{dimming:62}}]},
    };
    bind(1,'agySaveThemeConfig',selection);
    assert.equal(JSON.parse(await fs.readFile(configFile,'utf8')).liveWp.id,item.id);
    assert.equal((await request('bad-delete','/api/theme/import/delete',{id:'123'})).ok,false);
    assert.equal((await request('delete','/api/theme/import/delete',{id:item.id})).removed,true);
    assert.equal((await fetch(coverUrl)).status,404);
    assert.equal((await fetch(`${mediaBase}/we/${item.id}/${item.relFile}`)).status,404);
    assert.equal(await (await fetch(`${mediaBase}/we/123/clip.mp4`)).text(), 'catalog clip');
    bind(1,'agySaveThemeConfig',selection);
    const afterDelete = JSON.parse(await fs.readFile(configFile,'utf8'));
    assert.equal(afterDelete.liveWp,null);
    assert.deepEqual(afterDelete.workshop,{recent:['123'],favorites:[],profiles:[{name:'副本参数',settings:{dimming:62}}]});
    assert.deepEqual(await request('import-list-deleted','/api/theme/import/list'),{ok:true,items:[]});

    const attachedSocket = currentSocket;
    const removals = () => commands.filter(c => c.params.expression?.includes('__ANTIGRAVITY_REMOVE_CUSTOM_THEME__'));
    const versionsBeforeRotation = versionRequests;
    await fs.rename(frontendLog, frontendLog+'.1');
    await until(() => versionRequests >= versionsBeforeRotation+2 || attachedSocket.readyState===3);
    assert.equal(attachedSocket.readyState,1);
    assert.equal(removals().length,0);

    mainPath='/unrecognized';
    attachedSocket.message({method:'Page.navigatedWithinDocument',params:{frameId:'main',url:origin+mainPath}});
    await until(() => attachedSocket.readyState===3);
    assert.equal(removals().length,1);
    assert.equal(removals()[0].params.uniqueContextId,'main');

    mainPath='/';
    await until(() => commands.filter(c => c.params.expression?.includes('window.themeFixture')).length===2);
    await fs.unlink(enableMarker);
    await until(() => removals().length===2);
    await app.closed;
    await assert.rejects(fetch(`${mediaBase}/assets/${asset}`));
});
