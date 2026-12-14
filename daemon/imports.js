'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {checkedFile} = require('./media');

const MAX_SIZE = 250 * 1024 * 1024;
const MAX_IMAGE_SIZE = 64 * 1024 * 1024;
const MAX_CHUNK = 256 * 1024;
const MAX_COVER = 240 * 1024;
const STALE_MS = 10 * 60 * 1000;
const IMPORT_ID = /^import-[a-f0-9]{32}$/;
const IMAGE_IMPORT_ID = /^still-[a-f0-9]{32}$/;
const COVER_FILE = 'cover.webp';
const COVER_TEMP = '.cover.tmp';
const formats = {'.mp4':'video/mp4','.webm':'video/webm'};
const imageFormats = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.bmp':'image/bmp','.avif':'image/avif'};

async function removeStage(dir,ownedFiles) {
    let stat;
    try { stat = await fs.lstat(dir); }
    catch (error) { return error.code === 'ENOENT'; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
    for (const name of ownedFiles) await fs.unlink(path.join(dir,name)).catch(()=>{});
    return fs.rmdir(dir).then(()=>true,error=>error.code === 'ENOENT');
}

function isImage(header,ext) {
    const ascii = (start,end)=>header.toString('ascii',start,end);
    switch (ext) {
        case '.jpg': case '.jpeg': return header.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]));
        case '.png': return header.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) && ascii(12,16)==='IHDR';
        case '.webp': return ascii(0,4)==='RIFF' && ascii(8,12)==='WEBP';
        case '.bmp': return ascii(0,2)==='BM';
        case '.avif': return ascii(4,8)==='ftyp' && (header.includes('avif') || header.includes('avis'));
        default: return false;
    }
}

