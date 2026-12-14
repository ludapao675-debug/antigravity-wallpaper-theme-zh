'use strict';
// Package header and metadata parsing runs on a cancellable worker.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {parentPort} = require('node:worker_threads');
const {safeRelative,inside} = require('./media');

function resolveWeWorkshopDir() {
    if (process.env.AGY_WE_WORKSHOP_DIR) {
        return fs.existsSync(process.env.AGY_WE_WORKSHOP_DIR) ? path.resolve(process.env.AGY_WE_WORKSHOP_DIR) : null;
    }

    const candidates = [];
    if (process.platform === 'win32') {
        try {
            const regOut = execFileSync(
                'reg',
                ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
                { encoding: 'utf8', timeout: 1500, windowsHide: true }
            );
            const m = regOut.match(/SteamPath\s+REG_SZ\s+(.+)/i);
            if (m && m[1]) {
                const steamRoot = m[1].trim().replace(/\//g, '\\');
                candidates.push(path.join(steamRoot, 'steamapps', 'workshop', 'content', '431960'));
                const vdfPath = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
                if (fs.existsSync(vdfPath)) {
                    const vdf = fs.readFileSync(vdfPath, 'utf8');
                    for (const match of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
                        const libPath = match[1].replace(/\\\\/g, '\\');
                        candidates.push(path.join(libPath, 'steamapps', 'workshop', 'content', '431960'));
                    }
                }
            }
        } catch (_) {}

        for (const drive of ['C:', 'D:', 'E:', 'F:']) {
            candidates.push(path.join(drive, 'Program Files (x86)', 'Steam', 'steamapps', 'workshop', 'content', '431960'));
            candidates.push(path.join(drive, 'Program Files', 'Steam', 'steamapps', 'workshop', 'content', '431960'));
            candidates.push(path.join(drive, 'SteamLibrary', 'steamapps', 'workshop', 'content', '431960'));
            candidates.push(path.join(drive, 'Steam', 'steamapps', 'workshop', 'content', '431960'));
        }
    } else {
        const home = os.homedir();
        candidates.push(path.join(home, '.local', 'share', 'Steam', 'steamapps', 'workshop', 'content', '431960'));
        candidates.push(path.join(home, 'Library', 'Application Support', 'Steam', 'steamapps', 'workshop', 'content', '431960'));
    }

    const seen = new Set();
    for (const c of candidates) {
        const norm = path.normalize(c);
        if (seen.has(norm)) continue;
        seen.add(norm);
        if (fs.existsSync(norm)) return norm;
    }
    return null;
}

function localFile(itemDir, rel) {
    if (!safeRelative(rel)) return null;
    try {
        const file = fs.realpathSync(path.join(itemDir,rel));
        return inside(itemDir,file) && fs.statSync(file).isFile() ? file : null;
    } catch {return null;}
}

function parseImageDimensionsFromSlice(slice, mime) {
    try {
        if (mime === 'image/png' && slice.length >= 24) {
            const w = slice.readUInt32BE(16);
            const h = slice.readUInt32BE(20);
            if (w >= 64 && w <= 16384 && h >= 64 && h <= 16384) return { width: w, height: h };
        }
        if (mime === 'image/jpeg' && slice.length > 16) {
            let i = 2;
            while (i + 9 < slice.length) {
                if (slice[i] !== 0xff) {
                    i++;
                    continue;
                }
                const marker = slice[i + 1];
                if (marker === 0xff) {
                    i++;
                    continue;
                }
                if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
                    const h = slice.readUInt16BE(i + 5);
                    const w = slice.readUInt16BE(i + 7);
                    if (w >= 64 && w <= 16384 && h >= 64 && h <= 16384) return { width: w, height: h };
                    break;
                }
                if (marker === 0xd8 || marker === 0xd9) break;
                const segLen = slice.readUInt16BE(i + 2);
                if (segLen < 2) break;
                i += 2 + segLen;
            }
        }
    } catch (_) {}
    return null;
}

