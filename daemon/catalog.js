'use strict';

const path = require('node:path');
const {Worker} = require('node:worker_threads');
const {checkedFile,MIME,safeRelative} = require('./media');
const {IMPORT_ID,COVER_FILE} = require('./imports');

function createCatalog(imports) {
    let cache, byId, updated = 0, running, worker, closed = false;
    function load(force=false) {
        if (closed) return Promise.reject(Error('Catalog closed'));
        if (running) return running;
        if (cache && !force && Date.now()-updated<60000) return Promise.resolve(cache);
        running = new Promise((resolve,reject)=>{
            const scan = new Worker(path.join(__dirname,'catalog-worker.js'),{resourceLimits:{maxOldGenerationSizeMb:128}});
            worker=scan;
            let result;
            const deadline = setTimeout(()=>{void scan.terminate();},24000);
            scan.once('message',message=>{result=message;});
            scan.once('error',reject);
            scan.once('exit',code=>{
                clearTimeout(deadline);
                if (code || !result) return reject(Error('Catalog scan interrupted'));
                cache=result;
                byId=new Map(result.items.map(item=>[item.id,item]));
                updated=Date.now();
                resolve(cache);
            });
        }).finally(()=>{running=null;worker=null;});
        return running;
    }
    async function media(id,rel) {
        if (IMPORT_ID.test(id) && ['media.mp4','media.webm',COVER_FILE].includes(rel)) return checkedFile(imports.root,id,rel);
        if (!/^\d{1,24}$/.test(id) || !safeRelative(rel)) throw Error('Invalid item');
        const {workshopDir} = await load();
        const item = byId.get(id);
        if (!item) throw Error('Item unavailable');
        if (rel==='__pkg__' && item.pkgSlice) {
            const file = await checkedFile(workshopDir,id,'scene.pkg');
            const {offset,length,mime}=item.pkgSlice;
            if (offset<0 || length<=0 || offset+length>file.length) throw Error('Scene media changed');
            return {...file,offset,length,mime};
        }
        if (item.type!=='web' && rel!==item.relFile && rel!==item.previewFile) throw Error('Unknown media');
        if (!MIME[path.extname(rel).toLowerCase()]) throw Error('Unsupported media');
        return {...await checkedFile(workshopDir,id,rel),web:item.type==='web'};
    }
    return {load,media,close(){closed=true;return worker?.terminate();}};
}
module.exports={createCatalog};