function decodeCover(base64) {
    if (typeof base64!=='string' || base64.length>4*Math.ceil(MAX_COVER/3) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length%4) throw Error('Invalid cover image');
    const bytes = Buffer.from(base64,'base64');
    if (bytes.length<22 || bytes.length>MAX_COVER || bytes.toString('base64')!==base64 ||
        bytes.toString('ascii',0,4)!=='RIFF' || bytes.readUInt32LE(4)!==bytes.length-8 ||
        bytes.toString('ascii',8,12)!=='WEBP' || !['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16)) ||
        bytes.readUInt32LE(16)>bytes.length-20) throw Error('Invalid cover image');
    return bytes;
}
class ImportStore {
    constructor(root,{type='video'}={}) {
        this.root = path.resolve(root);
        this.type = type;
        this.prefix = type==='image' ? 'still-' : 'import-';
        this.idPattern = type==='image' ? IMAGE_IMPORT_ID : IMPORT_ID;
        this.formats = type==='image' ? imageFormats : formats;
        this.mediaFiles = Object.keys(this.formats).map(ext=>'media'+ext);
        this.ownedFiles = [...this.mediaFiles,'item.json',...(type==='video' ? [COVER_FILE,COVER_TEMP] : [])];
        this.pending = new Map();
        this.changes = new Map();
        this.ready = null;
        this.closed = false;
    }
    async init() {
        if (!this.ready) this.ready = (async () => {
            await fs.mkdir(this.root,{recursive:true,mode:0o700});
            if (path.relative(this.root,await fs.realpath(this.root))) throw Error('Invalid import directory');
            for (const entry of await fs.readdir(this.root,{withFileTypes:true})) {
                if (entry.isDirectory() && entry.name.startsWith('.deleted-') && this.idPattern.test(entry.name.slice(9))) {
                    await removeStage(path.join(this.root,entry.name),this.ownedFiles);
                } else if (entry.isDirectory() && entry.name.startsWith('.stage-') && this.idPattern.test(entry.name.slice(7))) {
                    const dir = path.join(this.root,entry.name);
                    if (Date.now() - (await fs.stat(dir)).mtimeMs > STALE_MS) await removeStage(dir,this.ownedFiles);
                }
            }
        })().catch(e=>{this.ready=null;throw e;});
        return this.ready;
    }
    async start({name,size,type}) {
        if (typeof name !== 'string' || !name.trim() || name.length>180 || /[\\/:<>"|?*\x00-\x1f]/.test(name)) throw Error('Invalid media name');
        const ext = path.extname(name).toLowerCase();
        const limit = this.type==='image' ? MAX_IMAGE_SIZE : MAX_SIZE;
        if (!this.formats[ext] || (this.type==='video' && type && type!==this.formats[ext]) ||
            !Number.isSafeInteger(size) || size<8 || size>limit) throw Error('Unsupported media type or size');
        await this.init();
        if (this.closed || this.pending.size >= 3) throw Error('Import queue full');
        const id = this.prefix+crypto.randomBytes(16).toString('hex');
        const item = {id,type:this.type,title:name,relFile:'media'+ext,size};
        const state = {item,dir:path.join(this.root,'.stage-'+id),offset:0,busy:true,timer:null};
        this.pending.set(id,state);
        state.operation=(async()=>{
            await fs.mkdir(state.dir,{mode:0o700});
            state.handle = await fs.open(path.join(state.dir,item.relFile),'wx+',0o600);
        })();
        try {
            await state.operation;
            if (this.closed) throw Error('Import service closed');
            state.busy = false;
            this.touch(state);
            return {ok:true,uploadId:id};
        } catch(e) {
            await this.discard(state);throw e;
        } finally {
            state.operation=null;
        }
    }
    touch(state) {
        clearTimeout(state.timer);
        state.timer = setTimeout(()=>this.abort({uploadId:state.item.id}).catch(()=>{}),STALE_MS).unref();
    }
    discard(state) {
        if (!state.discarding) {
            clearTimeout(state.timer);
            state.discarding=(async()=>{
                await state.handle?.close().catch(()=>{});
                await removeStage(state.dir,this.ownedFiles);
            })().finally(()=>this.pending.delete(state.item.id));
        }
        return state.discarding;
    }
    async locked(uploadId,fn) {
        const s = this.pending.get(uploadId);
        if (!s || s.busy || s.aborting || this.closed) throw Error('Upload expired or busy');
        s.busy = true;
        s.operation=Promise.resolve().then(()=>fn(s));
        try {return await s.operation;}
        finally {
            s.operation=null;
            s.busy=false;
            if (!this.closed && !s.aborting && this.pending.has(uploadId)) this.touch(s);
        }
    }
    async append({uploadId,offset,base64}) {
        return this.locked(uploadId,async s=>{
            if (offset !== s.offset || typeof base64 !== 'string' || !base64.length || base64.length>4*Math.ceil(MAX_CHUNK/3) || base64.length%4 ||
                !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw Error('Invalid video chunk');
            const buf = Buffer.from(base64,'base64');
            if (buf.length>MAX_CHUNK || offset+buf.length>s.item.size || buf.toString('base64')!==base64) throw Error('Invalid video chunk');
            let written = 0;
            while(written<buf.length) {
                const {bytesWritten} = await s.handle.write(buf,written,buf.length-written,offset+written);
                if (!bytesWritten) throw Error('Video write failed');
                written+=bytesWritten;
            }
            s.offset+=written;
            return {ok:true};
        });
    }
    async finish({uploadId,cover}) {
        return this.locked(uploadId,async s=>{
            if (s.offset!==s.item.size) throw Error('Incomplete media');
            if (this.type==='image' && cover!==undefined) throw Error('Invalid static image payload');
            const preview = cover === undefined ? null : decodeCover(cover);
            const header = Buffer.alloc(Math.min(512,s.offset));
            const {bytesRead} = await s.handle.read(header,0,header.length,0);
            const mp4 = header.length>=16 && header.readUInt32BE(0)>=16 && header.readUInt32BE(0)<=s.offset && header.toString('ascii',4,8)==='ftyp';
            const webm = header.readUInt32BE(0)===0x1a45dfa3 && header.includes(Buffer.from('webm'));
            const valid = this.type==='image' ? isImage(header,path.extname(s.item.relFile)) :
                s.item.relFile.endsWith('.mp4') ? mp4 : webm;
            if (bytesRead!==header.length || !valid) throw Error('File does not match its media format');
            try {
                await s.handle.sync();
                await s.handle.close();
                if (preview) await fs.writeFile(path.join(s.dir,COVER_FILE),preview,{flag:'wx',mode:0o600});
                await fs.writeFile(path.join(s.dir,'item.json'),JSON.stringify(s.item),{flag:'wx',mode:0o600});
                await fs.rename(s.dir,path.join(this.root,uploadId));
                this.pending.delete(uploadId);
                clearTimeout(s.timer);
                return {ok:true,item:preview ? {...s.item,previewFile:COVER_FILE} : s.item};
            } catch(e) {
                await this.discard(s);throw e;
            }
        });
    }
    async abort({uploadId}) {
        const s=this.pending.get(uploadId);
        if (!s) return {ok:true};
        if (!s.aborting) s.aborting=(async()=>{
            await s.operation?.catch(()=>{});
            if (this.pending.get(uploadId)===s) await this.discard(s);
        })();
        await s.aborting;
        return {ok:true};
    }
    async readItem(id) {
        const meta = await checkedFile(this.root,id,'item.json');
        if (meta.length>2048) throw Error('Invalid imported video');
        const item = JSON.parse(await fs.readFile(meta.path,'utf8'));
        const {title,type,relFile,size} = item;
        if (item.id!==id || type!==this.type || !this.mediaFiles.includes(relFile) ||
            typeof title!=='string' || title.length>180 || (await checkedFile(this.root,id,relFile)).length!==size) {
            throw Error('Invalid imported video');
        }
        return {id,title,type,relFile,size};
    }
    async changeItem(id,action) {
        if (typeof id!=='string' || !this.idPattern.test(id)) throw Error('Invalid imported media ID');
        if (this.closed) throw Error('Import service closed');
        const turn = (this.changes.get(id) || Promise.resolve()).catch(()=>{}).then(async()=>{
            await this.init();
            return action();
        });
        this.changes.set(id,turn);
        try { return await turn; }
        finally { if (this.changes.get(id)===turn) this.changes.delete(id); }
    }
    async saveCover({id,cover}) {
        return this.changeItem(id,async()=>{
            await this.readItem(id);
            const bytes = decodeCover(cover);
            const dir = path.join(this.root,id);
            const temp = path.join(dir,COVER_TEMP);
            await fs.unlink(temp).catch(error=>{ if (error.code!=='ENOENT') throw error; });
            try {
                await fs.writeFile(temp,bytes,{flag:'wx',mode:0o600});
                await fs.rename(temp,path.join(dir,COVER_FILE));
            } finally { await fs.unlink(temp).catch(()=>{}); }
            return {ok:true,previewFile:COVER_FILE};
        });
    }
    async remove({id}) {
        return this.changeItem(id,async()=>{
            const dir = path.join(this.root,id);
            const deleted = path.join(this.root,'.deleted-'+id);
            const stat = await fs.lstat(dir).catch(error=>{
                if (error.code==='ENOENT') return null;
                throw error;
            });
            if (!stat) return {ok:true,removed:false,cleanupPending:!(await removeStage(deleted,this.ownedFiles))};
            if (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(dir,await fs.realpath(dir))) {
                throw Error('Invalid imported video directory');
            }
            await this.readItem(id);
            if ((await fs.readdir(dir)).some(name=>!this.ownedFiles.includes(name))) throw Error('Unexpected files in import directory');
            await fs.rename(dir,deleted);
            return {ok:true,removed:true,cleanupPending:!(await removeStage(deleted,this.ownedFiles))};
        });
    }
    async list() {
        await this.init();
        const items = [];
        for (const d of await fs.readdir(this.root,{withFileTypes:true})) {
            if (!d.isDirectory() || !this.idPattern.test(d.name)) continue;
            try {
                const item = await this.readItem(d.name);
                if (this.type==='video') {
                    const preview = await checkedFile(this.root,item.id,COVER_FILE).catch(()=>null);
                    if (preview?.length>=22 && preview.length<=MAX_COVER) item.previewFile=COVER_FILE;
                }
                items.push(item);
            } catch {}
        }
        return {ok:true,items};
    }
    async close() {
        this.closed=true;
        await Promise.all([...this.pending.keys()].map(uploadId=>this.abort({uploadId})));
        await Promise.allSettled(this.changes.values());
    }
}
module.exports={ImportStore,MAX_SIZE,MAX_IMAGE_SIZE,IMPORT_ID,IMAGE_IMPORT_ID,COVER_FILE,imageFormats};