function inspectScenePkg(pkgPath) {
    let fd = null;
    try {
        const stat = fs.statSync(pkgPath);
        if (!stat.isFile() || stat.size < 64) return null;
        fd = fs.openSync(pkgPath, 'r');
        const hdrBuf = Buffer.alloc(Math.min(65536, stat.size));
        const hdrRead = fs.readSync(fd, hdrBuf, 0, hdrBuf.length, 0);
        if (hdrRead < 16) return null;

        let pos = 0;
        const verLen = hdrBuf.readUInt32LE(pos);
        pos += 4;
        if (verLen > 64 || pos + verLen + 4 > hdrRead) return null;
        pos += verLen;
        const entryCount = hdrBuf.readUInt32LE(pos);
        pos += 4;
        if (entryCount > 5000) return null;

        const entries = [];
        let hasPuppetWarp = false;
        for (let i = 0; i < entryCount; i++) {
            if (pos + 4 > hdrRead) return null;
            const nameLen = hdrBuf.readUInt32LE(pos);
            pos += 4;
            if (nameLen > 512 || pos + nameLen + 8 > hdrRead) return null;
            const name = hdrBuf.toString('utf8', pos, pos + nameLen);
            pos += nameLen;
            const ofs = hdrBuf.readUInt32LE(pos);
            const sz = hdrBuf.readUInt32LE(pos + 4);
            pos += 8;
            if (name.endsWith('.mdl') || name.includes('puppet')) hasPuppetWarp = true;
            entries.push({ name, ofs, sz });
        }

        const dataBase = pos;
        let sceneDims = null;
        try {
            const sjEntry = entries.find((e) => e.name === 'scene.json');
            if (sjEntry && sjEntry.sz > 10 && sjEntry.sz < 524288 && dataBase + sjEntry.ofs + sjEntry.sz <= stat.size) {
                const sjHead = Buffer.alloc(Math.min(4096, sjEntry.sz));
                const sr = fs.readSync(fd, sjHead, 0, sjHead.length, dataBase + sjEntry.ofs);
                const sjStr = sjHead.toString('utf8', 0, sr);
                const mProj = sjStr.match(/"orthogonalprojection"\s*:\s*\{[^}]*"height"\s*:\s*(\d+)[^}]*"width"\s*:\s*(\d+)/)
                    || sjStr.match(/"orthogonalprojection"\s*:\s*\{[^}]*"width"\s*:\s*(\d+)[^}]*"height"\s*:\s*(\d+)/);
                if (mProj) {
                    const isHeightFirst = sjStr.indexOf('"height"') < sjStr.indexOf('"width"');
                    const h = Number(isHeightFirst ? mProj[1] : mProj[2]);
                    const w = Number(isHeightFirst ? mProj[2] : mProj[1]);
                    if (w >= 640 && h >= 480) sceneDims = { width: w, height: h };
                }
            }
        } catch (_) {}

        entries.sort((a, b) => b.sz - a.sz);
        const peekBuf = Buffer.alloc(16384);
        const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const jpgMagic = Buffer.from([0xff, 0xd8, 0xff]);
        const ftypMagic = Buffer.from('ftyp', 'ascii');

        for (const e of entries.slice(0, 12)) {
            if (e.sz < 25000) continue;
            const absStart = dataBase + e.ofs;
            if (absStart >= stat.size) continue;
            const toRead = Math.min(peekBuf.length, e.sz, stat.size - absStart);
            const r = fs.readSync(fd, peekBuf, 0, toRead, absStart);
            const slice = peekBuf.subarray(0, r);

            const ftypIdx = slice.indexOf(ftypMagic);
            if (ftypIdx >= 4 && ftypIdx < 256) {
                const startOfs = absStart + ftypIdx - 4;
                const len = Math.min(e.sz - (ftypIdx - 4), stat.size - startOfs);
                return { mediaKind: 'video', mime: 'video/mp4', offset: startOfs, length: len, dims: sceneDims, hasPuppetWarp };
            }

            const pngIdx = slice.indexOf(pngMagic);
            if (pngIdx !== -1) {
                const startOfs = absStart + pngIdx;
                const len = Math.min(e.sz - pngIdx, stat.size - startOfs);
                const dims = sceneDims || parseImageDimensionsFromSlice(slice.subarray(pngIdx), 'image/png');
                return { mediaKind: 'image', mime: 'image/png', offset: startOfs, length: len, dims, hasPuppetWarp };
            }

            const jpgIdx = slice.indexOf(jpgMagic);
            if (jpgIdx !== -1) {
                const startOfs = absStart + jpgIdx;
                const len = Math.min(e.sz - jpgIdx, stat.size - startOfs);
                const dims = sceneDims || parseImageDimensionsFromSlice(slice.subarray(jpgIdx), 'image/jpeg');
                return { mediaKind: 'image', mime: 'image/jpeg', offset: startOfs, length: len, dims, hasPuppetWarp };
            }
        }
        return null;
    } catch (_) {
        return null;
    } finally {
        if (fd !== null) {
            try {
                fs.closeSync(fd);
            } catch (_) {}
        }
    }
}

