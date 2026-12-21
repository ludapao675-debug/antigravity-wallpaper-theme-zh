#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {execFile,execFileSync} = require('node:child_process');
const {attach} = require('./attachment');
const {createCatalog} = require('./catalog');
const {createDesktopDiscovery,profileDirectory} = require('./desktop');
const {ImportStore,IMAGE_IMPORT_ID} = require('./imports');
const {StaticFolder,FOLDER_IMAGE_ID} = require('./static-folder');
const {checkedFile,createMediaServer} = require('./media');
const {configStore} = require('./preferences');

const ROOT_DIR = path.resolve(__dirname,'..');
const PID_FILE = path.join(ROOT_DIR,'daemon.pid');
const LOG_FILE = path.join(ROOT_DIR,'daemon.log');

function writeLog(message) {
    const line = '['+new Date().toISOString()+'] '+message+'\n';
    try {
        if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size>512*1024) fs.truncateSync(LOG_FILE,0);
        fs.appendFileSync(LOG_FILE,line);
    } catch {}
    if (process.stdout.isTTY || process.env.AGY_DAEMON_STDOUT==='1') process.stdout.write(line);
}

function markerEnabled(marker) {
    if (!marker) return true; // Standalone development and previous registration methods.
    try {
        const stat = fs.statSync(marker);
        if (!stat.isFile() || stat.size>65536) return false;
        const record = JSON.parse(fs.readFileSync(marker,'utf8').replace(/^\uFEFF/,''));
        return record?.owner==='ludapao-theme-workshop' && typeof record.daemon==='string' &&
            path.relative(__filename,path.resolve(record.daemon))==='';
    } catch {return false;}
}

function listen(server,port) {
    return new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen(port,'127.0.0.1',()=>{
            server.removeListener('error',reject);
            resolve();
        });
    });
}

function closeServer(server) {
    if (!server?.listening) return Promise.resolve();
    return new Promise(resolve=>{
        server.close(resolve);
        server.closeAllConnections();
    });
}

async function openItemFolder(root,id) {
    if (process.platform!=='win32' || !root) throw Error('Folder opening is unavailable');
    const target = path.join(root,id);
    if (path.relative(target,await fs.promises.realpath(target)) || !(await fs.promises.stat(target)).isDirectory()) {
        throw Error('Workshop folder unavailable');
    }
    const explorer = path.join(process.env.SystemRoot || 'C:\\Windows','explorer.exe');
    execFile(explorer,[target],{timeout:5000},()=>{});
    return {ok:true};
}

let cachedSystemFonts = null;
const SKIP_FONT_RE = /^(?:Webdings|Wingdings(?:\s+\d+)?|Symbol|Marlett|MT Extra|Segoe (?:MDL2|Fluent) Icons|HoloLens MDL2 Assets)$/i;
const FONT_WEIGHT_RE = /\s+(?:Regular|Bold|Italic|Bold Italic|Light|Light Italic|Semilight|Semilight Italic|Semibold|Semibold Italic|Medium|Medium Italic|Black|Black Italic|Heavy|Thin|ExtraLight|ExtraBold|Condensed|Narrow|Oblique)$/i;

function execText(cmd, args) {
    return new Promise(resolve => {
        execFile(cmd, args, { encoding: 'utf8', timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
            resolve(err ? '' : String(stdout || ''));
        });
    });
}

