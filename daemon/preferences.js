'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const fields = new Set('themeName bubbleName inputStyle dimming wpEnabled customWp staticWallpaper staticLayout staticPosition staticScale staticInterval staticOrder staticPlaylist staticFavorites userAvatar agentAvatar glassBlur avatarSize avatarRadius liveWp livePauseBlur liveAudio performanceMode palette workshop wallpaperTheme fontFamily fontSize lineHeight letterSpacing paragraphSpacing chatWidth'.split(' '));
const MAX_BYTES = 32*1024*1024;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const staticId = /^(?:(?:folder|still)-[a-f0-9]{32}|theme:[^\x00-\x1f]{1,160})$/;

function configStore(file) {
    function readStrict() {
        if (fs.statSync(file).size > MAX_BYTES) throw new SyntaxError('Oversized preferences');
        const data = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
        if (!object(data)) throw new SyntaxError('Invalid preferences');
        return data;
    }
    return {
        read() {
            try {return readStrict();} catch {return {};}
        },
        save(next) {
            if (!object(next)) throw Error('Invalid preferences');
            if ('performanceMode' in next && !['static','balanced','quality'].includes(next.performanceMode)) throw Error('Invalid performance mode');
            if ('palette' in next && next.palette!==null && (!object(next.palette) ||
                ![next.palette.primary,next.palette.secondary].every(c=>typeof c==='string' && /^#[a-f0-9]{6}$/i.test(c)))) throw Error('Invalid palette');
            if ('wallpaperTheme' in next && next.wallpaperTheme!==null && (typeof next.wallpaperTheme!=='string' || next.wallpaperTheme.length>160)) throw Error('Invalid wallpaper theme');
            if ('staticLayout' in next && !['cover','contain','fit','stretch','center','tile'].includes(next.staticLayout)) throw Error('Invalid static layout');
            if ('staticPosition' in next && !/^(?:0|50|100)% (?:0|50|100)%$/.test(next.staticPosition)) throw Error('Invalid static position');
            if ('staticScale' in next && (!Number.isInteger(next.staticScale) || next.staticScale<100 || next.staticScale>200)) throw Error('Invalid static scale');
            if ('staticInterval' in next && ![0,1,2,5,10,15,30,60].includes(next.staticInterval)) throw Error('Invalid rotation interval');
            if ('staticOrder' in next && !['random','sequence'].includes(next.staticOrder)) throw Error('Invalid rotation order');
            if ('staticPlaylist' in next && !['folder','favorites'].includes(next.staticPlaylist)) throw Error('Invalid rotation source');
            if ('staticFavorites' in next && (!Array.isArray(next.staticFavorites) || next.staticFavorites.length>512 ||
                next.staticFavorites.some(id=>typeof id!=='string' || !staticId.test(id)))) throw Error('Invalid static favorites');
            if ('staticWallpaper' in next && next.staticWallpaper!==null) {
                const selection=next.staticWallpaper;
                if (!object(selection) || typeof selection.id!=='string' || typeof selection.title!=='string' || selection.title.length>260 ||
                    !( /^folder-[a-f0-9]{32}$/.test(selection.id) && selection.relFile==='image' ||
                        /^still-[a-f0-9]{32}$/.test(selection.id) && /^media\.(?:jpg|jpeg|png|webp|bmp|avif)$/.test(selection.relFile) )) {
                    throw Error('Invalid static wallpaper');
                }
            }
            if ('workshop' in next && (!object(next.workshop) ||
                !['profiles','favorites','recent'].every(k=>Array.isArray(next.workshop[k]) && next.workshop[k].length<=512))) throw Error('Invalid workshop');
            fs.mkdirSync(path.dirname(file),{recursive:true});
            let current = {};
            try {current=readStrict();}
            catch(e) {
                if (e instanceof SyntaxError) fs.copyFileSync(file,file+'.corrupt-'+crypto.randomUUID(),fs.constants.COPYFILE_EXCL);
                else if (e.code!=='ENOENT') throw e;
            }
            const update = Object.fromEntries(Object.entries(next).filter(([k])=>fields.has(k)));
            const merged = {...current,...update};
            const serialized = JSON.stringify(merged,null,2);
            if (Buffer.byteLength(serialized)>MAX_BYTES) throw Error('Theme settings exceed the size limit');
            if (JSON.stringify(merged)===JSON.stringify(current)) return current;
            const temp = file+'.tmp-'+crypto.randomUUID();
            try {
                fs.writeFileSync(temp,serialized,{flag:'wx',mode:0o600,flush:true});
                fs.renameSync(temp,file);
            } finally {try {fs.unlinkSync(temp);} catch {}}
            return merged;
        },
    };
}
module.exports = {configStore,MAX_BYTES};