function parseSceneManifestFromPkg(pkgPath, fallbackTitle = '') {
    let fd = null;
    const manifest = {
        ok: true,
        parallax: 1.0,
        windStrength: 0.45,
        waterStrength: 0.0,
        shimmerStrength: 0.35,
        particles: [],
    };
    try {
        const stat = fs.statSync(pkgPath);
        if (!stat.isFile() || stat.size < 64) return manifest;
        fd = fs.openSync(pkgPath, 'r');
        const hdrBuf = Buffer.alloc(Math.min(65536, stat.size));
        const hdrRead = fs.readSync(fd, hdrBuf, 0, hdrBuf.length, 0);
        if (hdrRead < 16) return manifest;

        let pos = 0;
        const verLen = hdrBuf.readUInt32LE(pos);
        pos += 4;
        if (verLen > 64 || pos + verLen + 4 > hdrRead) return manifest;
        pos += verLen;
        const entryCount = hdrBuf.readUInt32LE(pos);
        pos += 4;
        if (entryCount > 5000) return manifest;

        const entries = [];
        for (let i = 0; i < entryCount; i++) {
            if (pos + 4 > hdrRead) break;
            const nameLen = hdrBuf.readUInt32LE(pos);
            pos += 4;
            if (nameLen > 512 || pos + nameLen + 8 > hdrRead) break;
            const name = hdrBuf.toString('utf8', pos, pos + nameLen);
            pos += nameLen;
            const ofs = hdrBuf.readUInt32LE(pos);
            const sz = hdrBuf.readUInt32LE(pos + 4);
            pos += 8;
            entries.push({ name, ofs, sz });
        }
        const dataBase = pos;
        const sjEntry = entries.find((e) => e.name === 'scene.json');
        if (!sjEntry || sjEntry.sz <= 0 || sjEntry.sz > 5 * 1024 * 1024) return manifest;

        const sjBuf = Buffer.alloc(sjEntry.sz);
        fs.readSync(fd, sjBuf, 0, sjEntry.sz, dataBase + sjEntry.ofs);
        const sj = JSON.parse(sjBuf.toString('utf8').replace(/^\uFEFF/, ''));

        let windHits = 0;
        let waterHits = 0;
        let shimmerHits = 0;
        const pSet = new Set();

        const objs = Array.isArray(sj.objects) ? sj.objects : [];
        const allText = `${fallbackTitle} ${ objs.map((o) => `${o.name || ''} ${o.particle || ''}`).join(' ') }`.toLowerCase();

        for (const o of objs) {
            const effs = Array.isArray(o.effects) ? o.effects : [];
            for (const ef of effs) {
                const efName = `${ef.file || ''} ${ef.name || ''}`.toLowerCase();
                if (/foliage|sway|shake|wind|hair|cloth/.test(efName)) windHits++;
                if (/water|wave|ripple|flow|ocean|river|lake|sea/.test(efName)) waterHits++;
                if (/shimmer|shine|pulse|glow|bloom|light|bokeh|ray/.test(efName)) shimmerHits++;
            }
            if (o.particle || o.name) {
                const pName = `${o.name || ''} ${o.particle || ''}`.toLowerCase();
                if (/ember|spark|fire|ash|火|烬/.test(pName)) pSet.add('ember');
                if (/snow|winter|ice|雪/.test(pName)) pSet.add('snow');
                if (/rain|storm|drop|雨/.test(pName)) pSet.add('rain');
                if (/leaf|leaves|petal|flower|sakura|cherry|blossom|樱|叶|花/.test(pName)) pSet.add('petal');
                if (/star|blink|shoot|meteor|cosmic|night|星/.test(pName)) pSet.add('star');
                if (/shaft|ray|sun|beam|光|阳/.test(pName)) pSet.add('lightshaft');
                if (/dust|mote|fog|mist|cloud|smoke|尘|雾|云/.test(pName)) pSet.add('dust');
            }
        }

        if (/forest|spring|tree|flower|wind|樱|春|林|花/.test(allText) && pSet.size === 0) {
            pSet.add('petal');
            pSet.add('lightshaft');
        }
        if (/night|star|cosmic|witcher|hole|dark|夜|星/.test(allText) && pSet.size === 0) {
            pSet.add('star');
            pSet.add('dust');
        }
        if (pSet.size === 0) {
            pSet.add('dust');
            pSet.add('star');
        }

        manifest.windStrength = Math.min(1.25, 0.35 + windHits * 0.18);
        manifest.waterStrength = waterHits > 0 ? Math.min(1.2, 0.32 + waterHits * 0.22) : 0.18;
        manifest.shimmerStrength = Math.min(1.2, 0.3 + shimmerHits * 0.2);
        manifest.particles = Array.from(pSet);
        return manifest;
    } catch (_) {
        manifest.particles = ['dust', 'star'];
        return manifest;
    } finally {
        if (fd !== null) {
            try {
                fs.closeSync(fd);
            } catch (_) {}
        }
    }
}