async function listSystemFonts() {
    if (cachedSystemFonts) return cachedSystemFonts;
    const families = new Set();
    if (process.platform === 'win32') {
        const keys = [
            'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
            'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
        ];
        const outputs = await Promise.all(keys.map(k => execText('reg', ['query', k])));
        for (const out of outputs) {
            for (const rawLine of out.split(/\r?\n/)) {
                const m = /^\s{2,}(.+?)\s+REG_SZ\s+/i.exec(rawLine);
                if (!m) continue;
                let name = m[1].replace(/\s*\((?:TrueType|OpenType|All res|Type 1|WOFF2?)\)\s*$/i, '').trim();
                for (let part of name.split(/\s*&\s*/)) {
                    part = part.trim();
                    while (FONT_WEIGHT_RE.test(part)) part = part.replace(FONT_WEIGHT_RE, '').trim();
                    if (!part || part.length > 80 || SKIP_FONT_RE.test(part)) continue;
                    if (/^[\p{L}\p{N} ._-]+$/u.test(part)) families.add(part);
                }
            }
        }
    } else {
        const out = await execText('fc-list', [':', 'family']);
        for (const rawLine of out.split(/\r?\n/)) {
            for (let part of rawLine.split(',')) {
                part = part.trim();
                if (!part || part.length > 80 || SKIP_FONT_RE.test(part)) continue;
                if (/^[\p{L}\p{N} ._-]+$/u.test(part)) families.add(part);
            }
        }
    }
    const hasCjk = s => /[\u4e00-\u9fff]/.test(s);
    const list = [...families].sort((a, b) => {
        const ac = hasCjk(a) ? 0 : 1;
        const bc = hasCjk(b) ? 0 : 1;
        if (ac !== bc) return ac - bc;
        return a.localeCompare(b, 'zh-CN');
    });
    if (list.length) cachedSystemFonts = list;
    return list;
}

