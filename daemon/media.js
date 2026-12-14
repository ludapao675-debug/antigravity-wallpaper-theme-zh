'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const MIME = {
    '.mp4':'video/mp4', '.webm':'video/webm', '.ogg':'video/ogg', '.mov':'video/quicktime', '.mkv':'video/x-matroska',
    '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.svg':'image/svg+xml',
    '.bmp':'image/bmp', '.avif':'image/avif',
    '.html':'text/html', '.htm':'text/html', '.css':'text/css', '.js':'application/javascript', '.mjs':'application/javascript',
    '.json':'application/json', '.wasm':'application/wasm', '.mp3':'audio/mpeg', '.wav':'audio/wav',
    '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf',
};

function safeRelative(rel) {
    return typeof rel === 'string' && rel.length > 0 && rel.length <= 1024 &&
        rel.split('/').every(segment => segment && !segment.startsWith('.') && !/[\\:<>"|?*\x00-\x1f]/.test(segment) && !/[ .]$/.test(segment) &&
            !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(segment));
}

function inside(root, child) {
    const rel = path.relative(root,child);
    return rel !== '' && rel !== '..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel);
}
async function checkedFile(base, id, rel) {
    if (!/^[\w-]+$/.test(id) || !safeRelative(rel)) throw Error('Invalid media path');
    const root = await fs.promises.realpath(base);
    const expected = path.join(root,id);
    const item = await fs.promises.realpath(expected);
    if (path.relative(expected,item) !== '') throw Error('Linked item directory');
    const file = await fs.promises.realpath(path.join(item,...rel.split('/')));
    if (!inside(item,file)) throw Error('Invalid media path');
    const stat = await fs.promises.stat(file);
    if (!stat.isFile()) throw Error('Invalid media file');
    return {path:file, length:stat.size, offset:0, mime:MIME[path.extname(rel).toLowerCase()]};
}

function parseRange(range, length) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(range);
    if (!m || (!m[1] && !m[2]) || !length) throw Error('Invalid range');
    const first = Number(m[1]), last = Number(m[2]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) throw Error('Invalid range');
    const start = m[1] ? first : Math.max(0, length - last);
    const end = m[1] && m[2] ? Math.min(last, length - 1) : length - 1;
    if (start > end) throw Error('Unsatisfiable range');
    return {start,end};
}

function createMediaServer({token, resolve, asset, allowedOrigin = () => false}) {
    const itemToken = id => crypto.createHmac('sha256',token).update('web:'+id).digest('base64url');
    const server = http.createServer(async (req,res) => {
        const fail = code => { res.writeHead(code); res.end(); };
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Cache-Control','private, no-cache');
        try {
            if (req.headers.host !== '127.0.0.1:'+server.address().port) return fail(403);
            if (!['GET','HEAD','OPTIONS'].includes(req.method)) return fail(405);
            const url = new URL(req.url,'http://127.0.0.1');
            const m = /^\/([^/]+)\/we\/([\w-]+)\/(.+)$/.exec(url.pathname);
            const a = /^\/([^/]+)\/assets\/(wallpaper-[0-9a-f]{16}\.(?:webp|png|jpg|gif))$/.exec(url.pathname);
            if (!(m && (m[1] === token || m[1] === itemToken(m[2]))) && !(a && a[1] === token && asset)) return fail(404);
            const origin = req.headers.origin;
            if (origin && origin !== 'null' && !allowedOrigin(origin)) return fail(403);
            if (origin && (allowedOrigin(origin) || (m && m[1] === itemToken(m[2]) && origin === 'null'))) {
                res.setHeader('Access-Control-Allow-Origin',origin);
                res.setHeader('Vary','Origin');
                res.setHeader('Access-Control-Allow-Headers','Range');
                res.setHeader('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
            }
            if (req.method === 'OPTIONS') return fail(204);
            const media = a ? await asset(a[2]) : await resolve(m[2],decodeURIComponent(m[3]));
            if (res.destroyed) return;
            if (!media || !media.mime) return fail(404);
            res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
            // A web project sees only its own capability, even from document.location.
            if (m && media.web && m[1] === token) {
                res.writeHead(307,{Location:'/'+itemToken(m[2])+'/we/'+m[2]+'/'+m[3]});return res.end();
            }
            if (media.web || media.mime === 'image/svg+xml') {
                const local = 'http://127.0.0.1:'+server.address().port;
                res.setHeader('Content-Security-Policy',"sandbox allow-scripts; default-src 'none'; script-src "+local+" 'unsafe-inline'; style-src "+local+" 'unsafe-inline'; img-src "+local+" data: blob:; media-src "+local+" blob:; font-src "+local+" data:; connect-src "+local+"; base-uri 'none'; form-action 'none'; object-src 'none'");
            }
            const size = media.length;
            let start = 0, end = size-1;
            if (req.headers.range !== undefined) {
                try { ({start,end} = parseRange(req.headers.range,size)); }
                catch { res.setHeader('Content-Range','bytes */'+size);return fail(416); }
                res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
            }
            res.writeHead(req.headers.range !== undefined ? 206 : 200,{
                'Content-Type':media.mime, 'Accept-Ranges':'bytes', 'Content-Length':end-start+1,
            });
            if (req.method === 'HEAD' || !size) return res.end();
            const stream = fs.createReadStream(media.path,{start:media.offset+start,end:media.offset+end});
            res.once('close',()=>stream.destroy());
            stream.once('error',()=>res.destroy());
            stream.pipe(res);
        } catch { if (!res.headersSent) fail(404); else res.destroy(); }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    return server;
}

module.exports = {MIME,safeRelative,inside,checkedFile,parseRange,createMediaServer};