function weFloatColorToHex(str) {
    const parts = String(str || '').trim().split(/\s+/).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
        const toHex = (v) => Math.max(0, Math.min(255, Math.round((v <= 1 ? v * 255 : v)))).toString(16).padStart(2, '0');
        return `#${toHex(parts[0])}${toHex(parts[1])}${toHex(parts[2])}`;
    }
    return '#19191d';
}

function loadWeSavedUserProperties(wsDir) {
    const byId = {};
    try {
        const cfgPath = path.resolve(wsDir, '..', '..', '..', 'common', 'wallpaper_engine', 'config.json');
        if (!fs.existsSync(cfgPath) || fs.lstatSync(cfgPath).size > 8*1024*1024 || fs.lstatSync(cfgPath).isSymbolicLink()) return byId;
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        for (const [topKey, topVal] of Object.entries(cfg)) {
            if (topKey.startsWith('?') || !topVal || typeof topVal !== 'object') continue;
            const wprops = topVal.wproperties;
            if (!wprops || typeof wprops !== 'object') continue;
            for (const [wpPath, monMap] of Object.entries(wprops)) {
                const m = wpPath.replace(/\\/g, '/').match(/\/431960\/(\d+)\//);
                if (!m || !monMap || typeof monMap !== 'object') continue;
                const monProps = monMap.Monitor0 || monMap.Monitor1 || Object.values(monMap)[0];
                if (monProps && typeof monProps === 'object') {
                    byId[m[1]] = monProps;
                }
            }
        }
    } catch (_) {}
    return byId;
}

function extractAuthorName(title, desc, id) {
    const t = String(title || '');
    const d = String(desc || '');
    const mBy = t.match(/\bby\s+([A-Za-z0-9_\u4e00-\u9fa5 -]{2,28})$/i);
    if (mBy) return mBy[1].trim();
    const mPipe = t.match(/\|\s*([A-Za-z0-9_\u4e00-\u9fa5 ._-]{2,24})$/);
    if (mPipe) return mPipe[1].trim();
    const mBrk = d.match(/【([^】]{2,20})】/);
    if (mBrk) return mBrk[1].trim();
    const mDash = t.match(/-([A-Za-z0-9_\u4e00-\u9fa5]{2,18})\d*$/);
    if (mDash) return mDash[1].trim();
    if (/wlop/i.test(t) || /wlop/i.test(d)) return 'WLOP';
    return '';
}

function formatResolutionLabel(dims, title) {
    const t = String(title || '').toLowerCase();
    if (dims && dims.width && dims.height) {
        let w = dims.width;
        let h = dims.height;
        if (w === 5160 && h === 2160) {
            return '3440 x 1440';
        }
        const is4k = w >= 3800 || h >= 2100 || t.includes('4k');
        return is4k ? `${w} x ${h} - 4K` : `${w} x ${h}`;
    }
    if (t.includes('3440') || t.includes('ultrawide') || t.includes('widescreen')) return '3440 x 1440';
    return '';
}

function scanWallpaperEngineItems() {
    const foundDir = resolveWeWorkshopDir();
    const wsDir = foundDir ? fs.realpathSync(foundDir) : null;
    if (!wsDir) return { workshopDir: null, items: [] };

    const savedWeById = loadWeSavedUserProperties(wsDir);
    const items = [];
    let entries = [];
    try {
        entries = fs.readdirSync(wsDir, { withFileTypes: true });
    } catch (_) {
        return { workshopDir: wsDir, items: [] };
    }

    for (const entry of entries) {
        if (!entry.isDirectory() || !/^\d{1,24}$/.test(entry.name)) continue;
        const id = entry.name;
        const itemDir = path.join(wsDir, id);
        const pjPath = localFile(itemDir,'project.json');
        if (!pjPath || fs.statSync(pjPath).size > 2*1024*1024) continue;
        try {
            const raw = fs.readFileSync(pjPath, 'utf8').replace(/^\uFEFF/, '');
            const data = JSON.parse(raw);
            const rawType = String(data.type || 'scene').toLowerCase();
            if (rawType !== 'video' && rawType !== 'web' && rawType !== 'scene') continue;

            let previewFile = String(data.preview || '').replace(/\\/g, '/');
            if (!previewFile || !localFile(itemDir,previewFile) || !/\.(gif|jpe?g|png|webp)$/i.test(previewFile)) {
                const fallback = ['preview.gif', 'preview.jpg', 'preview.png', 'preview.webp'].find((f) =>
                    localFile(itemDir,f)
                );
                previewFile = fallback || '';
            }

            let mtimeMs = 0;
            let totalBytes = 0;
            try {
                mtimeMs = fs.statSync(itemDir).mtimeMs;
                for (const f of fs.readdirSync(itemDir)) {
                    if (f === '.agy_orig_project.json') continue;
                    try {
                        const st = fs.lstatSync(path.join(itemDir, f));
                        if (st.isFile()) totalBytes += st.size;
                    } catch (_) {}
                }
            } catch (_) {}
            const sizeMb = `${Math.max(1, Math.round(totalBytes / (1024 * 1024)))} MB`;

            let schemeColor = '#19191d';
            const customProps = [];
            try {
                const rawProps = data && data.general && data.general.properties;
                if (rawProps && typeof rawProps === 'object') {
                    if (rawProps.schemecolor && rawProps.schemecolor.value) {
                        schemeColor = weFloatColorToHex(rawProps.schemecolor.value);
                    }
                    for (const [k, p] of Object.entries(rawProps)) {
                        if (!p || typeof p !== 'object' || k === 'schemecolor') continue;
                        const pType = String(p.type || '').toLowerCase();
                        if (!['bool', 'slider', 'combo', 'color'].includes(pType)) continue;
                        const rawText = String(p.text || k);
                        if (/<img\b|<a\s+href/i.test(rawText) || /^ahref/i.test(k)) continue;
                        const label = rawText.replace(/<[^>]+>/g, '').trim() || k;
                        if (label.startsWith('ui_browse_')) continue;
                        customProps.push({
                            key: k,
                            text: label,
                            type: pType,
                            value: pType === 'color' ? weFloatColorToHex(p.value) : p.value,
                            min: p.min !== undefined ? Number(p.min) : 0,
                            max: p.max !== undefined ? Number(p.max) : 100,
                            step: p.step !== undefined ? Number(p.step) : (p.max !== undefined && Number(p.max) <= 2 ? 0.05 : 1),
                            options: Array.isArray(p.options) ? p.options : [],
                            order: Number(p.order) || 100,
                        });
                    }
                    customProps.sort((a, b) => a.order - b.order);
                }
            } catch (_) {}

            const supportsAudio = Boolean(data && data.general && data.general.supportsaudioprocessing);
            const titleStr = String(data.title || id).trim();
            const author = extractAuthorName(titleStr, data.description || '', id);
            const subCount = 0;
            const savedWeProps = savedWeById[id] || {};

            const tags = [];
            if (Array.isArray(data.tags)) {
                for (const tg of data.tags) {
                    if (tg && !tags.includes(String(tg))) tags.push(String(tg));
                }
            }
            if (supportsAudio && !tags.includes('Audio responsive')) tags.push('Audio responsive');
            const ratingRaw = String(data.contentrating || 'Everyone');
            if (ratingRaw === 'Questionable') tags.push('PG13 - Parental guidance');
            else if (ratingRaw === 'Mature') tags.push('R - Mature');
            else tags.push('G - All ages');
            if (customProps.length > 0 && !tags.includes('Customizable')) tags.push('Customizable');

            if (rawType === 'video' || rawType === 'web') {
                const relFile = String(data.file || '').replace(/\\/g, '/');
                if (!relFile) continue;
                const fullFile = localFile(itemDir,relFile);
                if (!fullFile || !(rawType === 'video' ? /\.(mp4|webm|mov|ogg|mkv)$/i : /\.html?$/i).test(relFile)) continue;
                try {
                    mtimeMs = Math.max(mtimeMs, fs.statSync(fullFile).mtimeMs);
                } catch (_) {}
                items.push({
                    id,
                    type: rawType,
                    category: rawType,
                    title: titleStr,
                    author,
                    subCount,
                    sizeMb,
                    resolution: formatResolutionLabel(null, titleStr),
                    tags,
                    schemeColor,
                    supportsAudio,
                    savedWeProps,
                    relFile,
                    previewFile,
                    customProps,
                    mtimeMs,
                });
            } else {
                const pkgPath = localFile(itemDir,'scene.pkg');
                const pkgInfo = pkgPath ? inspectScenePkg(pkgPath) : null;
                const sceneManifest = pkgPath ? parseSceneManifestFromPkg(pkgPath,titleStr) : null;
                if (pkgInfo && pkgInfo.hasPuppetWarp && !tags.includes('Puppet Warp')) {
                    tags.push('Puppet Warp');
                }
                const resolution = formatResolutionLabel(pkgInfo ? pkgInfo.dims : null, titleStr);
                if (pkgInfo) {
                    try {
                        mtimeMs = Math.max(mtimeMs, fs.statSync(pkgPath).mtimeMs);
                    } catch (_) {}
                    items.push({
                        id,
                        type: pkgInfo.mediaKind === 'video' ? 'video' : 'image',
                        category: pkgInfo.mediaKind === 'video' ? 'scene-video' : 'scene',
                        title: titleStr,
                        author,
                        subCount,
                        sizeMb,
                        resolution,
                        tags,
                        schemeColor,
                        supportsAudio,
                        savedWeProps,
                        relFile: `__pkg__`,
                        previewFile,
                        pkgSlice: pkgInfo, sceneManifest,
                        customProps,
                        mtimeMs,
                    });
                } else if (previewFile) {
                    items.push({
                        id,
                        type: 'image',
                        category: 'scene',
                        title: titleStr,
                        author,
                        subCount,
                        sizeMb,
                        resolution,
                        tags,
                        schemeColor,
                        supportsAudio,
                        savedWeProps,
                        relFile: previewFile, sceneManifest,
                        previewFile,
                        customProps,
                        mtimeMs,
                    });
                }
            }
        } catch (_) {}
    }

    items.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));

    return {workshopDir:wsDir,items};
}


parentPort.postMessage(scanWallpaperEngineItems());