function createDaemon({
    root=ROOT_DIR,
    configFile=process.env.AGY_CONFIG_PATH || path.join(root,'theme_config.json'),
    portFile=process.env.AGY_PORT_FILE || path.join(profileDirectory(),'DevToolsActivePort'),
    frontendLog=path.join(path.dirname(portFile),'logs','main.log'),
    pinnedOrigin=process.env.AGY_FRONTEND_ORIGIN,
    enableMarker=process.env.AGY_ENABLE_MARKER,
    healthPort=Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT),
    WebSocketImpl=globalThis.WebSocket,
    pickWallpaperFolder,
    log=writeLog,
    pollMs=1500,
}={}) {
    const dist = path.join(root,'dist');
    const payload = path.join(dist,'theme_payload.js');
    const prefs = configStore(configFile);
    const imports = new ImportStore(path.join(path.dirname(configFile),'imports'));
    const images = new ImportStore(path.join(path.dirname(configFile),'static-imports'),{type:'image'});
    const folder = new StaticFolder(path.join(path.dirname(configFile),'static-folder.json'),pickWallpaperFolder);
    const catalog = createCatalog(imports);
    const discover = createDesktopDiscovery({portFile,frontendLog,pinnedOrigin});
    const sessions = new Map();
    const deletedImports = new Set();
    const token = crypto.randomBytes(32).toString('base64url');
    let desktopKey, mediaBase, healthServer, payloadWatcher, reloadTimer, pollTimer, stopPromise;
    let starting, stopped=false, nextProbe=0, misses=0, missingPayloadLogged=false;
    let resolveClosed;
    const closed = new Promise(resolve=>{resolveClosed=resolve;});
    const media = createMediaServer({
        token, resolve:(id,rel)=>{
            if(FOLDER_IMAGE_ID.test(id))return folder.media(id,rel);
            if(IMAGE_IMPORT_ID.test(id)&&images.mediaFiles.includes(rel))return checkedFile(images.root,id,rel);
            return catalog.media(id,rel);
        },
        asset:file=>checkedFile(dist,'assets',file),
        allowedOrigin:origin=>[...sessions.values()].some(session=>session.origin===origin),
    });

    function source() {
        let code;
        try {code=fs.readFileSync(payload,'utf8');}
        catch(e) {
            if (e.code!=='ENOENT') throw e;
            if (!missingPayloadLogged) log('Theme payload is missing. Build dist/theme_payload.js or use the release package.');
            missingPayloadLogged=true;
            return null;
        }
        missingPayloadLogged=false;
        return 'window.__AGY_INITIAL_CONFIG__ = '+JSON.stringify(prefs.read())+';\n'+
            'window.__AGY_MEDIA_BASE__ = '+JSON.stringify(mediaBase)+';\n'+code;
    }

    async function dispatch(request,data,sourceId) {
        if (stopped || !markerEnabled(enableMarker)) throw Error('Theme service is disabled');
        if (typeof request!=='string' || request.length>512 || !/^\/api\/[a-z/-]+(?:\?[^#\r\n]*)?$/.test(request)) {
            throw Error('Invalid theme request');
        }
        const url = new URL(request,'http://localhost');
        const query = (...allowed)=> {
            const keys = [...url.searchParams.keys()];
            if (keys.length!==new Set(keys).size || keys.some(k=>!allowed.includes(k))) throw Error('Invalid theme request');
        };
        const itemId = ()=> {
            query('id');
            const id = url.searchParams.get('id');
            if (!/^\d{1,24}$/.test(id)) throw Error('Invalid Workshop item');
            return id;
        };
        const input = (...keys)=> {
            query();
            if (!data || typeof data!=='object' || Array.isArray(data) || Object.keys(data).some(k=>!keys.includes(k))) {
                throw Error('Invalid import request');
            }
            return data;
        };
        if (!url.pathname.startsWith('/api/theme/import/') && !url.pathname.startsWith('/api/theme/static/import/') && data!=null) {
            throw Error('Invalid theme request');
        }
        switch (url.pathname) {
            case '/api/we/list': {
                query('refresh','_t');
                if ((url.searchParams.has('refresh') && url.searchParams.get('refresh')!=='1') ||
                    (url.searchParams.has('_t') && !/^\d{1,20}$/.test(url.searchParams.get('_t')))) throw Error('Invalid catalog options');
                const {workshopDir,items} = await catalog.load(url.searchParams.has('refresh'));
                return {ok:true,workshopDir:Boolean(workshopDir),items:items.map(({pkgSlice,sceneManifest,...item})=>item)};
            }
            case '/api/we/scene-manifest': {
                const id = itemId();
                const {items} = await catalog.load();
                return items.find(item=>item.id===id)?.sceneManifest || {ok:false,error:'Scene preview unavailable'};
            }
            case '/api/we/open-folder': {
                const id = itemId();
                const {workshopDir,items} = await catalog.load();
                if (!items.some(item=>item.id===id)) throw Error('Workshop item unavailable');
                return openItemFolder(workshopDir,id);
            }
            case '/api/theme/import/list':
                query();
                if (data != null) throw Error('Invalid import request');
                return imports.list();
            case '/api/theme/import/start': return imports.start(input('name','size','type'));
            case '/api/theme/import/append': return imports.append(input('uploadId','offset','base64'));
            case '/api/theme/import/finish': return imports.finish(input('uploadId','cover'));
            case '/api/theme/import/abort': return imports.abort(input('uploadId'));
            case '/api/theme/import/cover': return imports.saveCover(input('id','cover'));
            case '/api/theme/static/folder': {
                query('refresh');
                if (url.searchParams.has('refresh')&&url.searchParams.get('refresh')!=='1') throw Error('Invalid folder options');
                return folder.list(url.searchParams.has('refresh'));
            }
            case '/api/theme/static/pick-folder':
                query();
                return folder.pick();
            case '/api/theme/static/import/list':
                query();
                if (data!=null) throw Error('Invalid theme request');
                return images.list();
            case '/api/theme/static/import/start': return images.start(input('name','size','type'));
            case '/api/theme/static/import/append': return images.append(input('uploadId','offset','base64'));
            case '/api/theme/static/import/finish': return images.finish(input('uploadId'));
            case '/api/theme/static/import/abort': return images.abort(input('uploadId'));
            case '/api/theme/import/delete': {
                const {id} = input('id');
                const result = await imports.remove({id});
                if (result.removed) {
                    deletedImports.add(id);
                    try { save(prefs.read(),sourceId); }
                    catch (error) { log('Removing references to a deleted local video: '+error.message); }
                }
                return result;
            }
            case '/api/theme/fonts':
                query();
                return { ok: true, fonts: await listSystemFonts() };
            case '/api/theme/kill':
                query('mode');
                if (url.searchParams.get('mode')!=='session') throw Error('Invalid theme request');
                setTimeout(()=>void stop('session stopped from theme panel'),150).unref();
                return {ok:true};
            default:
                throw Error('Unsupported theme request');
        }
    }

    function save(next,sourceId) {
        if (stopped || !markerEnabled(enableMarker)) throw Error('Theme service is disabled');
        const previous = JSON.stringify(prefs.read());
        if (deletedImports.size && next && typeof next==='object' && !Array.isArray(next)) {
            next={...next};
            if (deletedImports.has(next.liveWp?.id)) next.liveWp=null;
            const workshop=next.workshop;
            if (workshop && ['profiles','recent','favorites'].every(key=>Array.isArray(workshop[key]))) {
                next.workshop={
                    ...workshop,
                    recent:workshop.recent.filter(id=>!deletedImports.has(id)),
                    favorites:workshop.favorites.filter(id=>!deletedImports.has(id)),
                    profiles:workshop.profiles.map(profile=>deletedImports.has(profile?.videoId) ? {...profile,videoId:undefined} : profile),
                };
            }
        }
        const saved = prefs.save(next);
        if (previous===JSON.stringify(saved)) return;
        for (const [id,session] of sessions) {
            if (id!==sourceId) session.sync(saved).catch(()=>{});
        }
    }

    async function scan() {
        if (stopped) return;
        if (!markerEnabled(enableMarker)) {
            void stop('installation disabled');
            return;
        }
        try {
            if (Date.now()<nextProbe) return;
            const desktop = await discover().catch(()=>null);
            if (stopped || !markerEnabled(enableMarker)) return;
            if (!desktop || desktop.key!==desktopKey) {
                await Promise.allSettled([...sessions.values()].map(session=>session.remove()));
                desktopKey=desktop?.key;
            }
            if (stopped || !markerEnabled(enableMarker)) return;
            if (!desktop) {
                if (misses++===0) log('Waiting for a verified Antigravity window. Open the Theme Workshop launcher to connect.');
                nextProbe=Date.now()+Math.min(misses*pollMs,6000);
                return;
            }
            misses=0;
            nextProbe=0;
            const live = new Set(desktop.pages.map(target=>target.id));
            await Promise.allSettled([...sessions].filter(([id])=>!live.has(id)).map(([,session])=>session.remove()));
            if (stopped || !markerEnabled(enableMarker)) return;
            for (const target of desktop.pages) {
                if (sessions.has(target.id)) continue;
                try {
                    const session = attach({
                        target, origin:desktop.origin, source, dispatch:(request,data)=>dispatch(request,data,target.id),
                        save:next=>save(next,target.id), log, WebSocketImpl,
                        onClose:()=>{if (sessions.get(target.id)===session) sessions.delete(target.id);},
                    });
                    sessions.set(target.id,session);
                } catch (e) {log('Could not connect to desktop: '+e.message);}
            }
        } finally {
            if (!stopped) pollTimer=setTimeout(()=>void scan().catch(e=>log('Desktop discovery: '+e.message)),pollMs);
        }
    }

    function watchPayload() {
        try {
            payloadWatcher=fs.watch(dist,(_event,name)=>{
                if (name && name!=='theme_payload.js') return;
                clearTimeout(reloadTimer);
                reloadTimer=setTimeout(()=>{
                    if (stopped || !markerEnabled(enableMarker)) return;
                    for (const session of sessions.values()) session.reinject().catch(e=>log(e.message));
                },250);
            });
            payloadWatcher.on('error',e=>log('Payload watcher: '+e.message));
        } catch (e) {if(e.code!=='ENOENT') log('Payload watcher: '+e.message);}
    }

    function start() {
        if (starting || stopped) return starting || closed;
        if (!markerEnabled(enableMarker)) return stop('installation disabled');
        starting=(async()=>{
            await listen(media,0);
            media.on('error',e=>log('Local media: '+e.message));
            mediaBase='http://127.0.0.1:'+media.address().port+'/'+token;
            if (Number.isInteger(healthPort) && healthPort>0 && healthPort<=65535) {
                healthServer=http.createServer((req,res)=>{
                    if (!['GET','HEAD'].includes(req.method) || req.url!=='/') return res.writeHead(404).end();
                    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'}).end('Theme Workshop active');
                });
                await listen(healthServer,healthPort).catch(e=>log('Sidecar health: '+e.message));
            }
            log('Local theme media ready.');
            if (stopped) return;
            watchPayload();
            void scan().catch(e=>log('Desktop discovery: '+e.message));
        })();
        return starting;
    }

    function stop(reason='requested shutdown') {
        if (stopPromise) return stopPromise;
        stopped=true;
        stopPromise=(async()=>{
            log('Theme Workshop stopping: '+reason);
            clearTimeout(pollTimer);
            clearTimeout(reloadTimer);
            payloadWatcher?.close();
            folder.close();
            await starting?.catch(()=>{});
            await Promise.allSettled([
                ...[...sessions.values()].map(session=>session.remove()),
                catalog.close(), imports.close(), images.close(), closeServer(media), closeServer(healthServer),
            ]);
            sessions.clear();
            resolveClosed();
        })();
        return stopPromise;
    }

    return {start,stop,closed};
}

function isReusedWindowsPid(pid, writtenAt) {
    if (process.platform !== 'win32') return false;
    try {
        // Windows 会复用进程号。锁写入后才启动的进程不可能是原持有者。
        const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const started = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
            '([DateTimeOffset](Get-Process -Id ' + pid + ' -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()'
        ], {windowsHide:true, encoding:'utf8', timeout:5000, stdio:['ignore','pipe','ignore']});
        return Number(started.trim()) > writtenAt + 1000;
    } catch {
        return false;
    }
}

