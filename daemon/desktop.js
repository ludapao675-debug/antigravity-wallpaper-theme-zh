'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {trustedTarget} = require('./attachment');

function profileDirectory() {
    const home = os.homedir();
    const parent = process.platform === 'win32' ? process.env.APPDATA || path.join(home,'AppData','Roaming') :
        process.platform === 'darwin' ? path.join(home,'Library','Application Support') :
            process.env.XDG_CONFIG_HOME || path.join(home,'.config');
    return ['Antigravity','antigravity'].map(name=>path.join(parent,name))
        .find(dir=>fs.existsSync(path.join(dir,'DevToolsActivePort'))) || path.join(parent,'Antigravity');
}

function localFrontendOrigin(value) {
    try {
        const url = new URL(value);
        if (['https:', 'http:'].includes(url.protocol) && url.hostname === '127.0.0.1' && url.port && url.origin === value) return value;
    } catch {}
    return null;
}

function frontendOrigin(file, portMtime, pinnedOrigin) {
    if (pinnedOrigin) return localFrontendOrigin(pinnedOrigin);
    // Read only the log tail. The host logs each Hub browser-window bootstrap.
    const fd = fs.openSync(file,'r');
    try {
        const size = fs.fstatSync(fd).size;
        const bytes = Buffer.alloc(Math.min(size,256*1024));
        const count = fs.readSync(fd,bytes,0,bytes.length,size-bytes.length);
        const pattern = /^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\] \[info\]\s+\[AuthBootstrap\] Loading Hub window URL: (https?:\/\/127\.0\.0\.1:\d+)\/(?:#t=[^\s]*)?\r?$/gm;
        const last = Array.from(bytes.toString('utf8',0,count).matchAll(pattern)).at(-1);
        if (!last || !(Date.parse(last[1].replace(' ','T')) >= portMtime-5000)) return null;
        return localFrontendOrigin(last[2]);
    } finally {fs.closeSync(fd);}
}

function fetchJson(port, endpoint) {
    return new Promise((resolve,reject)=>{
        const req = http.get({host:'127.0.0.1',port,path:endpoint,agent:false},res=>{
            if (res.statusCode !== 200) {
                res.resume();
                return reject(Error('Desktop debugger unavailable'));
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data',chunk=>{
                body += chunk;
                if (body.length>1024*1024) req.destroy(Error('Desktop debugger response too large'));
            });
            res.on('error',reject);
            res.on('end',()=>{
                try {resolve(JSON.parse(body));} catch(e) {reject(e);}
            });
        });
        const timeout = setTimeout(()=>req.destroy(Error('Desktop debugger timed out')),2000);
        req.once('close',()=>clearTimeout(timeout));
        req.once('error',reject);
    });
}

function readMarker(portFile) {
    const fd=fs.openSync(portFile,'r');
    try {
        const marker=fs.fstatSync(fd);
        if (!marker.isFile() || marker.size>256) return null;
        const contents=fs.readFileSync(fd,'utf8');
        const [portLine,browser]=contents.trim().split(/\r?\n/);
        if (!/^\d{1,5}$/.test(portLine) || !/^\/devtools\/browser\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(browser)) return null;
        const port=Number(portLine);
        if (port<1 || port>65535) return null;
        const generation=JSON.stringify([marker.dev,marker.ino,marker.birthtimeMs,marker.mtimeMs,contents]);
        return {generation,port,browser,modified:marker.mtimeMs};
    } finally {fs.closeSync(fd);}
}

function createDesktopDiscovery({portFile,frontendLog,pinnedOrigin}) {
    let verified;
    return async function discover() {
        const marker=readMarker(portFile);
        if (!marker) return null;
        const {generation,port,browser,modified}=marker;
        const cached=verified?.generation===generation ? verified.origin : null;
        function latestOrigin() {
            try {return frontendOrigin(frontendLog,modified,pinnedOrigin);} catch {return null;}
        }
        let origin=cached || latestOrigin();
        if (!origin) return null;
        const version=await fetchJson(port,'/json/version');
        if (version?.webSocketDebuggerUrl!==`ws://127.0.0.1:${port}${browser}`) return null;
        const listed=await fetchJson(port,'/json/list');
        if (!Array.isArray(listed) || readMarker(portFile)?.generation!==generation) return null;
        if (!cached && latestOrigin()!==origin) return null;
        function targets(atOrigin) {
            return listed.filter(target=>trustedTarget(target,port,[atOrigin]));
        }
        let pages=targets(origin);
        if (cached && !pages.length) {
            // A host backend restart can publish a new frontend port inside this browser.
            const replacement=latestOrigin();
            if (replacement && replacement!==origin) {
                const moved=targets(replacement);
                if (moved.length) {origin=replacement;pages=moved;}
            }
        }
        if (pages.length) verified={generation,origin};
        return {key:generation+origin,origin,pages};
    };
}

module.exports = {profileDirectory,createDesktopDiscovery};
