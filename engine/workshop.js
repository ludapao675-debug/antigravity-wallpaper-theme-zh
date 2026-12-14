(() => {
  'use strict';

  const MODE_LABELS = { static: '静态专注', balanced: '均衡', quality: '画质优先' };
  const FORMAT = 'agy-workshop-preset';
  const CHUNK_BYTES = 192 * 1024;
  const MAX_STATIC_BYTES = 64 * 1024 * 1024;
  const MAX_COVER_BYTES = 240 * 1024;
  const COVER_MIME = 'image/webp';
  const mounted = new WeakMap();
  const STARTER = {
    name: '深海鎏金',
    settings: {
      palette: { primary: '#efc683', secondary: '#81b9d4' },
      dimming: 71, glassBlur: 4, inputStyle: 'glass', performanceMode: 'balanced'
    }
  };
  const flags = ['livePauseBlur', 'liveAudio'];
  const ranges = { dimming: [15, 92], glassBlur: [0, 16], avatarSize: [22, 52], avatarRadius: [0, 50] };
  const FONTS = ['host', 'yahei', 'dengxian', 'pingfang', 'songti', 'kaiti', 'fangsong'];
  const SYS_FONT_RE = /^sys:([\p{L}\p{N} ._-]{1,80})$/u;
  const isValidFont = value => typeof value === 'string' && (FONTS.includes(value) || SYS_FONT_RE.test(value));
  const FONT_OPTIONS = [
    ['host', '跟随宿主', 'system-ui, "Microsoft YaHei", sans-serif'],
    ['yahei', '微软雅黑', '"Microsoft YaHei", "PingFang SC", sans-serif'],
    ['dengxian', '等线', '"DengXian", "Microsoft YaHei", sans-serif'],
    ['pingfang', '苹方 / 思源', '"PingFang SC", "Source Han Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif'],
    ['songti', '宋体衬线', '"Source Han Serif SC", "Noto Serif CJK SC", "SimSun", serif'],
    ['kaiti', '楷体', '"KaiTi", "STKaiti", serif'],
    ['fangsong', '仿宋', '"FangSong", "STFangsong", serif']
  ];
  const typoRanges = { fontSize: [12, 20], lineHeight: [1.2, 2.2], letterSpacing: [0, 2], paragraphSpacing: [0, 24], chatWidth: [640, 1600] };
  const TYPO_OFF_SENTINEL = { fontSize: 11, lineHeight: 1.15, letterSpacing: 0, paragraphSpacing: 0, chatWidth: 620 };
  const typoIntegers = new Set(['fontSize', 'paragraphSpacing', 'chatWidth']);
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

  function profileName(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 40 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new Error('请输入 1 至 40 个字符的预设名称。');
    }
    return value.trim();
  }

  function appearance(source) {
    if (!isRecord(source)) throw new Error('缺少预设外观设置。');
    const settings = {};
    function keep(key, valid) {
      if (!Object.hasOwn(source, key)) return;
      if (!valid(source[key])) throw new Error('预设参数无效：' + key);
      settings[key] = source[key];
    }
    for (const key of ['themeName', 'bubbleName']) {
      keep(key, v => typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ·_-]{0,63}$/u.test(v) && !(v in Object.prototype));
    }
    keep('inputStyle', value => ['sync', 'double_gold', 'glass', 'minimal'].includes(value));
    keep('performanceMode', value => typeof value === 'string' && Object.hasOwn(MODE_LABELS, value));
    for (const [key, [min, max]] of Object.entries(ranges)) keep(key, v => Number.isInteger(v) && v >= min && v <= max);
    keep('fontFamily', isValidFont);
    for (const [key, [min, max]] of Object.entries(typoRanges)) {
      keep(key, v => v === 0 || (Number.isFinite(v) && (!typoIntegers.has(key) || Number.isInteger(v)) && v >= min && v <= max));
    }
    for (const key of flags) keep(key, v => typeof v === 'boolean');
    if (Object.hasOwn(source, 'palette')) {
      const p = source.palette;
      if (p !== null && !(isRecord(p) && color(p.primary) && color(p.secondary))) throw new Error('预设颜色无效。');
      settings.palette = p && { primary: p.primary.toLowerCase(), secondary: p.secondary.toLowerCase() };
    }
    if (!Object.keys(settings).length) throw new Error('预设中缺少可用设置。');
    return settings;
  }

  function exportProfile(profile) {
    return JSON.stringify({ format: FORMAT, version: 1, name: profileName(profile.name), settings: appearance(profile.settings) }, null, 2);
  }

  function importProfile(raw) {
    if (typeof raw !== 'string' || raw.length > 65536) throw new Error('预设文件超过 64 KiB。');
    const profile = JSON.parse(raw);
    if (profile?.format !== FORMAT || profile.version !== 1) throw new Error('请选择工坊导出的第 1 版 JSON 预设。');
    return { name: profileName(profile.name), settings: appearance(profile.settings) };
  }

  function extractPalette(pixels) {
    const buckets = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      const bucket = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      bucket.count++;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }
    if (!buckets.size) throw new Error('这张图片没有可提取的可见颜色。');
    const ranked = [...buckets.values()].sort((a, b) => b.count - a.count);
    const rgb = entry => [entry.r, entry.g, entry.b].map(c => Math.round(c / entry.count));
    const primary = rgb(ranked[0]);
    const distance = other => other.reduce((sum, c, i) => sum + (c - primary[i]) ** 2, 0);
    let secondary = ranked.map(rgb).find(alt => distance(alt) > 70 ** 2);
    if (!secondary) {
      const target = primary.reduce((a, b) => a + b) > 382 ? 24 : 235;
      secondary = primary.map(c => Math.round(c * 0.4 + target * 0.6));
    }
    const hex = values => '#' + values.map(c => c.toString(16).padStart(2, '0')).join('');
    return { primary: hex(primary), secondary: hex(secondary) };
  }

  function checked(result) {
    if (!result?.ok) throw new Error(String(result?.error || '本地媒体服务暂时不可用。'));
    return result;
  }

  function validVideo(item) {
    return isRecord(item) && item.type === 'video' && typeof item.id === 'string' && item.id.length > 0 &&
      typeof item.relFile === 'string' && item.relFile.length > 0 && !/^[\\/]|^[a-z][\w+.-]*:|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(item.relFile);
  }

  function encodeBytes(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  }

  async function uploadMedia(file, request, isCurrent = () => true, progress = () => {}, signal, { cover, image = false } = {}) {
    if (!file.size || file.size > (image ? MAX_STATIC_BYTES : 250 * 1024 ** 2)) {
      throw new Error(image ? '请选择大小在 64 MiB 以内的非空图片。' : '请选择大小在 250 MiB 以内的非空视频。');
    }
    const endpoint = image ? '/api/theme/static/import/' : '/api/theme/import/';
    function checkCurrent() {
      if (signal?.aborted || !isCurrent()) throw new Error('已取消本次导入。');
    }
    checkCurrent();
    const { uploadId } = checked(await request(endpoint + 'start', { name: file.name, type: file.type, size: file.size }));
    if (!uploadId) throw new Error('媒体服务未返回上传编号。');
    let aborting;
    const abortUpload = () => {
      if (!aborting) {
        try { aborting = Promise.resolve(request(endpoint + 'abort', { uploadId })).catch(() => {}); }
        catch { aborting = Promise.resolve(); }
      }
      return aborting;
    };
    signal?.addEventListener('abort', abortUpload, { once: true });
    try {
      for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
        checkCurrent();
        const bytes = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
        checkCurrent();
        checked(await request(endpoint + 'append', { uploadId, offset, base64: encodeBytes(bytes) }));
        progress(Math.round((offset + bytes.length) * 100 / file.size));
      }
      checkCurrent();
      const { item } = checked(await request(endpoint + 'finish', cover ? { uploadId, cover } : { uploadId }));
      const valid = image ? item?.type === 'image' && /^still-[a-f\d]{32}$/.test(item.id) &&
        /^media\.(?:jpg|jpeg|png|webp|bmp|avif)$/.test(item.relFile) : validVideo(item);
      if (!valid) throw new Error('媒体服务返回的壁纸记录无效。');
      return item;
    } catch (error) {
      await abortUpload();
      throw error;
    } finally {
      signal?.removeEventListener('abort', abortUpload);
    }
  }

  function loadMediaFrame(element, source, video, signal, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const complete = error => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        element.onload = element.onerror = element.onloadeddata = null;
        if (error) reject(error);
        else resolve();
      };
      const abort = () => complete(new Error('已取消读取素材。'));
      const timer = setTimeout(() => complete(new Error('读取素材超时，请检查文件后重试。')), timeout);
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      if (video) element.onloadeddata = () => complete();
      else element.onload = () => complete();
      element.onerror = () => complete(new Error(video ? '视频无法解码，请尝试 H.264 MP4 或 WebM。' : '无法读取图片，请选择有效的图片文件。'));
      element.src = source;
    });
  }

  function drawFrame(element, width, height, maxSize) {
    const scale = Math.min(1, maxSize / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
    return { canvas, ctx };
  }

  async function encodeVideoCover(video) {
    if (!video.videoWidth || !video.videoHeight) return '';
    let canvas = drawFrame(video, video.videoWidth, video.videoHeight, 1280).canvas;
    for (const [edge, quality] of [[1280, 0.9], [1280, 0.75], [720, 0.78]]) {
      if (edge === 720) canvas = drawFrame(video, video.videoWidth, video.videoHeight, edge).canvas;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, COVER_MIME, quality));
      if (!blob || blob.type !== COVER_MIME) return '';
      if (blob.size <= MAX_COVER_BYTES) return encodeBytes(new Uint8Array(await blob.arrayBuffer()));
    }
    return '';
  }

  async function makeLocalCover(source, signal) {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'auto';
    try {
      await loadMediaFrame(video, source, true, signal, 8000);
      return await encodeVideoCover(video);
    } finally {
      video.removeAttribute('src');
      video.load();
    }
  }

  // Decode locally before committing a wallpaper, so a broken file cannot replace a working one.
  async function inspectFile(file, video, colorsOnly, signal, preserveImage = false) {
    if (video && file.size > 250 * 1024 ** 2) throw new Error('视频大小上限为 250 MiB。');
    if (preserveImage && file.size > MAX_STATIC_BYTES) throw new Error('图片大小上限为 64 MiB。');
    if (!file.size) throw new Error('文件为空，请重新选择。');
    const url = URL.createObjectURL(file);
    const element = document.createElement(video ? 'video' : 'img');
    if (video) { element.muted = true; element.preload = 'auto'; }
    try {
      await loadMediaFrame(element, url, video, signal);
      const width = video ? element.videoWidth : element.naturalWidth;
      const height = video ? element.videoHeight : element.naturalHeight;
      if (!width || !height) throw new Error('素材尺寸无效。');
      if (video) {
        const cover = await encodeVideoCover(element);
        const thumbnail = cover ? `data:${COVER_MIME};base64,${cover}` : '';
        return { width, height, cover, thumbnail };
      }
      const { canvas, ctx } = drawFrame(element, width, height, 96);
      const thumbnail = canvas.toDataURL('image/webp', 0.82);
      let palette = null, wallpaper = '', sourceFile;
      try { palette = extractPalette(ctx.getImageData(0, 0, canvas.width, canvas.height).data); } catch {}
      if (!colorsOnly && preserveImage) {
        if (/\.(?:jpe?g|png|webp|bmp|avif)$/i.test(file.name)) {
          sourceFile = file;
        } else {
          const frame = drawFrame(element, width, height, 4096).canvas;
          const still = await new Promise(resolve => frame.toBlob(resolve, 'image/png'));
          if (!still) throw new Error('无法生成静态图片。');
          sourceFile = new File([still], file.name.replace(/\.[^.]+$/, '') + '.png', { type: 'image/png' });
        }
      } else if (!colorsOnly) wallpaper = drawFrame(element, width, height, 2560).canvas.toDataURL('image/webp', 0.85);
      return { width, height, thumbnail, palette, wallpaper, sourceFile };
    } finally {
      element.removeAttribute('src');
      if (video) element.load();
      URL.revokeObjectURL(url);
    }
  }

  function library(state) {
    const data = state.workshop || {};
    const ids = values => Array.isArray(values) ? [...new Set(values.filter(v => typeof v === 'string'))] : [];
    return {
      profiles: Array.isArray(data.profiles) ? data.profiles.filter(p => isRecord(p) && typeof p.name === 'string' && isRecord(p.settings)) : [],
      recent: ids(data.recent), favorites: ids(data.favorites)
    };
  }

  let wallpaperIntake;
  function startWallpaperIntake() {
    wallpaperIntake?.abort();
    wallpaperIntake = new AbortController();
    return wallpaperIntake;
  }

  function wallpaperKind(file) {
    if (/\.(mp4|webm)$/i.test(file.name)) return 'video';
    if (/^image\//i.test(file.type) || /\.(png|webp|jpe?g|gif|avif|bmp)$/i.test(file.name)) return 'image';
    return null;
  }

  async function readWallpaper(file, kind, api, intake, current, startTransfer, progress) {
    const info = await inspectFile(file, kind === 'video', false, intake.signal, kind === 'image' && api.preserveStaticImages);
    if (!current()) return null;
    if (kind === 'image') {
      if (info.sourceFile) {
        startTransfer?.();
        const { id, title, relFile } = await uploadMedia(info.sourceFile, api.request, current, progress, intake.signal, { image: true });
        return current() ? { info, patch: { staticWallpaper: { id, title, relFile }, customWp: '', wpEnabled: true, liveWp: null } } : null;
      }
      if (!info.wallpaper.startsWith('data:image/')) throw new Error('图片处理失败。');
      return { info, patch: { customWp: info.wallpaper, wpEnabled: true, liveWp: null } };
    }
    startTransfer?.();
    const video = await uploadMedia(file, api.request, current, progress, intake.signal, { cover: info.cover });
    if (!current()) return null;
    const useDataPoster = !video.previewFile && info.thumbnail.length > 0 && info.thumbnail.length <= 100000;
    return { info, video: useDataPoster ? { ...video, posterData: info.thumbnail } : video };
  }

  function selectWallpaperVideo(api, video, extra = {}) {
    const stored = library(api.getState());
    const recent = [video.id, ...stored.recent.filter(id => id !== video.id)].slice(0, 32);
    api.apply({ ...extra, liveWp: video, wpEnabled: true, workshop: { ...stored, recent } });
  }

  const dropInputs = '.surface-composer,.surface-composer-card,[data-testid="input-box"],' +
    '[data-testid="input-box-bottom-toolbar"],[contenteditable]:not([contenteditable="false"]),' +
    'input,textarea,[role="textbox"],.monaco-editor,.aw-drop,.agy-sw-drop';

  function wallpaperDestination(event) {
    const elements = event.composedPath().filter(node => typeof node.matches === 'function');
    return elements.some(node => node.matches('.agy-shell,#agy-custom-theme-modal-dialog')) &&
      !elements.some(node => node.matches(dropInputs));
  }

  function mightBeWallpaper(transfer) {
    if (!transfer) return false;
    const files = Array.from(transfer.files || []);
    if (files.length) return files.some(wallpaperKind);
    const items = Array.from(transfer.items || []).filter(item => item.kind === 'file');
    if (items.length) {
      return items.some(({ type }) => !type || type === 'application/octet-stream' ||
        /^image\//i.test(type) || /^video\/(mp4|webm)$/i.test(type));
    }
    return Array.from(transfer.types || []).includes('Files');
  }

  function attachWallpaperDrop(api, signal) {
    let intake, message, hideMessage;

    function notify(text, timeout = 0) {
      clearTimeout(hideMessage);
      if (!message) {
        message = document.createElement('div');
        message.setAttribute('role', 'status');
        message.style.cssText = 'position:fixed;top:52px;left:50%;transform:translateX(-50%);z-index:2147483500;' +
          'pointer-events:none;max-width:calc(100vw - 32px);padding:8px 14px;border:1px solid #5a6d80;' +
          'border-radius:8px;background:#132333;color:#f6f4ee;font:13px/1.5 system-ui;overflow-wrap:anywhere';
        document.body.append(message);
      }
      message.textContent = text;
      if (timeout) hideMessage = setTimeout(() => {
        message.remove();
        message = null;
      }, timeout);
    }

    function acceptDrag(event) {
      if (!wallpaperDestination(event) || !mightBeWallpaper(event.dataTransfer)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      event.dataTransfer.dropEffect = 'copy';
    }

    async function drop(event) {
      if (!wallpaperDestination(event)) return;
      const file = Array.from(event.dataTransfer?.files || []).find(wallpaperKind);
      if (!file) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const job = intake = startWallpaperIntake();
      const current = () => !job.signal.aborted && !signal.aborted;
      job.signal.addEventListener('abort', () => {
        clearTimeout(hideMessage);
        message?.remove();
        message = null;
      }, { once: true });
      const kind = wallpaperKind(file);
      notify('正在读取壁纸…');
      try {
        const result = await readWallpaper(file, kind, api, job, current,
          () => notify('正在导入壁纸…'),
          percent => { if (current()) notify('正在导入视频壁纸… ' + percent + '%'); });
        if (!result || !current()) return;
        if (result.video) selectWallpaperVideo(api, result.video);
        else api.apply(result.patch);
        notify(result.video && api.getState().performanceMode === 'static'
          ? '已选中视频壁纸。切到均衡或画质优先即可播放。'
          : '已更换壁纸。', 2600);
      } catch (error) {
        if (current()) notify(error.message || '更换壁纸失败，请重试。', 4200);
      }
    }

    const options = { capture: true, signal };
    window.addEventListener('dragenter', acceptDrag, options);
    window.addEventListener('dragover', acceptDrag, options);
    window.addEventListener('drop', drop, options);
    signal.addEventListener('abort', () => {
      intake?.abort();
      clearTimeout(hideMessage);
      message?.remove();
      message = null;
    }, { once: true });
  }

  function readableInk(hex) {
    const linear = hex.slice(1).match(/../g).map(c => parseInt(c, 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return (0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]) > 0.179 ? '#000' : '#fff';
  }

  const markup = `
    <style>
      .agy-workshop { color-scheme:dark; font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif; color:#f2f1ed; background:#18202a; background:linear-gradient(135deg,#202833,#151c25 80%); border:1px solid #46505b; border-radius:12px; padding:clamp(12px,2vw,21px); margin-bottom:16px; }
      .agy-workshop *, .agy-workshop { box-sizing:border-box; }
      .agy-workshop [hidden] { display:none!important; }
      .agy-workshop h2,.agy-workshop h3 { color:inherit; margin:0; line-height:1.35; }
      .agy-workshop h2 { font-size:19px; font-weight:650; }
      .agy-workshop h3 { font-size:14px; font-weight:650; }
      .agy-workshop .aw-head,.agy-workshop .aw-row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
      .agy-workshop .aw-head { justify-content:space-between; border-bottom:1px solid #3b4652; padding-bottom:12px; }
      .agy-workshop .aw-brand { display:flex; align-items:center; gap:8px; }
      .agy-workshop .aw-symbol { flex:none; width:23px; height:23px; border-radius:6px; border:1px solid #5c7281; background:radial-gradient(circle at 50% 30%,#f1bf72 16%,transparent 18%),linear-gradient(166deg,transparent 56%,#f1bf72 57% 62%,transparent 64% 71%,#71d3e3 73% 79%,transparent 81%),#101e2e; }
      .agy-workshop .aw-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr)); gap:16px 22px; margin-top:14px; }
      .agy-workshop .aw-group { display:grid; align-content:start; gap:8px; min-width:0; }
      .agy-workshop label { display:inline-flex; align-items:center; flex-wrap:wrap; gap:6px; }
      .agy-workshop button,.agy-workshop select,.agy-workshop input[type=text] { min-width:0; max-width:100%; min-height:31px; border:1px solid #53606c; border-radius:6px; background:#232e3a; color:#f2f1ed; font:inherit; padding:4px 9px; }
      .agy-workshop button,.agy-workshop select { cursor:pointer; }
      .agy-workshop button:hover:enabled { background:#334455; }
      .agy-workshop button:disabled { opacity:.48; cursor:default; }
      .agy-workshop :focus-visible { outline:2px solid #9bd7f4; outline-offset:2px; }
      .agy-workshop .aw-drop { display:grid; text-align:left; width:100%; gap:1px; border:1px dashed #b19a72; background:#2a3034; padding:10px 13px; }
      .agy-workshop .aw-drop.aw-over { outline:2px solid #ecc991; }
      .agy-workshop .aw-drop strong { color:#edd2a6; }
      .agy-workshop small,.agy-workshop .aw-note { font-size:12px; color:#bfccd7; }
      .agy-workshop select[data-key=media],.agy-workshop select[data-key=profiles],.agy-workshop input[type=text] { flex:1 1 120px; }
      .agy-workshop .aw-sample { border:1px solid #53606c; border-radius:6px; overflow:hidden; background:#18212b; }
      .agy-workshop .aw-title { padding:3px 10px; font-size:12px; font-weight:600; }
      .agy-workshop .aw-body { display:flex; align-items:stretch; }
      .agy-workshop .aw-side { padding:8px; min-width:42px; }
      .agy-workshop .aw-chat { flex:1; padding:6px 10px; display:grid; gap:5px; min-width:0; }
      .agy-workshop .aw-bubble,.agy-workshop .aw-input { border:1px solid; border-radius:5px; padding:2px 7px; }
      .agy-workshop .aw-bubble { justify-self:start; }
      .agy-workshop .aw-presets { border-top:1px solid #3b4652; margin-top:14px; padding-top:12px; }
      .agy-workshop .aw-presets summary { cursor:pointer; font-weight:650; }
      .agy-workshop .aw-presets .aw-row { margin-top:8px; }
      .agy-workshop .aw-status { overflow-wrap:anywhere; color:#d9c6a5; margin-top:8px; }
      .agy-workshop .aw-status:empty { margin:0; }
      .agy-workshop .aw-thumb { max-height:55px; max-width:90px; border-radius:4px; object-fit:contain; }
      .agy-workshop progress { width:100%; height:5px; accent-color:#d5b378; }
      .agy-workshop input[type=range] { flex:1 1 80px; min-width:0; accent-color:#d5b378; }
      .agy-workshop .aw-type label { display:flex; width:100%; }
      .agy-workshop .aw-type label span { min-width:44px; text-align:right; font-size:12px; color:#bfccd7; }
      .aw-type { display:grid; align-content:start; gap:10px; min-width:0; color:#f2f1ed; font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif; }
      .aw-type * { box-sizing:border-box; }
      .aw-type h3 { color:inherit; margin:0; font-size:14px; font-weight:650; line-height:1.35; }
      .aw-type label { display:flex; align-items:center; gap:8px; width:100%; }
      .aw-type label span { min-width:46px; text-align:right; font-size:12px; color:#bfccd7; }
      .aw-type input[type=range] { flex:1 1 80px; min-width:0; accent-color:#d5b378; cursor:pointer; }
      .aw-type select, .aw-type button { min-height:29px; border:1px solid #53606c; border-radius:6px; background:#232e3a; color:#f2f1ed; font:inherit; padding:3px 9px; cursor:pointer; }
      .aw-type select:hover, .aw-type button:hover { background:#334455; }
      .aw-type .aw-type-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
      .aw-type .aw-font-chips { display:flex; flex-wrap:wrap; gap:6px; }
      .aw-type .aw-font-chip { font-size:12px; padding:3px 9px; border-radius:999px; border:1px solid #53606c; background:#1c2530; color:#d7dfe7; }
      .aw-type .aw-font-chip[aria-pressed="true"] { border-color:#efc683; background:rgba(239,198,131,0.2); color:#fff4d8; font-weight:600; }
      .aw-type .aw-typo-preview { border:1px solid #3f4b57; border-radius:8px; background:rgba(12,17,24,0.72); padding:10px 12px; display:grid; gap:6px; }
      .aw-type .aw-typo-preview p { margin:0; }
      .aw-type .aw-typo-preview code { font-family:ui-monospace,"Cascadia Code",Consolas,monospace; font-size:12px; letter-spacing:normal; background:rgba(255,255,255,0.08); padding:1px 5px; border-radius:4px; }
      .aw-type input[type=text] { min-height:29px; border:1px solid #53606c; border-radius:6px; background:#19222c; color:#f2f1ed; font:inherit; padding:3px 9px; flex:1 1 110px; min-width:0; }
      .aw-type small { font-size:12px; color:#bfccd7; }
    </style>
    <header class="aw-head">
      <h2 class="aw-brand" data-key="heading"><span class="aw-symbol" aria-hidden="true"></span>陆大炮主题工坊</h2>
      <div class="aw-row">
        <label data-key="modeLabel">性能档位 <select data-key="mode"><option value="static">静态专注</option><option value="balanced">均衡</option><option value="quality">画质优先</option></select></label>
        <button type="button" data-key="native">对比原生界面</button>
      </div>
    </header>
    <div class="aw-grid">
      <section class="aw-group" data-key="mediaSection" aria-label="本地壁纸">
        <h3>本地壁纸</h3>
        <button data-key="drop" class="aw-drop" type="button"><strong>拖入图片或视频</strong><small>或点击选择文件 · 视频上限 250 MiB</small></button>
        <input hidden data-key="file" type="file" aria-label="选择壁纸文件" accept="image/*,video/mp4,video/webm,.mp4,.webm">
        <progress hidden data-key="progress" max="100" value="0" aria-label="视频导入进度"></progress>
        <div class="aw-row" data-key="metadata" hidden><img class="aw-thumb" data-key="thumb" alt="所选壁纸预览"><small data-key="dimensions"></small></div>
        <div class="aw-group" data-key="mediaBrowser">
          <div class="aw-row">
            <select data-key="filter" aria-label="视频范围"><option value="recent">最近使用</option><option value="favorites">我的收藏</option><option value="all">全部导入</option></select>
            <select data-key="media" aria-label="已导入的视频"></select>
          </div>
          <div class="aw-row">
            <button type="button" data-key="useVideo">使用视频</button>
            <button type="button" data-key="star">收藏视频</button>
            <button type="button" data-key="refresh">刷新素材</button>
          </div>
        </div>
      </section>
      <section class="aw-group" aria-label="壁纸取色">
        <h3 data-key="paletteHeading">壁纸取色</h3>
        <div class="aw-sample" aria-label="配色预览">
          <div class="aw-title" data-key="title">标题栏</div>
          <div class="aw-body"><span class="aw-side" data-key="side">侧栏</span>
            <div class="aw-chat"><span class="aw-bubble" data-key="bubble">聊天气泡</span><span class="aw-input" data-key="sampleInput">输入框</span></div>
          </div>
        </div>
        <small data-key="colors"></small>
        <div class="aw-row"><button type="button" data-key="pickColor">从图片取色</button><button type="button" data-key="applyColor" disabled>应用配色</button></div>
        <input type="file" data-key="colorFile" accept="image/*" hidden aria-label="选择取色图片">
      </section>
      <section class="aw-group aw-type" data-key="typoSection" aria-label="文字与排版">
        <div class="aw-type-head">
          <h3>文字与排版</h3>
          <button type="button" data-key="resetTypo" title="全部恢复宿主默认">↺ 恢复默认</button>
        </div>
        <div class="aw-font-chips" data-key="fontChips" role="group" aria-label="快捷切换字体">${FONT_OPTIONS.map(([id, label]) => `<button type="button" class="aw-font-chip" data-font="${id}" aria-pressed="false">${label}</button>`).join('')}</div>
        <label>系统字体 <input type="text" data-key="fontSearch" aria-label="搜索系统字体" placeholder="搜索本机字体（例如 黑体 / KaiTi / JetBrains）"></label>
        <label>正文字体 <select data-key="fontFamily"><optgroup label="常用预设">${FONT_OPTIONS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</optgroup><optgroup label="本机系统字体（加载中…）" data-key="sysFontGroup"></optgroup></select></label>
        <label>字号 <input type="range" data-key="fontSize" min="11" max="20" step="1"><span data-key="fontSizeVal"></span></label>
        <label>行高 <input type="range" data-key="lineHeight" min="1.15" max="2.2" step="0.05"><span data-key="lineHeightVal"></span></label>
        <label>字距 <input type="range" data-key="letterSpacing" min="0" max="2" step="0.1"><span data-key="letterSpacingVal"></span></label>
        <label>段距 <input type="range" data-key="paragraphSpacing" min="0" max="24" step="1"><span data-key="paragraphSpacingVal"></span></label>
        <label>对话列宽 <input type="range" data-key="chatWidth" min="620" max="1600" step="20"><span data-key="chatWidthVal"></span></label>
        <div class="aw-typo-preview" data-key="typoPreview">
          <p data-key="typoPreviewLine1">实时预览：拖动滑条立即生效，对话正文与列表同步变化。</p>
          <p data-key="typoPreviewLine2">English &amp; Code: <code>const font = "monospace";</code>（代码块保持等宽）</p>
        </div>
        <small>滑到最左即恢复宿主默认/全宽；拖动过程实时预览效果。</small>
      </section>
    </div>
    <details class="aw-presets" data-key="profilesPanel" open>
      <summary>主题预设</summary>
      <div class="aw-row"><select data-key="profiles" aria-label="已存预设"></select><button type="button" data-key="useProfile">使用预设</button><button type="button" data-key="export">导出 JSON</button><button type="button" data-key="import">导入 JSON</button><input hidden data-key="jsonFile" type="file" accept=".json,application/json" aria-label="选择预设文件"></div>
      <div class="aw-row"><input data-key="name" type="text" maxlength="40" aria-label="预设名称" placeholder="预设名称"><button type="button" data-key="save">保存当前预设</button><button type="button" data-key="rename">重命名</button><button type="button" data-key="delete">删除预设</button></div>
      <small>分享文件包含配色、外观和性能设置。本机预设可同时恢复已导入的视频。</small>
    </details>
    <div class="aw-status" data-key="status" role="status" aria-live="polite" aria-atomic="true"></div>
    <div class="aw-status" data-key="mediaError" role="status" hidden></div>`;

  function mount(container, api) {
    const studioHost = container.querySelector('#agy-studio-workshop-host');
    const host = studioHost || container;
    mounted.get(host)?.();
    const root = document.createElement('section');
    root.className = 'agy-workshop';
    root.setAttribute('aria-label', '陆大炮主题工坊');
    root.innerHTML = markup;
    host.prepend(root);
    const ui = Object.fromEntries([...root.querySelectorAll('[data-key]')].map(el => [el.dataset.key, el]));
    const typoHost = container.querySelector('#agy-typo-host');
    const modeHost = container.querySelector('#agy-we-performance');
    const localLibrary = container.querySelector('#agy-we-local-library');
    const mediaHost = container.querySelector('#agy-we-local-tools');
    const mediaStatus = container.querySelector('#agy-we-local-status');
    if (typoHost) typoHost.append(ui.typoSection);
    if (modeHost) {
      ui.modeLabel.classList.add('we-row');
      ui.mode.classList.add('we-field', 'we-sel');
      modeHost.append(ui.modeLabel);
    }
    if (mediaHost) {
      ui.filter.classList.add('we-field');
      ui.media.classList.add('we-field');
      ui.useVideo.classList.add('we-button');
      ui.star.classList.add('we-button');
      mediaHost.append(ui.mediaBrowser);
      ui.refresh.remove();
      ui.mediaSection.remove();
    }
    if (studioHost) {
      ui.heading.textContent = '自定义配色';
      ui.paletteHeading.remove();
      ui.profilesPanel.open = false;
      ui.profilesPanel.querySelector('summary').textContent = '保存的主题预设';
      ui.export.textContent = '导出预设';
      ui.import.textContent = '导入预设';
    }
    const lib = () => library(api.getState());
    const data = new Map();
    let mediaVersion = 0;
    let listVersion = 0;
    let paletteVersion = 0;
    let pendingPalette = null;
    let mediaIntake, colorIntake;
    const downloads = new Map();
    function status(message, target = ui.status) {
      target.textContent = message;
      target.hidden = !message;
    }
    const reportMedia = message => status(message, mediaStatus || ui.status);
    function setLibrary(patch) { api.apply({ workshop: { ...lib(), ...patch } }); }
    function handler(fn, report = status) {
      return async () => {
        try { await fn(); }
        catch (e) { if (root.isConnected) report(e.message || String(e)); }
      };
    }
    function pick(input, action, report) {
      input.onchange = handler(async () => {
        const file = input.files[0];
        input.value = '';
        if (file) await action(file);
      }, report);
    }
    function updateControls() {
      ui.mode.value = api.getState().performanceMode || 'balanced';
      const native = Boolean(api.isNativePreview());
      ui.native.setAttribute('aria-pressed', String(native));
      ui.native.textContent = native ? '恢复主题' : '对比原生界面';
      updateTypography();
    }
    const TYPO_KEYS = ['fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'chatWidth'];
    function decodeTypoInput(key, rawValue) {
      const n = Number(rawValue);
      if (!Number.isFinite(n)) return 0;
      const off = TYPO_OFF_SENTINEL[key];
      if (off > 0 && n <= off) return 0;
      return n <= 0 ? 0 : n;
    }
    function encodeTypoSlider(key, value) {
      const v = Number(value) || 0;
      const off = TYPO_OFF_SENTINEL[key];
      return v === 0 && off > 0 ? off : v;
    }
    function typoLabel(key, value) {
      if (!value) return key === 'chatWidth' ? '全宽' : '跟随';
      if (key === 'lineHeight') return Number(value).toFixed(2);
      if (key === 'letterSpacing') return Number(value).toFixed(1) + 'px';
      return value + 'px';
    }
    let systemFonts = [];
    let listedFontFamily;
    function renderFontSelectOptions(filterText = '') {
      const ff = api.getState().fontFamily || 'host';
      const q = String(filterText || '').trim().toLowerCase();
      const matched = q ? systemFonts.filter(n => n.toLowerCase().includes(q)) : systemFonts;
      const sysGroup = ui.sysFontGroup;
      if (sysGroup) {
        sysGroup.label = systemFonts.length
          ? (q ? `匹配系统字体（${matched.length}/${systemFonts.length}）` : `本机系统字体（${systemFonts.length} 个）`)
          : '本机系统字体（未读取到）';
        const list = matched.slice(0, 300);
        const curSys = SYS_FONT_RE.exec(ff)?.[1];
        if (curSys && !list.includes(curSys)) list.unshift(curSys);
        sysGroup.replaceChildren(...list.map(name => new Option(name, 'sys:' + name)));
      }
      ui.fontFamily.value = ff;
      listedFontFamily = ff;
    }
    let fontsRequested = false;
    async function loadSystemFonts() {
      if (fontsRequested) return;
      fontsRequested = true;
      try {
        const res = await api.request('/api/theme/fonts');
        if (!root.isConnected) return;
        if (!res?.ok || !Array.isArray(res.fonts)) { fontsRequested = false; return; }
        systemFonts = res.fonts.filter(n => typeof n === 'string' && SYS_FONT_RE.test('sys:' + n));
        renderFontSelectOptions(ui.fontSearch?.value || '');
      } catch { fontsRequested = false; }
    }
    function syncTypoPreview(state) {
      if (!ui.typoPreview) return;
      const ff = state.fontFamily || 'host';
      const fontMeta = FONT_OPTIONS.find(([id]) => id === ff);
      const sysMatch = SYS_FONT_RE.exec(ff);
      ui.typoPreview.style.fontFamily = fontMeta ? fontMeta[2] : (sysMatch ? `"${sysMatch[1]}", "Microsoft YaHei", sans-serif` : '');
      ui.typoPreview.style.fontSize = state.fontSize ? state.fontSize + 'px' : '13px';
      ui.typoPreview.style.lineHeight = state.lineHeight ? String(state.lineHeight) : '1.5';
      ui.typoPreview.style.letterSpacing = state.letterSpacing ? state.letterSpacing + 'px' : 'normal';
      if (ui.typoPreviewLine1) ui.typoPreviewLine1.style.marginBottom = state.paragraphSpacing ? state.paragraphSpacing + 'px' : '0px';
    }
    function updateTypography() {
      const st = api.getState();
      const ff = st.fontFamily || 'host';
      if (listedFontFamily !== ff) renderFontSelectOptions(ui.fontSearch?.value || '');
      ui.fontChips?.querySelectorAll('[data-font]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.font === ff));
      });
      for (const key of TYPO_KEYS) {
        const value = st[key] || 0;
        ui[key].value = String(encodeTypoSlider(key, value));
        ui[key + 'Val'].textContent = typoLabel(key, value);
      }
      syncTypoPreview(st);
    }

    const selectedVideo = () => data.get(ui.media.value);
    function mediaButtons() {
      const favorite = lib().favorites.includes(ui.media.value);
      ui.star.textContent = favorite ? '取消收藏' : '收藏视频';
      ui.star.setAttribute('aria-pressed', String(favorite));
      ui.star.disabled = !selectedVideo() && !favorite;
      ui.useVideo.disabled = !selectedVideo();
    }
    function renderMedia(preferred) {
      const stored = lib();
      const filter = ui.filter.value;
      const ids = filter === 'all' ? [...data.keys()] : stored[filter];
      const previous = preferred || ui.media.value || api.getState().liveWp?.id;
      ui.media.replaceChildren(...ids.map(id => new Option(data.get(id)?.title || '素材暂不可用', id)));
      if (!ids.length) ui.media.add(new Option(filter === 'favorites' ? '暂无收藏' : '暂无视频', ''));
      if (ids.includes(previous)) ui.media.value = previous;
      mediaButtons();
      if (localLibrary) localLibrary.hidden = !data.size;
    }
    async function refreshMedia(showMessage) {
      const token = ++listVersion;
      try {
        const result = checked(await api.request('/api/theme/import/list'));
        if (!Array.isArray(result.items)) throw new Error('媒体服务未返回素材列表。');
        if (token !== listVersion || !root.isConnected) return;
        updateMediaItems(result.items);
        if (showMessage) reportMedia('已刷新，共 ' + data.size + ' 个视频。');
      } catch (e) {
        if (root.isConnected && token === listVersion && (showMessage || !mediaHost)) reportMedia('无法读取本地素材。' + e.message);
      }
    }
    function updateMediaItems(items) {
      data.clear();
      for (const item of items) if (validVideo(item)) data.set(item.id, item);
      renderMedia();
    }
    function rememberVideo(item, extra = {}) {
      const active = api.getState().liveWp;
      const posterData = item.posterData || data.get(item.id)?.posterData || (active?.id === item.id && active.posterData);
      if (!item.previewFile && posterData) item = { ...item, posterData };
      selectWallpaperVideo(api, item, extra);
      ui.filter.value = 'recent';
      renderMedia(item.id);
    }
    function showPalette(palette) {
      const p = palette || STARTER.settings.palette;
      ui.title.style.backgroundColor = p.primary;
      ui.title.style.color = readableInk(p.primary);
      ui.side.style.backgroundColor = p.secondary;
      ui.side.style.color = readableInk(p.secondary);
      ui.bubble.style.borderColor = p.secondary;
      ui.bubble.style.backgroundColor = `color-mix(in srgb, ${p.secondary} 15%, #10151c)`;
      ui.sampleInput.style.borderColor = p.primary;
      ui.sampleInput.style.backgroundColor = `color-mix(in srgb, ${p.primary} 20%, #10151c)`;
      ui.colors.textContent = '主色 ' + p.primary.toUpperCase() + '　辅助色 ' + p.secondary.toUpperCase();
      ui.applyColor.disabled = !pendingPalette;
    }

    async function chooseFile(file, colorsOnly = false, feedback = ui) {
      const kind = wallpaperKind(file);
      const isVideo = !colorsOnly && kind === 'video';
      if (!isVideo && /^video\//i.test(file.type)) throw new Error('请选择 MP4 或 WebM 视频。');
      if (!isVideo && kind !== 'image') {
        throw new Error('请选择图片或支持的视频格式。');
      }
      const token = colorsOnly ? mediaVersion : ++mediaVersion;
      const colors = !isVideo ? ++paletteVersion : paletteVersion;
      const intake = colorsOnly ? new AbortController() : startWallpaperIntake();
      if (colorsOnly) {
        colorIntake?.abort();
        colorIntake = intake;
      } else {
        mediaIntake = intake;
      }
      const current = () => !intake.signal.aborted && root.isConnected &&
        (colorsOnly ? colors === paletteVersion : token === mediaVersion);
      const report = message => status(message, feedback.status);
      const progress = feedback.progress;
      if (!colorsOnly) {
        ui.progress.hidden = true;
        if (api.videoImport) api.videoImport.progress.hidden = true;
        if (api.imageImport?.progress) api.imageImport.progress.hidden = true;
      }
      report('正在读取 ' + file.name + '…');
      try {
        const result = colorsOnly
          ? { info: await inspectFile(file, false, true, intake.signal) }
          : await readWallpaper(file, kind, api, intake, current, () => {
            if (progress) {
              progress.value = 0;
              progress.hidden = false;
            }
            report('正在导入 ' + file.name + '…');
          }, percent => { if (current() && progress) progress.value = percent; });
        if (!result || !current()) return;
        const { info, video, patch } = result;
        if (colorsOnly && !info.palette) throw new Error('图片透明区域过多，无法提取配色。');
        if (!isVideo && colors === paletteVersion) {
          pendingPalette = info.palette;
          showPalette(pendingPalette);
        }
        if (colorsOnly) { report('已提取配色，请查看预览后应用。'); return; }
        if (video) {
          listVersion++;
          data.set(video.id, video);
          rememberVideo(video);
        } else {
          (feedback.apply || api.apply)(patch);
        }
        ui.metadata.hidden = false;
        ui.thumb.hidden = !info.thumbnail;
        if (info.thumbnail) ui.thumb.src = info.thumbnail;
        ui.dimensions.textContent = [file.name, info.width + ' × ' + info.height, (file.size / 1048576).toFixed(1) + ' MiB'].join(' · ');
        report(isVideo && api.getState().performanceMode === 'static' ? '视频已选中。切换到均衡或画质优先即可播放。' : '已应用壁纸。');
      } catch (e) {
        if (current()) report(e.message || '导入失败，请重试。');
      } finally {
        if (!colorsOnly && root.isConnected && token === mediaVersion) {
          if (progress) progress.hidden = true;
          if (intake.signal.aborted) report('');
        }
      }
    }

    ui.drop.onclick = () => ui.file.click();
    pick(ui.file, file => chooseFile(file));
    if (api.videoImport) {
      const feedback = api.videoImport;
      pick(feedback.input, file => {
        if (wallpaperKind(file) !== 'video') throw new Error('请选择 MP4 或 WebM 视频。');
        return chooseFile(file, false, feedback);
      }, message => status(message, feedback.status));
    }
    if (api.imageImport) {
      const feedback = api.imageImport;
      const report = message => status(message, feedback.status);
      const chooseImage = file => {
        if (wallpaperKind(file) !== 'image') throw new Error('请选择图片作为静态壁纸。');
        return chooseFile(file, false, feedback);
      };
      pick(feedback.input, chooseImage, report);
      feedback.drop.ondragover = event => {
        if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
        event.preventDefault();
        feedback.drop.classList.add('aw-over');
      };
      feedback.drop.ondragleave = () => feedback.drop.classList.remove('aw-over');
      feedback.drop.ondrop = event => {
        event.preventDefault();
        event.stopPropagation();
        feedback.drop.classList.remove('aw-over');
        const file = event.dataTransfer?.files[0];
        if (file) void handler(() => chooseImage(file), report)();
      };
    }
    ui.pickColor.onclick = () => ui.colorFile.click();
    pick(ui.colorFile, file => chooseFile(file, true));
    ui.applyColor.onclick = handler(() => {
      if (!pendingPalette) return;
      api.apply({ palette: pendingPalette });
      pendingPalette = null;
      showPalette(api.getState().palette);
      status('已应用配色。');
    });
    ui.drop.ondragover = event => { event.preventDefault(); ui.drop.classList.add('aw-over'); };
    ui.drop.ondragleave = () => ui.drop.classList.remove('aw-over');
    ui.drop.ondrop = event => {
      event.preventDefault(); event.stopPropagation(); ui.drop.classList.remove('aw-over');
      const file = event.dataTransfer?.files[0];
      if (file) handler(() => chooseFile(file))();
    };
    ui.native.onclick = handler(() => { api.setNativePreview(!api.isNativePreview()); updateControls(); });
    ui.mode.onchange = handler(() => { api.apply({ performanceMode: ui.mode.value }); updateControls(); });
    if (ui.fontSearch) {
      ui.fontSearch.oninput = () => renderFontSelectOptions(ui.fontSearch.value);
    }
    ui.fontFamily.onchange = handler(() => { api.apply({ fontFamily: ui.fontFamily.value }); updateTypography(); });
    ui.fontChips?.querySelectorAll('[data-font]').forEach(btn => {
      btn.onclick = handler(() => {
        api.apply({ fontFamily: btn.dataset.font });
        updateTypography();
        status('已切换字体：' + btn.textContent);
      });
    });
    if (ui.resetTypo) {
      ui.resetTypo.onclick = handler(() => {
        api.apply({ fontFamily: 'host', fontSize: 0, lineHeight: 0, letterSpacing: 0, paragraphSpacing: 0, chatWidth: 0 });
        updateTypography();
        status('已恢复默认字体与排版。');
      });
    }
    let typoRaf = 0;
    let pendingTypoPatch = null;
    function previewTypography() {
      typoRaf = 0;
      if (!pendingTypoPatch) return;
      const preview = { ...api.getState(), ...pendingTypoPatch };
      api.previewTypography?.(preview);
      syncTypoPreview(preview);
    }
    function finishTypography(commit) {
      if (typoRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(typoRaf);
      typoRaf = 0;
      if (!pendingTypoPatch) return;
      const patch = pendingTypoPatch;
      pendingTypoPatch = null;
      if (commit) {
        api.apply(patch);
        updateTypography();
      } else {
        api.previewTypography?.(api.getState());
      }
    }
    for (const key of TYPO_KEYS) {
      ui[key].oninput = () => {
        const val = decodeTypoInput(key, ui[key].value);
        ui[key + 'Val'].textContent = typoLabel(key, val);
        (pendingTypoPatch ??= {})[key] = val;
        if (!typoRaf) {
          if (typeof requestAnimationFrame === 'function') typoRaf = requestAnimationFrame(previewTypography);
          else previewTypography();
        }
      };
      ui[key].onchange = handler(() => {
        (pendingTypoPatch ??= {})[key] = decodeTypoInput(key, ui[key].value);
        finishTypography(true);
      });
      ui[key].onblur = handler(() => finishTypography(true));
    }
    ui.media.onchange = mediaButtons;
    ui.filter.onchange = () => renderMedia();
    ui.refresh.onclick = () => refreshMedia(true);
    ui.star.onclick = handler(() => {
      const id = ui.media.value;
      const stored = lib();
      const favorite = stored.favorites.includes(id);
      setLibrary({ favorites: favorite ? stored.favorites.filter(v => v !== id) : [...stored.favorites, id] });
      renderMedia(id);
      reportMedia(favorite ? '已取消收藏。' : '已收藏视频。');
    }, reportMedia);
    ui.useVideo.onclick = handler(async () => {
      const id = ui.media.value;
      const token = ++mediaVersion;
      mediaIntake?.abort();
      ui.progress.hidden = true;
      reportMedia('正在检查素材…');
      const result = checked(await api.request('/api/theme/import/list'));
      if (!root.isConnected || token !== mediaVersion) return;
      const item = result.items?.find(v => validVideo(v) && v.id === id);
      if (!item) { data.delete(id); renderMedia(id); throw new Error('素材已移走，请重新导入。'); }
      rememberVideo(item);
      ui.metadata.hidden = true;
      reportMedia('已选用 ' + item.title + '。');
    }, reportMedia);

    function selectedProfile() {
      return ui.profiles.value === '' ? STARTER : lib().profiles.find(p => p.name === ui.profiles.value);
    }
    function profileButtons() {
      const custom = ui.profiles.value !== '';
      ui.rename.disabled = ui.delete.disabled = !custom;
      ui.name.value = custom ? ui.profiles.value : '';
    }
    function renderProfiles(preferred) {
      const previous = preferred ?? ui.profiles.value;
      const profiles = lib().profiles;
      ui.profiles.replaceChildren(new Option(STARTER.name + ' · 工坊原创', ''), ...profiles.map(p => new Option(p.name, p.name)));
      if (profiles.some(p => p.name === previous)) ui.profiles.value = previous;
      profileButtons();
    }
    function addProfile(profile) {
      const profiles = lib().profiles;
      if (profiles.some(p => p.name === profile.name)) throw new Error('名称已使用，请换一个名称。');
      if (profiles.length >= 100) throw new Error('已保存 100 个预设，请先整理已有预设。');
      setLibrary({ profiles: [...profiles, profile] });
      renderProfiles(profile.name);
    }
    ui.save.onclick = handler(() => {
      const state = api.getState();
      const profile = { name: profileName(ui.name.value), settings: appearance(state) };
      if (state.wpEnabled && data.has(state.liveWp?.id)) profile.videoId = state.liveWp.id;
      addProfile(profile);
      status('已保存预设。');
    });
    ui.profiles.onchange = profileButtons;
    ui.rename.onclick = handler(() => {
      const profile = selectedProfile();
      if (!profile || profile === STARTER) return;
      const name = profileName(ui.name.value);
      const profiles = lib().profiles;
      if (name !== profile.name && profiles.some(p => p.name === name)) throw new Error('名称已使用，请换一个名称。');
      setLibrary({ profiles: profiles.map(p => p.name === profile.name ? { ...p, name } : p) });
      renderProfiles(name);
      status('已更新名称。');
    });
    ui.delete.onclick = handler(() => {
      if (!ui.profiles.value) return;
      setLibrary({ profiles: lib().profiles.filter(p => p.name !== ui.profiles.value) });
      renderProfiles();
      status('已删除预设。');
    });
    ui.useProfile.onclick = handler(async () => {
      const profile = selectedProfile();
      if (!profile) return;
      const patch = appearance(profile.settings);
      const token = ++mediaVersion;
      ++paletteVersion;
      mediaIntake?.abort();
      colorIntake?.abort();
      ui.progress.hidden = true;
      let message = '已应用预设「' + profile.name + '」。';
      if (profile.videoId) {
        const result = checked(await api.request('/api/theme/import/list'));
        if (!root.isConnected || token !== mediaVersion) return;
        const item = result.items?.find(v => validVideo(v) && v.id === profile.videoId);
        if (item) {
          data.set(item.id, item);
          rememberVideo(item, patch);
          ui.metadata.hidden = true;
        } else {
          api.apply(patch);
          message += '预设视频已移走，已保留当前壁纸。';
        }
      } else api.apply(patch);
      pendingPalette = null;
      updateControls();
      showPalette(api.getState().palette);
      status(message);
    });
    ui.export.onclick = handler(() => {
      const profile = selectedProfile();
      if (!profile) return;
      const url = URL.createObjectURL(new Blob([exportProfile(profile)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.download = profile.name.replace(/[\\/:*?"<>|]/g, '_') + '.json';
      link.href = url;
      root.append(link);
      link.click();
      link.remove();
      downloads.set(url, setTimeout(() => {
        downloads.delete(url);
        URL.revokeObjectURL(url);
      }, 1000));
      status('已导出预设 JSON。');
    });
    ui.import.onclick = () => ui.jsonFile.click();
    pick(ui.jsonFile, async file => {
      if (file.size > 65536) throw new Error('预设文件超过 64 KiB。');
      const profile = importProfile(await file.text());
      if (!root.isConnected) return;
      const used = new Set(lib().profiles.map(p => p.name));
      const base = profile.name;
      for (let i = 2; used.has(profile.name); i++) {
        const suffix = ' (' + i + ')';
        profile.name = base.slice(0, 40 - suffix.length) + suffix;
      }
      addProfile(profile);
      status('已导入「' + profile.name + '」。点击使用预设即可应用。');
    });
    updateControls();
    showPalette(api.getState().palette);
    renderProfiles();
    renderMedia();
    if (api.getMediaError) {
      ui.mediaError.textContent = api.getMediaError();
      ui.mediaError.hidden = !ui.mediaError.textContent;
    }
    refreshMedia(false);
    if (!typoHost) loadSystemFonts();
    function dispose(commitControls) {
      finishTypography(commitControls);
      mediaIntake?.abort();
      colorIntake?.abort();
      for (const [url, timer] of downloads) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      downloads.clear();
      ui.typoSection?.remove();
      if (modeHost) ui.modeLabel.remove();
      if (mediaHost) ui.mediaBrowser.remove();
      root.remove();
      if (mounted.get(host) === dispose) mounted.delete(host);
    }
    mounted.set(host, dispose);
    return {
      dispose, refreshMedia: () => refreshMedia(false), loadSystemFonts, syncControls: updateControls,
      setLocalVideos(items) {
        listVersion++;
        updateMediaItems(items);
      },
      useLocalVideo(item) {
        if (!validVideo(item)) return;
        data.set(item.id, item);
        rememberVideo(item);
      }
    };
  }

  if (typeof window !== 'undefined') window.__AGY_WORKSHOP__ = { mount, attachWallpaperDrop, makeLocalCover };
  else if (typeof module !== 'undefined') module.exports = { mount, exportProfile, importProfile, extractPalette, uploadVideo: uploadMedia };
})();