function acquireLock() {
    try {fs.writeFileSync(PID_FILE,String(process.pid),{flag:'wx'});}
    catch (e) {
        if (e.code!=='EEXIST') throw e;
        const pid=Number(fs.readFileSync(PID_FILE,'utf8'));
        if (!Number.isSafeInteger(pid) || pid<1) return false;
        const writtenAt=fs.statSync(PID_FILE).mtimeMs;
        try {process.kill(pid,0);if (!isReusedWindowsPid(pid,writtenAt)) return false;}
        catch (error) {if(error.code!=='ESRCH') return false;}
        if (fs.statSync(PID_FILE).mtimeMs!==writtenAt || Number(fs.readFileSync(PID_FILE,'utf8'))!==pid) return false;
        fs.unlinkSync(PID_FILE);
        try {fs.writeFileSync(PID_FILE,String(process.pid),{flag:'wx'});}
        catch (error) {if(error.code==='EEXIST') return false;throw error;}
    }
    process.on('exit',()=>{
        try {if (Number(fs.readFileSync(PID_FILE,'utf8'))===process.pid) fs.unlinkSync(PID_FILE);}
        catch {}
    });
    return true;
}

if (require.main === module) {
    if (typeof globalThis.WebSocket!=='function') {
        console.error('[theme-daemon] Node.js >= 22 with built-in WebSocket is required.');
        process.exitCode=1;
    } else if (markerEnabled(process.env.AGY_ENABLE_MARKER) && acquireLock()) {
        const daemon=createDaemon();
        process.once('SIGINT',()=>void daemon.stop('SIGINT'));
        process.once('SIGTERM',()=>void daemon.stop('SIGTERM'));
        daemon.start().catch(e=>{
            writeLog('Theme Workshop could not start: '+e.message);
            process.exitCode=1;
            void daemon.stop('startup failure');
        });
    }
}
module.exports={createDaemon};
