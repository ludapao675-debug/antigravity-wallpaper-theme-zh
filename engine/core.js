(() => {
  const THEMES = /*__THEMES_PLACEHOLDER__*/{};
  const THEME_KEYS = Object.keys(THEMES);
  const DEFAULT_THEME_KEY = THEME_KEYS[0] || 'Default';
  const IS_CODEX = typeof location !== 'undefined' && location.protocol === 'app:';

  const previousPanel = document.getElementById('agy-custom-theme-modal-backdrop');
  const reopenPanel = previousPanel && previousPanel.style.display !== 'none';
  window.__ANTIGRAVITY_REMOVE_CUSTOM_THEME__?.();

  let stopped = false;
  let nativePreview = false;
  let state;
  let activeMedia = null;
  let mediaError = '';
  let panelVersion = 0;
  let disposePanel;
  let syncThemePanels;
  let styledShell;
  let metricsShell;
  let staticRotationKey = '';
  let staticRotationTimer;
  let rotationDue = false;
  let rotationGeneration = 0;
  let nativeWallpaperImage;
  const listeners = new AbortController();
  const timers = new Set();
  const frames = new Set();
  const bridgePending = new Map();
  const glassCache = new Map();
  let glassRequest;
  let glassImage;
  let glassShell;
  const storageJson = (key, fallback) => {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch { return fallback; }
  };

  function later(callback, delay) {
    if (stopped) return 0;
    const id = setTimeout(() => {
      timers.delete(id);
      if (!stopped) callback();
    }, delay);
    timers.add(id);
    return id;
  }

  function cancelLater(id) {
    clearTimeout(id);
    timers.delete(id);
  }

  function nextFrame(callback) {
    if (stopped) return 0;
    const id = requestAnimationFrame(time => {
      frames.delete(id);
      if (!stopped) callback(time);
    });
    frames.add(id);
    return id;
  }

  function oncePerFrame(callback) {
    let pending = false;
    let latest;
    return value => {
      latest = value;
      if (pending) return;
      pending = true;
      nextFrame(() => { pending = false; callback(latest); });
    };
  }

  function ensureCodexShell() {
    if (!IS_CODEX) return null;
    let shell = document.querySelector('.agy-shell');
    if (shell && shell.isConnected) return shell;
    const candidate = document.querySelector('#root div[class*="--app-shell-left-panel-width"]')
      || document.querySelector('#root > div.contents > div')
      || document.getElementById('root');
    if (candidate) candidate.classList.add('agy-shell');
    return candidate;
  }

  const STORAGE_THEME = 'agy_theme_v3';
  const STORAGE_BUBBLE = 'agy_bubble_v3';
  const STORAGE_INPUT = 'agy_input_v3';
  const STORAGE_DIMMING = 'agy_dimming_v3';
  const STORAGE_FONT_FAMILY = 'agy_font_family_v1';
  const STORAGE_FONT_SIZE = 'agy_font_size_v1';
  const STORAGE_LINE_HEIGHT = 'agy_line_height_v1';
  const STORAGE_LETTER_SPACING = 'agy_letter_spacing_v1';
  const STORAGE_PARAGRAPH_SPACING = 'agy_paragraph_spacing_v1';
  const STORAGE_CHAT_WIDTH = 'agy_chat_width_v1';
  const STORAGE_WP_ENABLED = 'agy_wp_enabled_v3';
  const STORAGE_CUSTOM_WP = 'agy_custom_wp_v3';
  const STATIC_LAYOUTS = {
    cover: ['铺满裁剪', 'cover', '填满窗口，边缘可能裁切'],
    contain: ['完整适应', 'contain', '等比缩放，保留完整画面'],
    fit: ['只缩不放', 'var(--agy-static-pixels, contain)', '大图缩小，小图以原始像素显示'],
    stretch: ['拉伸填满', '100% 100%', '填满窗口，画面比例可能改变'],
    center: ['原始像素居中', 'var(--agy-static-pixels, auto)', '保留原始像素大小，可调整对齐位置', '原图居中'],
    tile: ['原始像素平铺', 'var(--agy-static-pixels, auto)', '以原始像素大小重复铺放', '原图平铺']
  };
  const STATIC_POSITIONS = [
    ['0% 0%', '左上'], ['50% 0%', '上中'], ['100% 0%', '右上'],
    ['0% 50%', '左中'], ['50% 50%', '居中'], ['100% 50%', '右中'],
    ['0% 100%', '左下'], ['50% 100%', '下中'], ['100% 100%', '右下']
  ];
  const STATIC_CENTER = '50% 50%';
  const ROTATION_INTERVALS = [0, 1, 2, 5, 10, 15, 30, 60];
  const FOLDER_IMAGE_ID = /^folder-[a-f\d]{32}$/;
  const STILL_IMAGE_ID = /^still-[a-f\d]{32}$/;
  const STATIC_PAGE_SIZE = 12;
  const STORAGE_USER_AVATAR = 'agy_user_avatar_v3';
  const STORAGE_AGENT_AVATAR = 'agy_agent_avatar_v3';
  const STORAGE_GLASS_BLUR = 'agy_glass_blur_v3';
  const STORAGE_AVATAR_SIZE = 'agy_avatar_size_v3';
  const STORAGE_AVATAR_RADIUS = 'agy_avatar_radius_v3';
  const STORAGE_LIVE_WP = 'agy_live_wp_v3';
  const STORAGE_LIVE_PAUSE_BLUR = 'agy_live_pause_blur_v3';
  const STORAGE_LIVE_AUDIO = 'agy_live_audio_v3';

  const CHECK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

  const INPUT_STYLES = {
    'sync': {
      label: '同步主题装饰框',
      desc: '跟随当前主题边框与顶部 SVG 装饰挂件'
    },
    'double_gold': {
      label: '鎏金双线边框',
      desc: '暖金色金属双边框搭配边角花纹'
    },
    'glass': {
      label: '通透水晶玻璃',
      desc: '更高透明度，充分透出背景壁纸'
    },
    'minimal': {
      label: '极简纯净',
      desc: '简洁细边框，不显示顶部装饰贴纸'
    }
  };

  const FONT_STACKS = {
    host: '',
    yahei: '"Microsoft YaHei", "PingFang SC", sans-serif',
    dengxian: '"DengXian", "Microsoft YaHei", sans-serif',
    pingfang: '"PingFang SC", "Source Han Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
    songti: '"Source Han Serif SC", "Noto Serif CJK SC", "SimSun", serif',
    kaiti: '"KaiTi", "STKaiti", serif',
    fangsong: '"FangSong", "STFangsong", serif'
  };
  const SYS_FONT_RE = /^sys:([\p{L}\p{N} ._-]{1,80})$/u;
  function isValidFontFamily(value) {
    return typeof value === 'string' && (Object.hasOwn(FONT_STACKS, value) || SYS_FONT_RE.test(value));
  }
  function resolveFontStack(value) {
    if (typeof value !== 'string') return '';
    if (Object.hasOwn(FONT_STACKS, value)) return FONT_STACKS[value];
    const m = SYS_FONT_RE.exec(value);
    return m ? `"${m[1]}", "Microsoft YaHei", system-ui, sans-serif` : '';
  }
  const TYPO_RANGES = { fontSize: [12, 20], lineHeight: [1.2, 2.2], letterSpacing: [0, 2], paragraphSpacing: [0, 24], chatWidth: [640, 1600] };
  const TYPOGRAPHY_STYLE_ID = 'antigravity-custom-theme-typography';
  const TYPO_INTEGERS = new Set(['fontSize', 'paragraphSpacing', 'chatWidth']);
  function normalizeTypo(key, value) {
    const [min, max] = TYPO_RANGES[key];
    const number = Number(value);
    if (!Number.isFinite(number) || number === 0) return 0;
    if (TYPO_INTEGERS.has(key) && !Number.isInteger(number)) return 0;
    return number >= min && number <= max ? number : 0;
  }

  function normalizeStaticWallpaper(item) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.title !== 'string' || item.title.length > 260 ||
      !(FOLDER_IMAGE_ID.test(item.id) && item.relFile === 'image' ||
        STILL_IMAGE_ID.test(item.id) && /^media\.(?:jpg|jpeg|png|webp|bmp|avif)$/.test(item.relFile))) return null;
    return { id: item.id, title: item.title, relFile: item.relFile };
  }

  function normalizeStudio(st) {
    const palette = st.palette;
    const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    const workshop = st.workshop || {};
    return { ...st,
      performanceMode: ['static', 'quality'].includes(st.performanceMode) ? st.performanceMode : 'balanced',
      staticWallpaper: normalizeStaticWallpaper(st.staticWallpaper),
      staticLayout: Object.hasOwn(STATIC_LAYOUTS, st.staticLayout) ? st.staticLayout : 'cover',
      staticPosition: STATIC_POSITIONS.some(([position]) => position === st.staticPosition) ? st.staticPosition : STATIC_CENTER,
      staticScale: Math.round(Math.min(200, Math.max(100, Number(st.staticScale) || 100))),
      staticInterval: ROTATION_INTERVALS.includes(Number(st.staticInterval)) ? Number(st.staticInterval) : 0,
      staticOrder: st.staticOrder === 'sequence' ? 'sequence' : 'random',
      staticPlaylist: st.staticPlaylist === 'favorites' ? 'favorites' : 'folder',
      staticFavorites: Array.isArray(st.staticFavorites) ? [...new Set(st.staticFavorites.filter(id =>
        typeof id === 'string' && (FOLDER_IMAGE_ID.test(id) || STILL_IMAGE_ID.test(id) ||
          id.startsWith('theme:') && Object.hasOwn(THEMES, id.slice(6)))))].slice(0, 512) : [],
      fontFamily: isValidFontFamily(st.fontFamily) ? st.fontFamily : 'host',
      fontSize: normalizeTypo('fontSize', st.fontSize),
      lineHeight: normalizeTypo('lineHeight', st.lineHeight),
      letterSpacing: normalizeTypo('letterSpacing', st.letterSpacing),
      paragraphSpacing: normalizeTypo('paragraphSpacing', st.paragraphSpacing),
      chatWidth: normalizeTypo('chatWidth', st.chatWidth),
      palette: palette && validColor(palette.primary) && validColor(palette.secondary)
        ? {primary: palette.primary, secondary: palette.secondary} : null,
      workshop: {
        profiles: Array.isArray(workshop.profiles) ? workshop.profiles : [],
        favorites: Array.isArray(workshop.favorites) ? workshop.favorites : [],
        recent: Array.isArray(workshop.recent) ? workshop.recent : []
      }
    };
  }

  function getState() {
    if (state) return state;
    const init = window.__AGY_INITIAL_CONFIG__ || {};
    const rawTheme = localStorage.getItem(STORAGE_THEME) || init.themeName || DEFAULT_THEME_KEY;
    const themeName = THEMES[rawTheme] ? rawTheme : DEFAULT_THEME_KEY;
    const rawBubble = localStorage.getItem(STORAGE_BUBBLE) || init.bubbleName || themeName;
    const bubbleName = THEMES[rawBubble] ? rawBubble : themeName;
    const inputStyle = localStorage.getItem(STORAGE_INPUT) || init.inputStyle || 'sync';
    const dimming = parseInt(localStorage.getItem(STORAGE_DIMMING) || (init.dimming !== undefined ? init.dimming : '69'), 10);
    const wpEnabled = localStorage.getItem(STORAGE_WP_ENABLED) !== null
      ? localStorage.getItem(STORAGE_WP_ENABLED) !== 'false'
      : (init.wpEnabled !== undefined ? init.wpEnabled : true);
    const customWp = localStorage.getItem(STORAGE_CUSTOM_WP) ?? init.customWp ?? '';
    const userAvatar = localStorage.getItem(STORAGE_USER_AVATAR) ?? init.userAvatar ?? '';
    const agentAvatar = localStorage.getItem(STORAGE_AGENT_AVATAR) ?? init.agentAvatar ?? '';
    const rawBlur = localStorage.getItem(STORAGE_GLASS_BLUR) ?? init.glassBlur;
    const glassBlur = rawBlur !== undefined && rawBlur !== null && rawBlur !== '' ? parseInt(rawBlur, 10) : 3;
    const rawAvSize = localStorage.getItem(STORAGE_AVATAR_SIZE) ?? init.avatarSize;
    const avatarSize = rawAvSize !== undefined && rawAvSize !== null && rawAvSize !== '' ? parseInt(rawAvSize, 10) : 32;
    const rawAvRad = localStorage.getItem(STORAGE_AVATAR_RADIUS) ?? init.avatarRadius;
    const avatarRadius = rawAvRad !== undefined && rawAvRad !== null && rawAvRad !== '' ? parseInt(rawAvRad, 10) : 50;
    let liveWp = null;
    try {
      const rawLive = localStorage.getItem(STORAGE_LIVE_WP);
      if (rawLive !== null) {
        liveWp = rawLive ? JSON.parse(rawLive) : null;
      } else if (init.liveWp && typeof init.liveWp === 'object') {
        liveWp = init.liveWp;
      }
    } catch (e) {
      liveWp = null;
    }
    const livePauseBlur = localStorage.getItem(STORAGE_LIVE_PAUSE_BLUR) !== null
      ? localStorage.getItem(STORAGE_LIVE_PAUSE_BLUR) === 'true'
      : Boolean(init.livePauseBlur);
    const liveAudio = localStorage.getItem(STORAGE_LIVE_AUDIO) !== null
      ? localStorage.getItem(STORAGE_LIVE_AUDIO) === 'true'
      : Boolean(init.liveAudio);
    const typoNumber = (storageKey, initKey) => {
      const raw = localStorage.getItem(storageKey) ?? init[initKey];
      const value = raw !== undefined && raw !== null && raw !== '' ? Number(raw) : 0;
      return Number.isFinite(value) ? value : 0;
    };
    const fontFamily = localStorage.getItem(STORAGE_FONT_FAMILY) || init.fontFamily || 'host';
    const fontSize = typoNumber(STORAGE_FONT_SIZE, 'fontSize');
    const lineHeight = typoNumber(STORAGE_LINE_HEIGHT, 'lineHeight');
    const letterSpacing = typoNumber(STORAGE_LETTER_SPACING, 'letterSpacing');
    const paragraphSpacing = typoNumber(STORAGE_PARAGRAPH_SPACING, 'paragraphSpacing');
    const chatWidth = typoNumber(STORAGE_CHAT_WIDTH, 'chatWidth');
    state = normalizeStudio({ themeName, bubbleName, inputStyle, dimming, wpEnabled, customWp, userAvatar, agentAvatar, glassBlur, avatarSize, avatarRadius, liveWp, livePauseBlur, liveAudio,
      fontFamily, fontSize, lineHeight, letterSpacing, paragraphSpacing, chatWidth,
      performanceMode: localStorage.getItem('agy_performance_v1') ?? init.performanceMode,
      wallpaperTheme: localStorage.getItem('agy_wallpaper_theme_v1') ?? init.wallpaperTheme ?? themeName,
      staticWallpaper: storageJson('agy_static_wallpaper_v1', init.staticWallpaper),
      staticLayout: localStorage.getItem('agy_static_layout_v1') ?? init.staticLayout,
      staticPosition: localStorage.getItem('agy_static_position_v1') ?? init.staticPosition,
      staticScale: localStorage.getItem('agy_static_scale_v1') ?? init.staticScale,
      staticInterval: localStorage.getItem('agy_static_interval_v1') ?? init.staticInterval,
      staticOrder: localStorage.getItem('agy_static_order_v1') ?? init.staticOrder,
      staticPlaylist: localStorage.getItem('agy_static_playlist_v1') ?? init.staticPlaylist,
      staticFavorites: storageJson('agy_static_favorites_v1', init.staticFavorites),
      palette: storageJson('agy_palette_v1', init.palette),
      workshop: storageJson('agy_workshop_v1', init.workshop)
    });
    return state;
  }

  window.__AGY_BRIDGE_RESOLVE__ = (id, body) => {
    const pending = bridgePending.get(id);
    if (!pending) return;
    bridgePending.delete(id);
    cancelLater(pending.timer);
    try { pending.resolve(JSON.parse(body)); } catch (err) { pending.reject(err); }
  };

  function agyFetchJson(apiPath, data = null, timeout = 26000) {
    if (stopped || typeof window.agyBridgeCall !== 'function') {
      return Promise.reject(new Error('主题服务未连接'));
    }
    return new Promise((resolve, reject) => {
      const reqId = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      const timer = later(() => {
        bridgePending.delete(reqId);
        reject(new Error('主题服务响应超时'));
      }, timeout);
      bridgePending.set(reqId, {resolve, reject, timer});
      try {
        window.agyBridgeCall(JSON.stringify({ reqId, path: apiPath, data }));
      } catch (err) {
        bridgePending.delete(reqId);
        cancelLater(timer);
        reject(err);
      }
    });
  }

  function buildMediaUrl(id, relFile) {
    const base = window.__AGY_MEDIA_BASE__;
    if (!base || !id || !relFile) return '';
    const encoded = String(relFile).split('/').map(seg => encodeURIComponent(seg)).join('/');
    return `${base}/we/${encodeURIComponent(id)}/${encoded}`;
  }

  function staticWallpaperUrl(st) {
    const image = st.staticWallpaper;
    const theme = THEMES[st.wallpaperTheme] || THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
    return (image && buildMediaUrl(image.id, image.relFile)) || resolveWallpaper(st.customWp || theme?.wallpaper);
  }

  function staticThemeItems() {
    return THEME_KEYS.filter(name => resolveWallpaper(THEMES[name].wallpaper))
      .map(name => ({ id: 'theme:' + name, title: name, theme: name }));
  }

  function staticEntryId(st) {
    const theme = Object.hasOwn(THEMES, st.wallpaperTheme) ? st.wallpaperTheme :
      Object.hasOwn(THEMES, st.themeName) ? st.themeName : DEFAULT_THEME_KEY;
    return st.staticWallpaper?.id || (st.customWp ? '' : 'theme:' + theme);
  }

  function staticItemUrl(item) {
    return item.theme ? resolveWallpaper(THEMES[item.theme].wallpaper) : buildMediaUrl(item.id, item.relFile);
  }

  function staticItemPatch(item) {
    return item.theme
      ? { wallpaperTheme: item.theme, staticWallpaper: null, customWp: '' }
      : { staticWallpaper: item, customWp: '' };
  }

  function readStaticImages(result, pattern) {
    if (!result?.ok || !Array.isArray(result.items)) throw Error('无法读取壁纸列表。');
    return result.items.map(normalizeStaticWallpaper).filter(item => item && pattern.test(item.id));
  }

  function canReadStaticImage(image) {
    return new Promise(resolve => {
      const source = staticItemUrl(image);
      if (!source) { resolve(false); return; }
      const probe = new Image();
      const finish = ok => {
        clearTimeout(deadline);
        probe.onload = probe.onerror = null;
        if (!ok) probe.removeAttribute('src');
        resolve(ok);
      };
      const deadline = setTimeout(() => finish(false), 8000);
      probe.onload = () => finish(true);
      probe.onerror = () => finish(false);
      probe.src = source;
    });
  }

  async function nextReadableStaticImage(items, currentId, direction, current = () => true) {
    const index = items.findIndex(item => item.id === currentId);
    const candidates = index < 0 ? items.slice() : items.slice(index + 1).concat(items.slice(0, index));
    if (direction === -1) candidates.reverse();
    if (direction === 'random') {
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
    }
    for (const image of candidates) {
      if (stopped || !current()) return null;
      if (await canReadStaticImage(image)) return image;
    }
    return null;
  }

  async function readStaticPlaylist(st) {
    if (st.staticPlaylist === 'folder') {
      return readStaticImages(await agyFetchJson('/api/theme/static/folder'), FOLDER_IMAGE_ID);
    }
    const favorites = st.staticFavorites;
    const [folder, imports] = await Promise.all([
      favorites.some(id => FOLDER_IMAGE_ID.test(id))
        ? agyFetchJson('/api/theme/static/folder').then(result => readStaticImages(result, FOLDER_IMAGE_ID)).catch(() => []) : [],
      favorites.some(id => STILL_IMAGE_ID.test(id))
        ? agyFetchJson('/api/theme/static/import/list').then(result => readStaticImages(result, STILL_IMAGE_ID)).catch(() => []) : []
    ]);
    const available = new Map([...folder, ...imports, ...staticThemeItems()].map(item => [item.id, item]));
    return favorites.map(id => available.get(id)).filter(Boolean);
  }

  function scheduleStaticRotation(key, delay) {
    const generation = rotationGeneration;
    const current = () => !stopped && generation === rotationGeneration && key === staticRotationKey;
    staticRotationTimer = later(async () => {
      if (!current()) return;
      try {
        if (document.hidden) { rotationDue = true; return; }
        const st = getState();
        const items = await readStaticPlaylist(st);
        if (!current()) return;
        const next = await nextReadableStaticImage(items, staticEntryId(st), st.staticOrder === 'random' ? 'random' : 1, current);
        if (current() && next) {
          if (document.hidden) rotationDue = true;
          else applyTheme(staticItemPatch(next));
        }
      } catch {}
      finally {
        if (current() && !rotationDue) scheduleStaticRotation(key, getState().staticInterval * 60000);
      }
    }, delay);
  }

  function syncStaticRotation(st) {
    const id = staticEntryId(st);
    const eligible = st.staticPlaylist === 'folder' ? FOLDER_IMAGE_ID.test(id)
      : st.staticFavorites.length > 1 && st.staticFavorites.includes(id);
    const key = !nativePreview && st.wpEnabled && !st.liveWp && st.staticInterval && eligible
      ? JSON.stringify([id, st.staticInterval, st.staticOrder, st.staticPlaylist,
          st.staticPlaylist === 'favorites' ? st.staticFavorites : null]) : '';
    if (key === staticRotationKey) return;
    rotationGeneration++;
    rotationDue = false;
    staticRotationKey = key;
    cancelLater(staticRotationTimer);
    if (key) scheduleStaticRotation(key, st.staticInterval * 60000);
  }

  function wallpaperPixelSize(st, width, height, frameWidth, frameHeight, density = 1) {
    if (!(width && height && frameWidth && frameHeight)) return '';
    const fit = Math.min(frameWidth / width, frameHeight / height);
    const ratio = st.staticLayout === 'cover'
      ? Math.max(frameWidth / width, frameHeight / height) * st.staticScale / 100
      : st.staticLayout === 'fit' ? Math.min(1 / density, fit) : 1 / density;
    return `${width * ratio}px ${height * ratio}px`;
  }

  function staticNeedsPixels(st) {
    return ['fit', 'center', 'tile'].includes(st.staticLayout) || (st.staticLayout === 'cover' && st.staticScale > 100);
  }

  function syncNativeWallpaperSize(shell, source) {
    if (!source) {
      nativeWallpaperImage = null;
      shell?.style.removeProperty('--agy-static-pixels');
      return;
    }
    if (!shell) return;
    const update = image => {
      if (nativeWallpaperImage !== image || !shell.isConnected || !image.naturalWidth) return;
      const size = wallpaperPixelSize(getState(), image.naturalWidth, image.naturalHeight,
        shell.clientWidth, shell.clientHeight, window.devicePixelRatio || 1);
      if (size) shell.style.setProperty('--agy-static-pixels', size);
    };
    if (nativeWallpaperImage?.getAttribute('src') === source) {
      update(nativeWallpaperImage);
      return;
    }
    shell.style.removeProperty('--agy-static-pixels');
    const image = nativeWallpaperImage = new Image();
    image.onload = () => update(image);
    image.src = source;
  }

  function localVideoPoster(item) {
    const poster = item?.posterData;
    return typeof poster === 'string' && poster.length <= 100000 && /^data:image\/(webp|png);base64,[\w+/=]+$/.test(poster) ? poster : '';
  }

  function stopVideoElement(vid) {
    if (!vid) return;
    try {
      if (vid.srcObject && typeof vid.srcObject.getTracks === 'function') {
        vid.srcObject.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      }
      vid.srcObject = null;
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    } catch (e) {}
  }

  function stopStandaloneSceneEngine() {
    if (window.__AGY_SCENE_ENGINE__) {
      try {
        window.__AGY_SCENE_ENGINE__.destroy();
      } catch (e) {}
      window.__AGY_SCENE_ENGINE__ = null;
    }
  }

  function mountStandaloneSceneEngine(layer, live, mediaUrl) {
    stopStandaloneSceneEngine();

    const glCanvas = document.createElement('canvas');
    glCanvas.id = 'agy-live-wp-webgl';
    glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;background:#070910 url("' + mediaUrl + '") center/cover no-repeat;';
    layer.appendChild(glCanvas);

    const ptCanvas = document.createElement('canvas');
    ptCanvas.id = 'agy-live-wp-particles';
    ptCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
    layer.appendChild(ptCanvas);

    let destroyed = false;
    let rafId = 0;
    let gl = null;
    let prog = null;
    let tex = null;
    let imgAspect = 16 / 9;
    let texReady = false;

    const cfg = {
      windStrength: 0.65,
      waterStrength: 0.25,
      shimmerStrength: 0.45,
      particles: ['dust', 'star']
    };

    let targetMX = 0, targetMY = 0, curMX = 0, curMY = 0;
    const onMouseMove = (e) => {
      const w = window.innerWidth || 1920;
      const h = window.innerHeight || 1080;
      targetMX = ((e.clientX / w) - 0.5) * 2.0;
      targetMY = ((e.clientY / h) - 0.5) * 2.0;
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true, signal: listeners.signal });

    function resizeCanvases() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cw = Math.max(640, Math.round((layer.clientWidth || window.innerWidth || 1920) * dpr));
      const ch = Math.max(360, Math.round((layer.clientHeight || window.innerHeight || 1080) * dpr));
      if (glCanvas.width !== cw || glCanvas.height !== ch) {
        glCanvas.width = cw;
        glCanvas.height = ch;
        if (gl) gl.viewport(0, 0, cw, ch);
      }
      const pw = Math.max(640, layer.clientWidth || window.innerWidth || 1920);
      const ph = Math.max(360, layer.clientHeight || window.innerHeight || 1080);
      if (ptCanvas.width !== pw || ptCanvas.height !== ph) {
        ptCanvas.width = pw;
        ptCanvas.height = ph;
      }
    }
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases, { passive: true, signal: listeners.signal });

    try {
      gl = glCanvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
        || glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
      if (gl) {
        const vsSrc = `
          attribute vec2 a_pos;
          varying vec2 v_uv;
          void main() {
            v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
            gl_Position = vec4(a_pos, 0.0, 1.0);
          }
        `;
        const fsSrc = `
          precision highp float;
          varying vec2 v_uv;
          uniform sampler2D u_tex;
          uniform float u_time;
          uniform vec2 u_mouse;
          uniform float u_canvasAspect;
          uniform float u_imgAspect;
          uniform float u_wind;
          uniform float u_water;
          uniform float u_shimmer;

          void main() {
            // Object-fit: cover aspect ratio mapping
            vec2 uv = v_uv;
            if (u_canvasAspect > u_imgAspect) {
              float scale = u_imgAspect / u_canvasAspect;
              uv.y = (uv.y - 0.5) * scale + 0.5;
            } else {
              float scale = u_canvasAspect / u_imgAspect;
              uv.x = (uv.x - 0.5) * scale + 0.5;
            }

            // Smooth overscan (4.2%) for camera breathing & mouse depth parallax
            uv = (uv - 0.5) * 0.958 + 0.5;
            float radial = length(v_uv - 0.5);
            vec2 breathe = vec2(sin(u_time * 0.55) * 0.0045, cos(u_time * 0.42) * 0.0038);
            vec2 parallax = u_mouse * (0.0085 + radial * 0.006) + breathe;
            uv += parallax;

            // Organic multi-harmonic foliage / hair / cloth wind sway
            float w1 = sin(uv.y * 7.5 + u_time * 1.65 + uv.x * 3.2);
            float w2 = cos(uv.x * 9.0 - u_time * 1.25 + uv.y * 5.0);
            float w3 = sin((uv.x + uv.y) * 14.0 + u_time * 2.3);
            float edgeMask = smoothstep(0.02, 0.25, uv.x) * smoothstep(0.98, 0.75, uv.x);
            vec2 windDisp = vec2(w1 * 0.0028 + w3 * 0.0011, w2 * 0.0018) * u_wind * (0.55 + 0.45 * edgeMask);

            // Lower-field water / reflection ripple displacement
            float waterZone = smoothstep(0.45, 0.92, v_uv.y);
            float ripX = sin(uv.y * 38.0 - u_time * 3.1 + uv.x * 12.0) * 0.0032;
            float ripY = cos(uv.x * 28.0 + u_time * 2.6 + uv.y * 22.0) * 0.0018;
            vec2 waterDisp = vec2(ripX, ripY) * u_water * waterZone;

            vec2 finalUv = clamp(uv + windDisp + waterDisp, 0.001, 0.999);
            vec4 col = texture2D(u_tex, finalUv);

            // Dynamic specular highlight shimmer & living light pulse
            float luma = dot(col.rgb, vec3(0.299, 0.587, 0.114));
            float hi = smoothstep(0.62, 0.94, luma);
            float pulse = 0.5 + 0.5 * sin(u_time * 2.1 + uv.x * 8.0 - uv.y * 6.0);
            col.rgb += col.rgb * hi * pulse * 0.16 * u_shimmer;

            gl_FragColor = vec4(col.rgb, 1.0);
          }
        `;
        const compile = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
        };
        const vs = compile(gl.VERTEX_SHADER, vsSrc);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        if (vs && fs) {
          prog = gl.createProgram();
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          gl.useProgram(prog);

          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
          const loc = gl.getAttribLocation(prog, 'a_pos');
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        }
      }
    } catch (e) {}

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (destroyed || !gl || !prog) return;
      imgAspect = (img.naturalWidth || 1920) / Math.max(1, img.naturalHeight || 1080);
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      texReady = true;
    };
    img.src = mediaUrl;

    const pCtx = ptCanvas.getContext('2d');
    let particles = [];
    function rebuildParticles() {
      const types = cfg.particles.length ? cfg.particles : ['dust', 'star'];
      const w = ptCanvas.width || 1920;
      const h = ptCanvas.height || 1080;
      particles = [];
      types.forEach(kind => {
        if (kind === 'lightshaft') return;
        const count = kind === 'rain' ? 95 : kind === 'snow' ? 65 : kind === 'star' ? 55 : 42;
        for (let i = 0; i < count; i++) {
          particles.push({
            kind,
            x: Math.random() * w,
            y: Math.random() * h,
            r: kind === 'petal' ? (3 + Math.random() * 4.5) : kind === 'rain' ? (12 + Math.random() * 14) : (1.2 + Math.random() * 2.6),
            vx: kind === 'rain' ? -1.8 : kind === 'petal' ? (0.45 + Math.random() * 0.9) : ((Math.random() - 0.5) * 0.55),
            vy: kind === 'ember' ? (-0.55 - Math.random() * 1.1) : kind === 'rain' ? (11 + Math.random() * 7) : kind === 'snow' || kind === 'petal' ? (0.45 + Math.random() * 0.95) : ((Math.random() - 0.5) * 0.35),
            phase: Math.random() * Math.PI * 2,
            alpha: 0.25 + Math.random() * 0.65
          });
        }
      });
    }
    rebuildParticles();

    agyFetchJson(`/api/we/scene-manifest?id=${encodeURIComponent(live.id)}`)
      .then(data => {
        if (destroyed || !data || !data.ok) return;
        cfg.windStrength = Number(data.windStrength) || 0.65;
        cfg.waterStrength = Number(data.waterStrength) || 0.25;
        cfg.shimmerStrength = Number(data.shimmerStrength) || 0.45;
        if (Array.isArray(data.particles) && data.particles.length) {
          cfg.particles = data.particles;
          rebuildParticles();
        }
      })
      .catch(() => {});

    const t0 = performance.now();
    function renderFrame(now) {
      if (destroyed) return;
      if (playbackPaused()) {
        rafId = 0;
        return;
      }
      const t = (now - t0) * 0.001;
      curMX += (targetMX - curMX) * 0.05;
      curMY += (targetMY - curMY) * 0.05;

      if (gl && prog && texReady) {
        gl.useProgram(prog);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_time'), t);
        gl.uniform2f(gl.getUniformLocation(prog, 'u_mouse'), curMX, curMY);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_canvasAspect'), glCanvas.width / Math.max(1, glCanvas.height));
        gl.uniform1f(gl.getUniformLocation(prog, 'u_imgAspect'), imgAspect);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_wind'), cfg.windStrength);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_water'), cfg.waterStrength);
        gl.uniform1f(gl.getUniformLocation(prog, 'u_shimmer'), cfg.shimmerStrength);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      if (pCtx) {
        const w = ptCanvas.width;
        const h = ptCanvas.height;
        pCtx.clearRect(0, 0, w, h);

        if (cfg.particles.includes('lightshaft')) {
          pCtx.save();
          pCtx.globalCompositeOperation = 'screen';
          for (let i = 0; i < 3; i++) {
            const sway = Math.sin(t * 0.35 + i * 1.7) * 90;
            const x0 = w * (0.18 + i * 0.28) + sway;
            const grad = pCtx.createLinearGradient(x0, 0, x0 + 220, h * 0.85);
            const a = (0.045 + 0.025 * Math.sin(t * 0.7 + i)) * cfg.shimmerStrength;
            grad.addColorStop(0, `rgba(255, 240, 200, ${a.toFixed(4)})`);
            grad.addColorStop(1, 'rgba(255, 240, 200, 0)');
            pCtx.fillStyle = grad;
            pCtx.beginPath();
            pCtx.moveTo(x0 - 70, 0);
            pCtx.lineTo(x0 + 90, 0);
            pCtx.lineTo(x0 + 380, h);
            pCtx.lineTo(x0 + 60, h);
            pCtx.closePath();
            pCtx.fill();
          }
          pCtx.restore();
        }

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += p.vx + Math.sin(t * 1.2 + p.phase) * (p.kind === 'petal' || p.kind === 'snow' ? 0.45 : 0.15);
          p.y += p.vy;
          if (p.x < -20) p.x = w + 15;
          if (p.x > w + 20) p.x = -15;
          if (p.y < -20) p.y = h + 15;
          if (p.y > h + 20) p.y = -15;

          const twinkle = 0.55 + 0.45 * Math.sin(t * (p.kind === 'star' ? 2.6 : 1.5) + p.phase);
          const a = p.alpha * twinkle;

          if (p.kind === 'rain') {
            pCtx.strokeStyle = `rgba(186, 230, 253, ${(a * 0.42).toFixed(3)})`;
            pCtx.lineWidth = 1.1;
            pCtx.beginPath();
            pCtx.moveTo(p.x, p.y);
            pCtx.lineTo(p.x + p.vx * 1.4, p.y + p.r);
            pCtx.stroke();
          } else if (p.kind === 'petal') {
            pCtx.save();
            pCtx.translate(p.x, p.y);
            pCtx.rotate(t * 1.1 + p.phase);
            pCtx.fillStyle = `rgba(255, 210, 225, ${(a * 0.75).toFixed(3)})`;
            pCtx.beginPath();
            pCtx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
            pCtx.fill();
            pCtx.restore();
          } else if (p.kind === 'ember') {
            pCtx.fillStyle = `rgba(251, 146, 60, ${(a * 0.88).toFixed(3)})`;
            pCtx.beginPath();
            pCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            pCtx.fill();
          } else if (p.kind === 'snow') {
            pCtx.fillStyle = `rgba(248, 250, 252, ${(a * 0.8).toFixed(3)})`;
            pCtx.beginPath();
            pCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            pCtx.fill();
          } else {
            pCtx.fillStyle = p.kind === 'star'
              ? `rgba(224, 242, 254, ${(a * 0.85).toFixed(3)})`
              : `rgba(254, 243, 199, ${(a * 0.55).toFixed(3)})`;
            pCtx.beginPath();
            pCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            pCtx.fill();
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    }

    rafId = requestAnimationFrame(renderFrame);

    window.__AGY_SCENE_ENGINE__ = {
      resume() {
        if (!destroyed && !rafId) {
          rafId = requestAnimationFrame(renderFrame);
        }
      },
      pause() {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('resize', resizeCanvases);
        try {
          if (gl && tex) gl.deleteTexture(tex);
          if (gl && prog) gl.deleteProgram(prog);
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
          img.onload = null;
          glCanvas.remove();
          ptCanvas.remove();
        } catch (e) {}
      }
    };
  }

  function releaseMedia() {
    const layer = activeMedia || document.getElementById('agy-live-wp-layer');
    activeMedia = null;
    stopStandaloneSceneEngine();
    if (!layer) return;
    cancelLater(layer.loadTimer);
    layer.querySelectorAll('video').forEach(video => {
      video.onloadeddata = video.onplaying = video.onerror = null;
      stopVideoElement(video);
    });
    layer.querySelectorAll('iframe').forEach(frame => {
      frame.onload = frame.onerror = null;
      frame.removeAttribute('src');
      frame.remove();
    });
    layer.remove();
  }

  function playbackPaused() {
    return stopped || nativePreview || document.hidden || (getState().livePauseBlur && !document.hasFocus());
  }

  function setMediaError(message) {
    mediaError = message;
    for (const status of document.querySelectorAll('#agy-we-media-error, .agy-workshop [data-key="mediaError"]')) {
      status.textContent = message;
      status.hidden = !message;
    }
  }

  function syncLiveWallpaper(st, mainTheme, overlayRgb) {
    const shell = ensureCodexShell() || document.querySelector('.agy-shell');
    const live = st.wpEnabled && st.performanceMode !== 'static' && st.liveWp;
    const mediaUrl = live && buildMediaUrl(live.id, live.relFile);
    if (!shell || !mediaUrl) {
      releaseMedia();
      if (mediaError) setMediaError('');
      return false;
    }
    const wpCfg = live.settings || {};
    const isScene = live.type === 'image' || live.category === 'scene';
    const isWeb = live.type === 'web';
    const mediaKey = JSON.stringify([live.id, live.relFile, live.type, live.category, isScene && st.performanceMode]);
    let layer = activeMedia;
    if (!layer || layer.parentNode !== shell || layer.dataset.mediaKey !== mediaKey) {
      const oldVideo = layer?.querySelector('#agy-live-wp-video');
      const fallbackVideo = oldVideo?.style.opacity === '1' ? oldVideo : layer?.fallbackVideo;
      const keepFrame = !isScene && !isWeb && layer?.parentNode === shell && fallbackVideo;
      setMediaError('');
      const nextLayer = document.createElement('section');
      nextLayer.setAttribute('aria-hidden', 'true');
      shell.insertBefore(nextLayer, shell.firstChild);
      if (keepFrame) {
        fallbackVideo.onloadeddata = fallbackVideo.onplaying = fallbackVideo.onerror = null;
        fallbackVideo.pause();
        fallbackVideo.muted = true;
        fallbackVideo.removeAttribute('id');
        if (nextLayer.moveBefore) nextLayer.moveBefore(fallbackVideo, null);
        else nextLayer.appendChild(fallbackVideo);
        nextLayer.fallbackVideo = fallbackVideo;
      }
      releaseMedia();
      layer = nextLayer;
      layer.id = 'agy-live-wp-layer';
      layer.dataset.mediaKey = mediaKey;
      activeMedia = layer;
      const isCurrent = () => !stopped && !nativePreview && activeMedia === layer && layer.isConnected;
      function releaseFallbackFrame() {
        if (!layer.fallbackVideo) return;
        stopVideoElement(layer.fallbackVideo);
        layer.fallbackVideo.remove();
        layer.fallbackVideo = null;
      }
      const ready = el => {
        if (!isCurrent() || !el.isConnected) return;
        cancelLater(layer.loadTimer);
        el.style.opacity = '1';
        releaseFallbackFrame();
      };
      const fail = el => {
        if (!isCurrent() || !el.isConnected) return;
        cancelLater(layer.loadTimer);
        el.onloadeddata = el.onplaying = el.onerror = null;
        if (el.tagName === 'VIDEO') stopVideoElement(el);
        el.remove();
        releaseFallbackFrame();
        setMediaError('壁纸无法播放，已显示静态背景。请检查文件或选择其他壁纸。');
      };
      const baseStyle = 'position:absolute;inset:0;width:100%;height:100%;border:0;object-fit:cover;pointer-events:none;display:block;opacity:0;';
      const scrim = document.createElement('div');
      scrim.id = 'agy-live-wp-scrim';
      scrim.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;';
      layer.appendChild(scrim);
      if (isScene) {
        layer.style.background = 'url("' + mediaUrl + '") center / cover no-repeat';
        if (st.performanceMode === 'quality') {
          mountStandaloneSceneEngine(layer, live, mediaUrl);
          if (playbackPaused()) window.__AGY_SCENE_ENGINE__?.pause();
        }
      } else if (isWeb) {
        if (!playbackPaused()) {
          const frame = document.createElement('iframe');
          frame.id = 'agy-live-wp-web';
          frame.style.cssText = baseStyle;
          frame.setAttribute('sandbox', 'allow-scripts');
          frame.referrerPolicy = 'no-referrer';
          frame.onload = () => ready(frame);
          frame.onerror = () => fail(frame);
          layer.loadTimer = later(() => fail(frame), 15000);
          frame.src = mediaUrl;
          layer.insertBefore(frame, scrim);
        }
      } else {
        const video = document.createElement('video');
        video.id = 'agy-live-wp-video';
        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.style.cssText = baseStyle;
        video.onloadeddata = video.onplaying = () => ready(video);
        video.onerror = () => fail(video);
        layer.insertBefore(video, scrim);
        layer.syncVideoLoadTimeout = () => {
          cancelLater(layer.loadTimer);
          if (!playbackPaused() && video.isConnected && video.style.opacity === '0') {
            layer.loadTimer = later(() => fail(video), 20000);
          }
        };
        layer.syncVideoLoadTimeout();
        video.src = mediaUrl;
      }
    }

    const fitMode = wpCfg.fit || 'cover';
    const posX = wpCfg.posX !== undefined ? Number(wpCfg.posX) : 50;
    const posY = wpCfg.posY !== undefined ? Number(wpCfg.posY) : 50;
    const flipH = Boolean(wpCfg.flip);
    const speedPct = wpCfg.speed !== undefined ? Number(wpCfg.speed) : 100;
    const volPct = wpCfg.volume !== undefined ? Number(wpCfg.volume) : 0;
    const mouseParallax = st.performanceMode === 'quality' && wpCfg.mouseParallax === true;
    const imgFilter = wpCfg.imageFilter || 'none';
    const showCol = Boolean(wpCfg.showColor);
    const brs = showCol && wpCfg.brightness !== undefined ? Number(wpCfg.brightness) : 100;
    const con = showCol && wpCfg.contrast !== undefined ? Number(wpCfg.contrast) : 100;
    const sat = showCol && wpCfg.saturate !== undefined ? Number(wpCfg.saturate) : 100;
    const hue = showCol && wpCfg.hue !== undefined ? Number(wpCfg.hue) : 0;

    const filterParts = [];
    if (brs !== 100) filterParts.push(`brightness(${brs}%)`);
    if (con !== 100) filterParts.push(`contrast(${con}%)`);
    if (sat !== 100) filterParts.push(`saturate(${sat}%)`);
    if (hue !== 0) filterParts.push(`hue-rotate(${hue}deg)`);
    if (imgFilter === 'sepia') filterParts.push('sepia(82%)');
    else if (imgFilter === 'grayscale') filterParts.push('grayscale(100%)');
    else if (imgFilter === 'invert') filterParts.push('invert(100%)');
    else if (imgFilter === 'crt') filterParts.push('contrast(118%) saturate(130%) brightness(94%)');
    const filterCss = filterParts.length ? filterParts.join(' ') : 'none';

    window.__AGY_WE_PARALLAX_ON__ = mouseParallax;
    window.__AGY_WE_FLIP_H__ = flipH;
    if (!window.__AGY_WE_PARALLAX_BOUND__) {
      window.__AGY_WE_PARALLAX_BOUND__ = true;
      const updateParallax = oncePerFrame(ev => {
        const el = document.querySelector('#agy-live-wp-layer > #agy-live-wp-video, #agy-live-wp-layer > #agy-live-wp-webgl, #agy-live-wp-layer > #agy-live-wp-web');
        if (!el) return;
        const sx = window.__AGY_WE_FLIP_H__ ? -1 : 1;
        if (!window.__AGY_WE_PARALLAX_ON__) {
          el.style.transform = sx === -1 ? 'scaleX(-1)' : 'none';
          return;
        }
        const nx = (ev.clientX / Math.max(1, window.innerWidth)) - 0.5;
        const ny = (ev.clientY / Math.max(1, window.innerHeight)) - 0.5;
        const tx = (-nx * 14).toFixed(1);
        const ty = (-ny * 10).toFixed(1);
        el.style.transform = `scale(${1.022 * sx}, 1.022) translate(${tx}px, ${ty}px)`;
      });
      window.addEventListener('mousemove', ev => {
        if (window.__AGY_WE_PARALLAX_ON__ && activeMedia && !playbackPaused()) updateParallax(ev);
      }, { passive: true, signal: listeners.signal });
    }

    const mediaEl = layer.querySelector('#agy-live-wp-video, #agy-live-wp-webgl, #agy-live-wp-web');
    if (mediaEl) {
      mediaEl.style.objectFit = fitMode;
      mediaEl.style.objectPosition = `${posX}% ${posY}%`;
      if (mouseParallax) {
        mediaEl.style.transform = `scale(${1.022 * (flipH ? -1 : 1)}, 1.022)`;
      } else {
        mediaEl.style.transform = flipH ? 'scaleX(-1)' : 'none';
      }
      mediaEl.style.filter = filterCss;
      mediaEl.style.imageRendering = imgFilter === 'pixelate' ? 'pixelated' : 'auto';
    }

    const scrim = layer.querySelector('#agy-live-wp-scrim');
    if (scrim) {
      const secondaryGlowStop = mainTheme.secondaryGlow
        ? `, radial-gradient(circle at 22% 72%, ${mainTheme.secondaryGlow} 0%, transparent 55%)`
        : '';
      scrim.style.background = mainTheme.clearBackdrop
        ? `rgba(${overlayRgb}, var(--agy-overlay-alpha))`
        : `radial-gradient(circle at 75% 40%, ${mainTheme.glow} 0%, transparent 65%)${secondaryGlowStop}, linear-gradient(180deg, rgba(${overlayRgb}, var(--agy-overlay-top)) 0%, rgba(${overlayRgb}, var(--agy-overlay-alpha)) 100%)`;
    }

    const vid = layer.querySelector('#agy-live-wp-video');
    if (vid) {
      const normVol = Math.max(0, Math.min(1, (Number.isFinite(volPct) ? volPct : 68) / 100));
      try { vid.volume = normVol; } catch (e) {}
      vid.muted = !st.liveAudio || normVol === 0;
      if (!vid.srcObject && Number.isFinite(speedPct) && speedPct >= 10 && speedPct <= 300) {
        try { vid.playbackRate = speedPct / 100; } catch (e) {}
      }
      const shouldPause = playbackPaused();
      if (shouldPause && !vid.paused) {
        try { vid.pause(); } catch (e) {}
      } else if (!shouldPause && vid.paused && vid.getAttribute('src')) {
        const p = vid.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }
    return true;
  }

  // Downscale user/agent avatar uploads to 192x192 WebP once so theme_config.json stays tiny
  function compressAvatarFile(file, callback) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const size = 192;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          const natW = img.naturalWidth || size;
          const natH = img.naturalHeight || size;
          const side = Math.min(natW, natH);
          const sx = Math.max(0, Math.floor((natW - side) / 2));
          const sy = Math.max(0, Math.floor((natH - side) / 2));
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          const out = canvas.toDataURL('image/webp', 0.88);
          callback(out && out.startsWith('data:image/webp') ? out : canvas.toDataURL('image/png'));
        } catch (e) {
          callback(String(reader.result || ''));
        }
      };
      img.onerror = () => callback(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  function scheduleSaveConfig(st) {
    if (!window.agySaveThemeConfig || window.__AGY_SUPPRESS_SAVE__) return;
    let json = '';
    try { json = JSON.stringify(st); } catch (e) { return; }
    cancelLater(window.__AGY_SAVE_CFG_TIMER__);
    window.__AGY_SAVE_CFG_TIMER__ = 0;
    if (json === window.__AGY_LAST_SAVED_CFG__) return;
    window.__AGY_SAVE_CFG_TIMER__ = later(() => {
      window.__AGY_SAVE_CFG_TIMER__ = 0;
      if (window.__AGY_SUPPRESS_SAVE__) return;
      try {
        window.__AGY_LAST_SAVED_CFG__ = json;
        window.agySaveThemeConfig(json);
      } catch (e) {}
    }, 120);
  }

  // Pre-bake L-shaped header/sidebar glass blur once per theme/dimming change to avoid per-frame GPU backdrop readback
  function syncPrebakedGlass(wpUrl, overlayRgb, overlayAlpha, tintBg, blurStr) {
    const shell = document.querySelector('.agy-shell');
    const key = wpUrl ? JSON.stringify([wpUrl, overlayRgb, overlayAlpha, tintBg, blurStr]) : '';
    if (key === glassRequest && glassShell === shell) return;
    if (glassImage) {
      glassImage.onload = glassImage.onerror = null;
      glassImage.removeAttribute('src');
      glassImage = null;
    }
    glassRequest = key;
    glassShell = shell;
    if (!wpUrl || !shell) {
      if (shell) shell.style.removeProperty('--agy-l-glass-bg');
      return;
    }
    const cached = glassCache.get(key);
    if (cached) {
      if (shell) shell.style.setProperty('--agy-l-glass-bg', 'url("' + cached + '")');
      return;
    }
    shell.style.removeProperty('--agy-l-glass-bg');
    const img = glassImage = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => { if (glassImage === img) { glassImage = null; glassRequest = ''; } };
    img.onload = () => {
      if (stopped || nativePreview || glassImage !== img || glassRequest !== key || !shell.isConnected) return;
      glassImage = null;
      try {
        const w = 640;
        const h = Math.min(960, Math.max(180, Math.round((img.naturalHeight || 1440) * (w / (img.naturalWidth || 2560)))));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const pxMatch = String(blurStr !== undefined ? blurStr : '3px').match(/(\d+(?:\.\d+)?)/);
        const scaledBlur = Math.max(0, Math.min(16, Math.round((pxMatch ? parseFloat(pxMatch[1]) : 3) * 0.75)));
        ctx.filter = scaledBlur > 0 ? `blur(${scaledBlur}px)` : 'none';
        ctx.drawImage(img, -12, -12, w + 24, h + 24);
        ctx.filter = 'none';
        ctx.fillStyle = `rgba(${overlayRgb}, ${overlayAlpha})`;
        ctx.fillRect(0, 0, w, h);
        if (tintBg) {
          ctx.fillStyle = tintBg;
          ctx.fillRect(0, 0, w, h);
        }
        const baked = canvas.toDataURL('image/webp', 0.85);
        if (glassCache.size >= 6) glassCache.delete(glassCache.keys().next().value);
        glassCache.set(key, baked);
        const curShell = document.querySelector('.agy-shell');
        if (curShell) curShell.style.setProperty('--agy-l-glass-bg', 'url("' + baked + '")');
      } catch (e) {}
    };
    img.src = wpUrl;
  }

  function resolveWallpaper(value) {
    if (typeof value !== 'string') return '';
    if (!value.startsWith('agy-asset:')) return value;
    const base = window.__AGY_MEDIA_BASE__;
    const name = value.slice('agy-asset:'.length);
    return base && name && !/[\\/]/.test(name) ? base + '/assets/' + encodeURIComponent(name) : '';
  }

  function overlayOpacity(theme, dimming) {
    return theme.clearBackdrop
      ? Math.min(0.92, Math.max(0, ((dimming - 10) / 82) * 0.85))
      : Math.min(0.92, Math.max(0.12, (dimming / 100) * 0.78));
  }

  function withPalette(theme, palette) {
    if (!palette) return theme;
    const {primary, secondary} = palette;
    const mix = (color, ratio) => `color-mix(in srgb, ${color} ${ratio}%, #10151c)`;
    return { ...theme, primary, secondary, isLight: false,
      glow: primary + '38', secondaryGlow: secondary + '28',
      bg: mix(primary, 18), aiCardBg: mix(secondary, 15), aiCardBorder: secondary + '70',
      textColor: '#f8fafc', uiTextColor: '#f8fafc', uiMutedColor: '#dce3ed',
      borderColor: secondary + '80', frameBg: `linear-gradient(135deg, ${primary}, ${secondary})`,
      headerBg: mix(primary, 16), headerBorder: primary + '70',
      sidebarBg: mix(secondary, 14), sidebarHoverBg: mix(secondary, 24),
      inputCardBg: mix(primary, 16), inputGlassBg: mix(primary, 20)
    };
  }

  const stateKeys = {
    themeName: STORAGE_THEME, bubbleName: STORAGE_BUBBLE, inputStyle: STORAGE_INPUT,
    dimming: STORAGE_DIMMING, wpEnabled: STORAGE_WP_ENABLED, customWp: STORAGE_CUSTOM_WP,
    userAvatar: STORAGE_USER_AVATAR, agentAvatar: STORAGE_AGENT_AVATAR, glassBlur: STORAGE_GLASS_BLUR,
    avatarSize: STORAGE_AVATAR_SIZE, avatarRadius: STORAGE_AVATAR_RADIUS, liveWp: STORAGE_LIVE_WP,
    liveAudio: STORAGE_LIVE_AUDIO, livePauseBlur: STORAGE_LIVE_PAUSE_BLUR,
    performanceMode: 'agy_performance_v1', wallpaperTheme: 'agy_wallpaper_theme_v1',
    staticWallpaper: 'agy_static_wallpaper_v1', staticLayout: 'agy_static_layout_v1',
    staticPosition: 'agy_static_position_v1', staticScale: 'agy_static_scale_v1',
    staticInterval: 'agy_static_interval_v1', staticOrder: 'agy_static_order_v1',
    staticPlaylist: 'agy_static_playlist_v1', staticFavorites: 'agy_static_favorites_v1',
    workshop: 'agy_workshop_v1', palette: 'agy_palette_v1',
    fontFamily: STORAGE_FONT_FAMILY, fontSize: STORAGE_FONT_SIZE, lineHeight: STORAGE_LINE_HEIGHT,
    letterSpacing: STORAGE_LETTER_SPACING, paragraphSpacing: STORAGE_PARAGRAPH_SPACING, chatWidth: STORAGE_CHAT_WIDTH
  };

  function syncTypography(st) {
    const fontStack = resolveFontStack(st.fontFamily);
    const familyLetterProps = [
      fontStack && `font-family: ${fontStack} !important;`,
      st.letterSpacing && `letter-spacing: ${st.letterSpacing}px !important;`
    ].filter(Boolean).join(' ');
    const sizeLineProps = [
      st.fontSize && `font-size: ${st.fontSize}px !important;`,
      st.lineHeight && `line-height: ${st.lineHeight} !important;`
    ].filter(Boolean).join(' ');
    let styleEl = document.getElementById(TYPOGRAPHY_STYLE_ID);
    if (!familyLetterProps && !sizeLineProps && !st.paragraphSpacing && !st.chatWidth) {
      styleEl?.remove();
      return;
    }
    const typographyCss = `
      ${familyLetterProps ? `
      .agy-shell [data-main-content-body],
      .agy-shell [data-main-content-body] :is(p, li, td, th, blockquote, h1, h2, h3, h4, strong, em, a),
      .agy-shell [data-testid="user-message"],
      .agy-shell [data-testid="user-message"] :is(p, span, div),
      .agy-shell [data-testid="user-message-bubble"],
      .agy-shell [data-testid="agent-response"],
      .agy-shell [data-testid="agent-response"] :is(p, li, td, th, blockquote, h1, h2, h3, h4, strong, em, a),
      .agy-shell [data-markdown-root],
      .agy-shell [data-markdown-root] :is(p, li, td, th, blockquote, h1, h2, h3, h4, strong, em, a) { ${familyLetterProps} }` : ''}
      ${sizeLineProps ? `
      .agy-shell [data-main-content-body],
      .agy-shell [data-main-content-body] :is(p, li, td, th, blockquote),
      .agy-shell [data-testid="user-message"],
      .agy-shell [data-testid="user-message"] :is(p, div),
      .agy-shell [data-testid="user-message-bubble"],
      .agy-shell [data-testid="agent-response"],
      .agy-shell [data-testid="agent-response"] :is(p, li, td, th, blockquote),
      .agy-shell [data-markdown-root],
      .agy-shell [data-markdown-root] :is(p, li, td, th, blockquote) { ${sizeLineProps} }` : ''}
      ${(familyLetterProps || sizeLineProps) ? `.agy-shell [data-main-content-body] :is(code, pre, kbd, samp), .agy-shell [data-markdown-root] :is(code, pre, kbd, samp) { font-family: ui-monospace, "Cascadia Code", Consolas, monospace !important; letter-spacing: normal !important; }` : ''}
      ${st.paragraphSpacing ? `.agy-shell [data-testid="agent-response"] :is(p, ul, ol, pre, table, blockquote), .agy-shell [data-markdown-root] :is(p, ul, ol, pre, table, blockquote) { margin-bottom: ${st.paragraphSpacing}px !important; }` : ''}
      ${st.chatWidth ? `.agy-shell [data-main-content-body], .agy-shell [data-testid="autoscroll-viewport"] > div, .agy-shell [data-main-content-body] div:has([data-testid="agent-input-box"]):not(.contents):not([class*="surface-composer"]), .agy-shell [data-testid="agent-input-box"] { width: 100% !important; max-width: ${st.chatWidth}px !important; margin-inline: auto !important; }` : ''}
    `;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = TYPOGRAPHY_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    if (styleEl.textContent !== typographyCss) styleEl.textContent = typographyCss;
  }

  function applyTheme(overrides = {}) {
    if (stopped) return;
    const previous = getState();
    const patch = Object.fromEntries(Object.keys(stateKeys)
      .filter(key => overrides[key] !== undefined).map(key => [key, overrides[key]]));
    const st = state = normalizeStudio({...previous, ...patch});
    const patchedKeys = Object.keys(patch);
    for (const key of patchedKeys) {
      const val = st[key];
      try {
        localStorage.setItem(stateKeys[key], val === null && key === 'liveWp' ? '' :
          (typeof val === 'object' ? JSON.stringify(val) : String(val)));
      } catch {}
    }
    if (patchedKeys.length) scheduleSaveConfig(st);
    syncStaticRotation(st);
    syncThemePanels?.(st, previous);
    if (nativePreview || (patchedKeys.length && patchedKeys.every(key =>
      ['workshop', 'staticFavorites', 'staticInterval', 'staticOrder', 'staticPlaylist'].includes(key)))) return;
    if (patchedKeys.length && patchedKeys.every(key => key === 'fontFamily' || Object.hasOwn(TYPO_RANGES, key)) &&
      document.getElementById('antigravity-custom-theme-active')) {
      syncTypography(st);
      return;
    }

    const mainTheme = withPalette(THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY], st.palette);
    const bubbleTheme = withPalette(THEMES[st.bubbleName] || mainTheme, st.palette);
    const live = st.wpEnabled && st.liveWp;
    const cover = live && (live.previewFile || (live.type === 'image' && live.relFile));
    const coverUrl = cover ? buildMediaUrl(live.id, cover) : '';
    const wpUrl = coverUrl || localVideoPoster(live) || staticWallpaperUrl(st);
    const layout = live ? 'cover' : st.staticLayout;
    const imageSize = !live && layout === 'cover' && st.staticScale > 100
      ? 'var(--agy-static-pixels, cover)' : STATIC_LAYOUTS[layout][1];
    const imageRepeat = layout === 'tile' ? 'repeat' : 'no-repeat';

    const oldLegacy = document.getElementById('antigravity-ho-ly-chibi-theme');
    if (oldLegacy) oldLegacy.remove();

    let styleEl = document.getElementById('antigravity-custom-theme-active');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'antigravity-custom-theme-active';
      document.head.appendChild(styleEl);
    }

    const overlayAlpha = overlayOpacity(mainTheme, st.dimming);
    const overlayRgb = mainTheme.overlayRgb || '10, 7, 6';
    const bgPosition = live ? mainTheme.bgPosition || 'center center' : st.staticPosition;

    const isLiveWpActive = syncLiveWallpaper(st, mainTheme, overlayRgb);
    const shellForWp = document.querySelector('.agy-shell');
    styledShell = shellForWp;
    if (shellForWp) {
      shellForWp.style.setProperty('--agy-overlay-alpha', String(overlayAlpha));
      shellForWp.style.setProperty('--agy-overlay-top', String(overlayAlpha * 0.85));
      shellForWp.style.removeProperty('--agy-preview-filter');
      shellForWp.style.removeProperty('--agy-preview-glass');
      if (st.wpEnabled && wpUrl) shellForWp.style.setProperty('--agy-static-wp', `url("${wpUrl}")`);
      else shellForWp.style.removeProperty('--agy-static-wp');
    }
    syncNativeWallpaperSize(shellForWp, st.wpEnabled && !live && staticNeedsPixels(st) ? wpUrl : '');

    let bgLayers, layerSizes, layerPositions, layerRepeats;
    if (wpUrl) {
      const overlays = [];
      if (!mainTheme.clearBackdrop) {
        overlays.push(`radial-gradient(circle at 75% 40%, ${mainTheme.glow} 0%, transparent 65%)`);
        if (mainTheme.secondaryGlow) overlays.push(`radial-gradient(circle at 22% 72%, ${mainTheme.secondaryGlow} 0%, transparent 55%)`);
      }
      const top = mainTheme.clearBackdrop ? '--agy-overlay-alpha' : '--agy-overlay-top';
      overlays.push(`linear-gradient(180deg, rgba(${overlayRgb}, var(${top})), rgba(${overlayRgb}, var(--agy-overlay-alpha)))`);
      bgLayers = [...overlays, 'var(--agy-static-wp, none)'].join(', ');
      layerSizes = [...overlays.map(() => '100% 100%'), imageSize].join(', ');
      layerPositions = [...overlays.map(() => 'center'), bgPosition].join(', ');
      layerRepeats = [...overlays.map(() => 'no-repeat'), imageRepeat].join(', ');
    } else {
      bgLayers = mainTheme.pureBg || `radial-gradient(circle at 75% 30%, ${mainTheme.glow} 0%, transparent 60%), linear-gradient(160deg, rgba(${overlayRgb}, 0.96) 0%, #070910 100%)`;
      layerSizes = 'cover';
      layerPositions = 'center';
      layerRepeats = 'no-repeat';
    }

    const shellBgRule = `background-image: ${bgLayers} !important; background-size: ${layerSizes} !important; background-position: ${layerPositions} !important; background-repeat: ${layerRepeats} !important; image-rendering: auto !important;`;

    const wpCss = st.wpEnabled ? `
      .agy-shell {
        position: relative !important;
        ${shellBgRule}
      }
      #agy-live-wp-layer {
        position: absolute !important;
        inset: 0 !important;
        z-index: 0 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] #agy-live-wp-layer {
        clip-path: var(--agy-hole-clip, none) !important;
      }
      ${isLiveWpActive ? `
      .agy-shell > div {
        position: relative;
        z-index: 2;
      }
      ` : ''}
      /* Keep transparent scrollers on GPU composited-scrolling layers */
      .agy-shell .overflow-y-auto {
        will-change: scroll-position;
      }
      .agy-sheet,
      .agy-inset-shell,
      .browser-hole-opaque,
      [data-main-content-body="true"],
      [data-side-panel-body="true"],
      [class*="agy-inset-shell"],
      [class*="--shell-canvas"],
      .agy-shell div.absolute.bottom-0.pointer-events-none,
      .agy-shell [class*="z-50"] .pointer-events-none.right-full,
      .agy-shell .bg-background:not(.settings-modal-container):not(.settings-modal-container *):not(#agy-custom-theme-modal-backdrop *) {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
      }
      /* Browser split-pane hole cutout: keep wallpaper & L-glass visible outside [data-browser-hole] without covering live BrowserView */
      ${isLiveWpActive ? '' : `
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"]::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        ${shellBgRule}
        clip-path: var(--agy-hole-clip, none);
        will-change: transform;
      }
      `}
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] > :not([data-has-browser-hole="true"]):not([data-browser-hole]:not([data-browser-hole="false"])):not(.settings-modal-container),
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] .browser-hole-opaque:not([data-has-browser-hole="true"]),
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] [data-pane-id]:not([data-has-browser-hole="true"]),
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] [data-tiling-pane]:not([data-has-browser-hole="true"]),
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] [data-main-content-header]:not([data-has-browser-hole="true"]),
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] [data-side-panel-strip]:not([data-has-browser-hole="true"]) {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
      }
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] :is([data-main-content-body], [data-side-panel-body]):not([data-has-browser-hole="true"]) {
        box-shadow: none !important;
      }
      body[data-has-browser-hole="true"] .agy-shell[data-agy-hole-active="1"] [data-split-sash] {
        background: rgba(56, 189, 248, 0.14) !important;
        background-image: none !important;
      }
    ` : `
      .agy-shell {
        background: #111113 !important;
      }
    `;

    const defaultCornerSvg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Cpath d='M2 20 L2 6 Q2 2 6 2 L20 2' stroke='%23fbbf24' stroke-width='1.5' fill='none' opacity='0.65'/%3E%3Ccircle cx='6' cy='6' r='2' fill='%23fbbf24' opacity='0.75'/%3E%3C/svg%3E";
    const cornerFiligreeUrl = bubbleTheme.cornerSvg || defaultCornerSvg;

    const bubbleStickerCss = bubbleTheme.sticker ? (bubbleTheme.isOrnament ? `
      .group\\/user-input-step {
        padding-top: 18px !important;
      }
      .agy-user-bubble-frame::before {
        content: "";
        position: absolute;
        top: ${bubbleTheme.stickerTop}px;
        right: ${bubbleTheme.stickerRight}px;
        width: ${bubbleTheme.stickerW}px;
        height: ${bubbleTheme.stickerH}px;
        background-image: url("${bubbleTheme.sticker}");
        background-size: contain;
        background-position: center;
        background-repeat: no-repeat;
        z-index: 25;
        pointer-events: none;
        transition: transform 0.2s ease;
      }
    ` : `
      .group\\/user-input-step {
        padding-top: ${Math.max(36, Math.abs(bubbleTheme.stickerTop) + 8)}px !important;
      }
      .agy-user-bubble-frame::before {
        content: "";
        position: absolute;
        top: ${bubbleTheme.stickerTop}px;
        right: ${bubbleTheme.stickerRight}px;
        width: ${bubbleTheme.stickerW}px;
        height: ${bubbleTheme.stickerH}px;
        background-image: url("${bubbleTheme.sticker}");
        background-size: contain;
        background-position: bottom center;
        background-repeat: no-repeat;
        z-index: 25;
        pointer-events: none;
        transition: transform 0.2s ease;
      }
    `) : `
      .agy-user-bubble-frame::before { display: none !important; }
    `;

    const showInputSticker = st.inputStyle !== 'minimal' && bubbleTheme.sticker;
    const inputStickerCss = showInputSticker ? (bubbleTheme.isOrnament ? `
      .surface-composer {
        margin-top: 16px !important;
        overflow: visible !important;
      }
      .surface-composer::before {
        content: "";
        position: absolute;
        top: ${bubbleTheme.stickerTop}px;
        right: 16px;
        width: ${bubbleTheme.stickerW + 8}px;
        height: ${bubbleTheme.stickerH + 2}px;
        background-image: url("${bubbleTheme.sticker}");
        background-size: contain;
        background-position: center;
        background-repeat: no-repeat;
        z-index: 30;
        pointer-events: none;
      }
      .surface-composer::after {
        content: "";
        position: absolute;
        bottom: 3px;
        left: 4px;
        width: 16px;
        height: 16px;
        background-image: url("${cornerFiligreeUrl}");
        background-size: contain;
        background-repeat: no-repeat;
        transform: rotate(180deg);
        z-index: 25;
        pointer-events: none;
        opacity: 0.78;
      }
    ` : `
      .surface-composer {
        margin-top: 28px !important;
        overflow: visible !important;
      }
      .surface-composer::before {
        content: "";
        position: absolute;
        top: ${bubbleTheme.stickerTop - 4}px;
        right: 16px;
        width: ${bubbleTheme.stickerW + 6}px;
        height: ${bubbleTheme.stickerH + 6}px;
        background-image: url("${bubbleTheme.sticker}");
        background-size: contain;
        background-position: bottom center;
        background-repeat: no-repeat;
        z-index: 30;
        pointer-events: none;
      }
      .surface-composer::after { display: none !important; }
    `) : `
      .surface-composer::before,
      .surface-composer::after { display: none !important; }
    `;

    const inputCardBg =
      st.inputStyle === 'glass'
        ? (bubbleTheme.inputGlassBg || 'rgba(20, 15, 13, 0.52)')
        : st.inputStyle === 'double_gold'
        ? 'linear-gradient(145deg, rgba(44, 28, 20, 0.90) 0%, rgba(24, 15, 12, 0.92) 100%)'
        : (bubbleTheme.inputCardBg || 'rgba(28, 19, 16, 0.88)');

    const inputOuterBorder =
      st.inputStyle === 'double_gold'
        ? 'linear-gradient(135deg, #f59e0b 0%, rgba(217, 119, 6, 0.35) 50%, #fbbf24 100%)'
        : bubbleTheme.frameBg;

    const sidebarBg = mainTheme.sidebarBg || 'rgba(14, 10, 8, 0.68)';
    const sidebarHoverBg = mainTheme.sidebarHoverBg || 'rgba(255, 255, 255, 0.08)';
    const btnBg = mainTheme.btnBg || 'rgba(48, 30, 22, 0.62)';
    const modalBg = mainTheme.modalBg || 'rgba(14, 12, 12, 0.96)';
    const innerBubbleBorder = bubbleTheme.isScroll
      ? '2px solid #78350f'
      : (bubbleTheme.innerBorder || '1px solid rgba(255, 255, 255, 0.06)');

    const isLight = Boolean(mainTheme.isLight);
    const uiInk = mainTheme.uiTextColor || (isLight ? '#0f172a' : 'rgba(248, 250, 252, 0.96)');
    const uiMutedInk = mainTheme.uiMutedColor || (isLight ? '#334155' : 'rgba(241, 245, 249, 0.92)');
    const uiShadow = isLight ? 'none' : '0 1px 4px rgba(0, 0, 0, 0.92), 0 0 8px rgba(0, 0, 0, 0.68)';
    const pillBg = mainTheme.pillBg || (isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(6, 11, 24, 0.78)');
    const pillHoverBg = mainTheme.pillHoverBg || (isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(10, 18, 38, 0.92)');
    const pillText = mainTheme.pillTextColor || (isLight ? '#0f172a' : '#f8fafc');
    const pillBorder = mainTheme.pillBorder || (isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.16)');
    const preCodeBg = isLight ? `rgba(${overlayRgb}, 0.72)` : `rgba(${overlayRgb}, 0.56)`;

    const effectiveUserAvatar = st.userAvatar === 'none' ? '' : (st.userAvatar || mainTheme.userAvatar || '');
    const effectiveAgentAvatar = st.agentAvatar === 'none' ? '' : (st.agentAvatar || mainTheme.agentAvatar || '');
    const avSize = Math.min(52, Math.max(22, Number(st.avatarSize) || 32));
    const avAgentSize = Math.max(22, avSize - 2);
    const avRadius = Math.min(50, Math.max(0, Number.isFinite(Number(st.avatarRadius)) ? Number(st.avatarRadius) : 50));

    const avatarCss = `
      ${effectiveUserAvatar ? `
      .agy-shell [data-testid="user-message"] {
        position: relative !important;
        padding-right: ${avSize + 10}px !important;
      }
      .agy-shell [data-testid="user-message"]::after {
        content: "";
        position: absolute;
        right: 0;
        bottom: 6px;
        width: ${avSize}px;
        height: ${avSize}px;
        border-radius: ${avRadius}%;
        background-image: url("${effectiveUserAvatar}");
        background-size: cover;
        background-position: center;
        border: 1.5px solid ${mainTheme.primary};
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4), 0 0 8px ${mainTheme.glow};
        pointer-events: none;
      }
      ` : ''}
      ${effectiveAgentAvatar ? `
      .agy-shell [data-testid="agent-response"] {
        position: relative !important;
        padding-left: ${avAgentSize + 22}px !important;
        min-height: ${avAgentSize + 20}px !important;
      }
      .agy-shell [data-testid="agent-response"]::before {
        content: "";
        position: absolute;
        top: 12px;
        left: 12px;
        width: ${avAgentSize}px;
        height: ${avAgentSize}px;
        border-radius: ${avRadius}%;
        background-image: url("${effectiveAgentAvatar}");
        background-size: cover;
        background-position: center;
        border: 1.5px solid ${mainTheme.secondary || mainTheme.primary};
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4), 0 0 8px ${mainTheme.secondaryGlow || mainTheme.glow};
        pointer-events: none;
      }
      ` : ''}
    `;

    const sidebarEnhanceCss = (mainTheme.sidebarEnhanceText || isLight) ? `
      .agy-shell .bg-sidebar a,
      .agy-shell .bg-sidebar span,
      .agy-shell .bg-sidebar button {
        color: ${isLight ? uiInk : 'inherit'};
        text-shadow: ${isLight ? 'none' : '0 1px 3px rgba(0, 0, 0, 0.88)'};
      }
      .agy-shell .bg-sidebar .text-muted-foreground,
      .agy-shell .bg-sidebar .text-secondary-foreground {
        color: ${uiMutedInk} !important;
      }
    ` : '';

    const aiCardCss = mainTheme.aiCardBg ? `
      /* Translucent reading card for AI responses (zero live backdrop-filter for max 120fps scroll) */
      .agy-shell [data-testid="agent-response"] {
        background: ${mainTheme.aiCardBg} !important;
        ${isLight ? `color: ${uiInk} !important;` : ''}
        backdrop-filter: none !important;
        border: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.1)')} !important;
        border-radius: 14px !important;
        padding: 12px 16px !important;
        box-shadow: ${isLight ? '0 4px 14px rgba(15, 23, 42, 0.08)' : '0 4px 14px rgba(0, 0, 0, 0.28)'} !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-bleed,
      .agy-shell [data-testid="agent-response"] .md-table-host {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-left: 0 !important;
        margin-right: 0 !important;
        margin-inline: 0 !important;
        left: auto !important;
        right: auto !important;
        transform: none !important;
        box-sizing: border-box !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-scroll,
      .agy-shell [data-testid="agent-response"] :has(> table):not(.md-table-frame) {
        display: block !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        overflow-x: auto !important;
        overflow-y: hidden !important;
        padding-left: 0 !important;
        padding-right: 0 !important;
        padding-bottom: 2px !important;
        box-sizing: border-box !important;
        /* Keep standard scrollbar-width: auto so Chromium does not disable ::-webkit-scrollbar */
        scrollbar-width: auto !important;
        scrollbar-color: auto !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-frame {
        /* .md-table-frame sits INSIDE .md-table-scroll; forcing width:100% + overflow:hidden hid overflow from .md-table-scroll */
        width: fit-content !important;
        min-width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        transform: none !important;
        box-sizing: border-box !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-scroll::-webkit-scrollbar,
      .agy-shell [data-testid="agent-response"] :has(> table):not(.md-table-frame)::-webkit-scrollbar {
        height: 8px !important;
        display: block !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-scroll::-webkit-scrollbar-track,
      .agy-shell [data-testid="agent-response"] :has(> table):not(.md-table-frame)::-webkit-scrollbar-track {
        background: ${isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)'} !important;
        border-radius: 9999px !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-scroll::-webkit-scrollbar-thumb,
      .agy-shell [data-testid="agent-response"] :has(> table):not(.md-table-frame)::-webkit-scrollbar-thumb {
        background: ${isLight ? 'rgba(15, 23, 42, 0.34)' : 'rgba(148, 163, 184, 0.48)'} !important;
        border-radius: 9999px !important;
      }
      .agy-shell [data-testid="agent-response"] .md-table-scroll::-webkit-scrollbar-thumb:hover,
      .agy-shell [data-testid="agent-response"] :has(> table):not(.md-table-frame)::-webkit-scrollbar-thumb:hover {
        background: ${isLight ? 'rgba(15, 23, 42, 0.54)' : 'rgba(148, 163, 184, 0.72)'} !important;
      }
      .agy-shell [data-testid="agent-response"] table {
        width: 100% !important;
        min-width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        table-layout: auto !important;
        box-sizing: border-box !important;
      }
      .agy-shell [data-testid="agent-response"] :is(th, td) {
        max-width: none !important;
        white-space: normal !important;
        word-break: normal !important;
        overflow-wrap: break-word !important;
        padding: 8px 12px !important;
      }
      .agy-shell [data-testid="agent-response"] :is(td, th) .inline-pill-wrap {
        min-width: 0 !important;
      }
      ${isLight ? `
      .agy-shell [data-main-content-body="true"],
      .agy-shell [data-testid="agent-response"] :is(p, li, span, code, h1, h2, h3, h4, strong, td, th) {
        color: ${uiInk};
      }
      ` : ''}
      .agy-shell [data-main-content-body="true"] h1,
      .agy-shell [data-main-content-body="true"] h2 {
        text-shadow: ${isLight ? 'none' : '0 2px 10px rgba(0, 0, 0, 0.85)'};
      }
    ` : '';

    const useUnifiedGlass = Boolean(st.wpEnabled && (wpUrl || isLiveWpActive) && mainTheme.unifiedGlass);
    if (useUnifiedGlass && typeof syncShellMetrics === 'function') {
      syncShellMetrics();
    }
    if (useUnifiedGlass && !isLiveWpActive && st.glassBlur !== 0) {
      const effectiveBlur = Number.isFinite(st.glassBlur) ? `${st.glassBlur}px` : (mainTheme.headerBlur || '3px');
      syncPrebakedGlass(wpUrl, overlayRgb, overlayAlpha, mainTheme.headerBg || '', effectiveBlur);
    } else {
      syncPrebakedGlass(null);
    }

    const sidePanelCss = st.wpEnabled ? `
      /* Frosted pre-baked glass + dark/light reading scrim for right-side Artifact / Text / Diff split panels */
      ${useUnifiedGlass ? `
      .agy-shell[data-agy-side-glass="1"]::before {
        clip-path: polygon(
          evenodd,
          0 0,
          100% 0,
          100% var(--agy-hdr-h, 75px),
          var(--agy-sidebar-w, 256px) var(--agy-hdr-h, 75px),
          var(--agy-sidebar-w, 256px) 100%,
          0 100%,
          0 0,
          var(--agy-side-l, 100%) var(--agy-side-t, 75px),
          var(--agy-side-r, 100%) var(--agy-side-t, 75px),
          var(--agy-side-r, 100%) var(--agy-side-b, 100%),
          var(--agy-side-l, 100%) var(--agy-side-b, 100%),
          var(--agy-side-l, 100%) var(--agy-side-t, 75px)
        ) !important;
      }
      ` : ''}
      body:not([data-has-browser-hole="true"]) .agy-shell [data-side-panel-body="true"]:not([data-has-browser-hole="true"]):not(:has([data-browser-hole]:not([data-browser-hole="false"]))) {
        background: ${mainTheme.aiCardBg || `rgba(${overlayRgb}, 0.72)`} !important;
        ${isLight ? `color: ${uiInk} !important;` : ''}
        backdrop-filter: none !important;
        border-left: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)')} !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04) !important;
      }
      body:not([data-has-browser-hole="true"]) .agy-shell [data-side-panel-body="true"]:not([data-has-browser-hole="true"]):not(:has([data-browser-hole]:not([data-browser-hole="false"]))) pre {
        background: ${preCodeBg} !important;
        border: 1px solid ${mainTheme.aiCardBorder || (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)')} !important;
        border-radius: 10px !important;
      }
      .agy-shell [data-side-panel-body="true"] :is(h1, h2, h3, h4) {
        ${isLight ? `color: ${uiInk} !important;` : ''}
        text-shadow: ${isLight ? 'none' : '0 1px 6px rgba(0, 0, 0, 0.85)'};
      }
    ` : '';

    const headerCss = mainTheme.headerBg ? `
      /* Frosted top titlebar & seamless L-shaped unified glass (zero live backdrop-filter) */
      ${useUnifiedGlass ? `
      .agy-shell {
        position: relative !important;
      }
      .agy-shell > div:first-of-type {
        position: relative !important;
        z-index: 3 !important;
      }
      .agy-shell > div:not(:first-of-type) {
        position: relative !important;
        z-index: 2 !important;
      }
      .agy-shell::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 1;
        pointer-events: none;
        background-color: ${mainTheme.headerBg};
        background-image: var(--agy-preview-glass, var(--agy-l-glass-bg, none));
        background-size: ${imageSize};
        background-position: ${bgPosition};
        background-repeat: ${imageRepeat};
        backdrop-filter: var(--agy-preview-filter, none) !important;
        will-change: transform;
        clip-path: polygon(
          0 0,
          100% 0,
          100% var(--agy-hdr-h, 75px),
          var(--agy-sidebar-w, 256px) var(--agy-hdr-h, 75px),
          var(--agy-sidebar-w, 256px) 100%,
          0 100%
        );
      }
      .agy-shell [class*="@container/titlebar"] {
        background: transparent !important;
        backdrop-filter: none !important;
        border-bottom: 1px solid ${mainTheme.headerBorder || 'rgba(56, 189, 248, 0.10)'} !important;
      }
      ` : `
      .agy-shell [class*="@container/titlebar"] {
        background: ${mainTheme.headerBg} !important;
        backdrop-filter: none !important;
        border-bottom: 1px solid ${mainTheme.headerBorder || 'rgba(56, 189, 248, 0.15)'} !important;
      }
      `}
      .agy-shell [class*="@container/titlebar"] [data-testid="breadcrumb-segment"],
      .agy-shell [class*="@container/titlebar"] [data-testid="pane-titlebar-toolbar"] button,
      .agy-shell [class*="@container/titlebar"] [data-testid="pane-titlebar-toolbar"] span {
        color: ${uiInk} !important;
        text-shadow: ${uiShadow};
      }
      .agy-shell [class*="@container/titlebar"] [data-testid="pane-titlebar-toolbar"] button.border {
        background: ${isLight ? 'rgba(255, 255, 255, 0.56)' : 'rgba(6, 11, 24, 0.36)'} !important;
        border-color: ${pillBorder} !important;
      }
    ` : '';

    const sidebarOuterCss = useUnifiedGlass ? `
      .agy-shell aside,
      .agy-shell [data-sidebar="true"],
      .agy-shell .bg-sidebar {
        background: transparent !important;
        backdrop-filter: none !important;
      }
    ` : `
      .agy-shell aside,
      .agy-shell [data-sidebar="true"],
      .agy-shell .bg-sidebar {
        background: ${sidebarBg} !important;
        backdrop-filter: none !important;
      }
    `;

    const codexCss = IS_CODEX ? `
      /* Codex App Desktop shell transparency & themed composer/cards */
      .agy-shell main,
      .agy-shell .bg-surface,
      .agy-shell [class*="bg-(--header-tint)"],
      .agy-shell div.h-toolbar-sm {
        background: transparent !important;
        background-color: transparent !important;
      }
      .agy-shell aside.app-shell-left-panel {
        background: ${useUnifiedGlass ? 'transparent' : sidebarBg} !important;
      }
      .agy-shell [class*="ComposerLayoutBody-"] {
        background: ${st.inputStyle === 'glass' ? (bubbleTheme.inputGlassBg || 'rgba(20, 15, 13, 0.56)') : (bubbleTheme.inputCardBg || 'rgba(26, 18, 15, 0.88)')} !important;
        border: 1px solid ${bubbleTheme.borderColor || 'rgba(255, 255, 255, 0.16)'} !important;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35), 0 0 12px ${bubbleTheme.glow || 'rgba(0,0,0,0.2)'} !important;
        border-radius: 16px !important;
      }
      .agy-shell [class*="item-pgg3ON"] {
        background: ${mainTheme.aiCardBg || 'rgba(18, 18, 22, 0.68)'} !important;
        border: 1px solid ${mainTheme.aiCardBorder || 'rgba(255, 255, 255, 0.12)'} !important;
      }
      .agy-shell [data-message-author-role="user"] {
        background: ${bubbleTheme.bg || 'rgba(30, 24, 22, 0.82)'} !important;
        border: 1px solid ${bubbleTheme.borderColor || 'rgba(255, 255, 255, 0.16)'} !important;
        border-radius: 14px !important;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28), 0 0 10px ${bubbleTheme.glow || 'transparent'} !important;
      }
      .agy-shell [data-message-author-role="assistant"] {
        background: ${mainTheme.aiCardBg || 'rgba(18, 18, 22, 0.72)'} !important;
        border: 1px solid ${mainTheme.aiCardBorder || 'rgba(255, 255, 255, 0.1)'} !important;
        border-radius: 14px !important;
        padding: 12px 16px !important;
      }
    ` : '';

    styleEl.textContent = `
      ${wpCss}
      ${codexCss}

      /* Translucent themed sidebar (unified via ::before when unifiedGlass is active) */
      ${sidebarOuterCss}
      .agy-shell .bg-sidebar .bg-sidebar,
      .agy-shell [data-sidebar="true"] .bg-sidebar,
      .agy-shell .bg-sidebar [class*="group/headerbtn"],
      .agy-shell .bg-sidebar [class*="group/section-header"] {
        background: transparent !important;
        backdrop-filter: none !important;
      }
      /* Preserve virtual list positioning; hide sticky headers only while scrolled */
      .agy-shell .bg-sidebar .agy-scrolled > .w-full.relative > .bg-sidebar[style*="position: sticky"] {
        opacity: 0 !important;
        pointer-events: none !important;
        transition: opacity 0.14s ease !important;
      }
      .agy-shell .bg-sidebar [class*="group/headerbtn"]:hover,
      .agy-shell .bg-sidebar a:hover {
        background: ${sidebarHoverBg} !important;
      }
      ${sidebarEnhanceCss}
      ${aiCardCss}
      ${sidePanelCss}
      ${avatarCss}
      ${headerCss}

      /* "+ New Conversation" button glow */
      .agy-button-custom.border.border-border {
        background: ${btnBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.3) !important;
      }

      /* User Chat Bubble Double-Border Frame & Ornament */
      .agy-user-bubble-frame {
        background: ${bubbleTheme.frameBg} !important;
        border-radius: ${bubbleTheme.isScroll ? '6px' : '14px'} !important;
        box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45), 0 0 12px ${bubbleTheme.glow} !important;
        position: relative !important;
        overflow: visible !important;
        padding: 1.2px !important;
      }

      .agy-user-bubble-frame::after {
        content: "";
        position: absolute;
        top: 3px;
        left: 3px;
        width: ${bubbleTheme.isOrnament ? '16px' : '14px'};
        height: ${bubbleTheme.isOrnament ? '16px' : '14px'};
        background-image: url("${cornerFiligreeUrl}");
        background-size: contain;
        background-repeat: no-repeat;
        pointer-events: none;
        opacity: ${bubbleTheme.isOrnament ? '0.85' : '0.65'};
      }

      .agy-user-bubble {
        background: ${bubbleTheme.bg} !important;
        border-radius: ${bubbleTheme.isScroll ? '5px' : '13px'} !important;
        padding: 8px 16px !important;
        color: ${bubbleTheme.textColor} !important;
        border: ${innerBubbleBorder} !important;
        overflow: visible !important;
        font-weight: 450 !important;
      }

      .agy-user-bubble * {
        color: ${bubbleTheme.textColor} !important;
      }

      /* Double-Border Input Composer */
      .surface-composer {
        background: ${inputOuterBorder} !important;
        border-radius: 16px !important;
        padding: 1.5px !important;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5), 0 0 14px ${bubbleTheme.glow} !important;
        position: relative !important;
      }

      .surface-composer-card {
        background: ${inputCardBg} !important;
        backdrop-filter: none !important;
        border-radius: 14.5px !important;
        border: ${bubbleTheme.innerBorder || '1px solid rgba(255, 255, 255, 0.07)'} !important;
      }

      /* High-contrast pill badges for top composer bar (adaptive light/dark theme) */
      .surface-composer [data-testid="project-selector-trigger"],
      .surface-composer [data-testid="branch-pill-trigger"],
      .surface-composer [aria-label="Select Environment"],
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] button,
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] [role="button"] {
        background: ${pillBg} !important;
        color: ${pillText} !important;
        border: 1px solid ${pillBorder} !important;
        border-radius: 9999px !important;
        font-weight: 500 !important;
        box-shadow: 0 1px 6px rgba(0, 0, 0, 0.25) !important;
        margin: 1px 2px !important;
        transition: background-color 0.15s ease, border-color 0.15s ease !important;
      }
      .surface-composer [data-testid="branch-pill-trigger"],
      .surface-composer [aria-label="Select Environment"],
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] button:not([data-testid="project-selector-trigger"]),
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] [role="button"]:not([data-testid="project-selector-trigger"]) {
        padding-left: 8px !important;
        padding-right: 7px !important;
        gap: 4px !important;
      }
      .surface-composer [data-testid="project-selector-trigger"]:hover,
      .surface-composer [data-testid="branch-pill-trigger"]:hover,
      .surface-composer [aria-label="Select Environment"]:hover,
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] button:hover,
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] [role="button"]:hover {
        background: ${pillHoverBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        color: ${pillText} !important;
      }
      .surface-composer [data-testid="project-selector-trigger"] *,
      .surface-composer [data-testid="branch-pill-trigger"] *,
      .surface-composer [aria-label="Select Environment"] *,
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] button *,
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] [role="button"] * {
        color: ${pillText} !important;
      }
      .surface-composer > :not(.surface-composer-card) [data-testid="input-box-bottom-toolbar"] .ml-auto > * {
        background: ${pillBg} !important;
        color: ${pillText} !important;
        border-radius: 9999px !important;
        padding: 2px 8px !important;
      }

      ${bubbleStickerCss}
      ${inputStickerCss}

      @media (max-width: 640px) {
        .agy-user-bubble-frame::before,
        .surface-composer::before {
          transform: scale(0.78);
          transform-origin: bottom right;
        }
      }

      .settings-modal-container {
        background: ${modalBg} !important;
        border: 1px solid ${mainTheme.borderColor} !important;
        box-shadow: 0 12px 48px rgba(0, 0, 0, 0.75), 0 0 24px ${mainTheme.glow} !important;
        backdrop-filter: none !important;
      }

      #agy-custom-theme-modal-dialog {
        background: ${modalBg} !important;
        border-color: ${mainTheme.borderColor} !important;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.9), 0 0 32px ${mainTheme.glow} !important;
      }
      #agy-custom-theme-modal-header {
        background: ${mainTheme.modalHeaderBg || 'rgba(22, 16, 14, 0.85)'} !important;
      }
      #agy-custom-theme-badge {
        color: ${mainTheme.primary} !important;
        border-color: ${mainTheme.borderColor} !important;
        background: ${mainTheme.glow} !important;
      }
      #agy-custom-theme-sidebar-btn svg {
        color: ${mainTheme.primary} !important;
      }
    `;

    syncTypography(st);
    syncTitleBarOverlay(st);
    scheduleTitleBarSync(st);
  }

  function syncTitleBarOverlay(stOverride) {
    if (stopped || nativePreview) return;
    const st = stOverride || getState();
    const activeTh = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY] || {};
    if (window.electronNative && typeof window.electronNative.setTitleBarOverlay === 'function') {
      try {
        window.electronNative.setTitleBarOverlay({
          color: st.wpEnabled ? '#00000000' : '#111114',
          symbolColor: (st.wpEnabled && activeTh.isLight && !st.palette) ? '#0f172a' : '#f8fafc'
        });
      } catch (e) {}
    }
  }

  function clearTitleBarTimers() {
    if (Array.isArray(window.__AGY_TBO_TIMERS__)) {
      window.__AGY_TBO_TIMERS__.forEach(id => cancelLater(id));
    }
    window.__AGY_TBO_TIMERS__ = [];
  }

  function scheduleTitleBarSync(stOverride) {
    if (stopped || nativePreview) return;
    clearTitleBarTimers();
    const st = stOverride || getState();
    syncTitleBarOverlay(st);
    [300, 900, 2000, 4000, 7000].forEach(ms => {
      window.__AGY_TBO_TIMERS__.push(later(() => syncTitleBarOverlay(), ms));
    });
  }

  function clearAppearance() {
    styledShell = null;
    clearTitleBarTimers();
    releaseMedia();
    syncPrebakedGlass(null);
    document.getElementById('antigravity-custom-theme-active')?.remove();
    document.getElementById(TYPOGRAPHY_STYLE_ID)?.remove();
    const shell = document.querySelector('.agy-shell');
    syncNativeWallpaperSize(shell, '');
    if (shell) {
      delete shell.dataset.agyHoleActive;
      delete shell.dataset.agySideGlass;
      for (const key of ['hole-clip','static-wp','l-glass-bg','overlay-alpha','overlay-top','preview-filter','preview-glass','hdr-h','sidebar-w','side-l','side-t','side-r','side-b']) {
        shell.style.removeProperty('--agy-' + key);
      }
    }
    try { window.electronNative?.setTitleBarOverlay({color:'#111114',symbolColor:'#f8fafc'}); } catch {}
  }

  function isNativePreview() { return nativePreview; }

  function setNativePreview(value) {
    if (stopped || Boolean(value) === nativePreview) return;
    nativePreview = Boolean(value);
    syncStaticRotation(getState());
    if (nativePreview) clearAppearance();
    else { applyTheme(); tick(); }
  }

  function removeCustomTheme() {
    if (stopped) return;
    if (window.__AGY_SAVE_CFG_TIMER__ && !window.__AGY_SUPPRESS_SAVE__) {
      try { window.agySaveThemeConfig?.(JSON.stringify(getState())); } catch {}
    }
    disposePanel?.();
    disposePanel = null;
    stopped = true;
    panelVersion++;
    listeners.abort();
    window.__AGY_SCROLL_AC__?.abort();
    window.__AGY_SCROLL_AC__ = null;
    for (const name of ['__AGY_MODAL_OBSERVER__','__AGY_SHELL_RO__','__AGY_WE_CARD_OBSERVER__']) {
      window[name]?.disconnect();
      window[name] = null;
    }
    timers.forEach(id => clearTimeout(id));
    timers.clear();
    frames.forEach(id => cancelAnimationFrame(id));
    frames.clear();
    for (const pending of bridgePending.values()) pending.reject(new Error('主题已停止'));
    bridgePending.clear();
    clearAppearance();
    glassCache.clear();
    glassShell = metricsShell = null;
    window.__AGY_WE_PARALLAX_BOUND__ = false;
    window.__AGY_SAVE_CFG_TIMER__ = window.__AGY_TICK_TIMER__ = 0;
    window.__AGY_HOLE_EL__ = window.__AGY_SIDE_EL__ = null;
    document.querySelectorAll('[data-agy-scroll-bound]').forEach(el => {
      delete el.dataset.agyScrollBound;
      el.classList.remove('agy-scrolled');
    });
    document.querySelectorAll('[data-agy-tbo-mounted]').forEach(el => delete el.dataset.agyTboMounted);
    for (const id of ['agy-custom-theme-sidebar-btn','agy-custom-theme-settings-btn','agy-custom-theme-modal-backdrop']) {
      document.getElementById(id)?.remove();
    }
  }

  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__ = applyTheme;
  window.__ANTIGRAVITY_REMOVE_CUSTOM_THEME__ = removeCustomTheme;
  window.__ANTIGRAVITY_OPEN_THEME_MODAL__ = openCustomThemeModal;
  window.__ANTIGRAVITY_SYNC_EXTERNAL_CONFIG__ = (cfg) => {
    if (stopped || !cfg || typeof cfg !== 'object') return;
    cancelLater(window.__AGY_SAVE_CFG_TIMER__);
    window.__AGY_SAVE_CFG_TIMER__ = 0;
    window.__AGY_SUPPRESS_SAVE__ = true;
    try {
      applyTheme(cfg);
      window.__AGY_LAST_SAVED_CFG__ = JSON.stringify(getState());
    } finally {
      window.__AGY_SUPPRESS_SAVE__ = false;
    }
  };

  window.__AGY_SUPPRESS_SAVE__ = true;
  try {
    applyTheme();
    window.__AGY_LAST_SAVED_CFG__ = JSON.stringify(getState());
  } finally {
    window.__AGY_SUPPRESS_SAVE__ = false;
  }

  function openCustomThemeModal() {
    if (stopped) return;
    let backdrop = document.getElementById('agy-custom-theme-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'agy-custom-theme-modal-backdrop';
      backdrop.style.cssText = `
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: block;
        background: transparent;
        pointer-events: none;
        backdrop-filter: none;
      `;

      const initW = Math.min(860, Math.max(300, Math.round(window.innerWidth * 0.78)), window.innerWidth - 24);
      const initH = Math.min(620, Math.max(240, Math.round(window.innerHeight * 0.76)));
      const initLeft = Math.max(12, Math.round((window.innerWidth - initW) / 2));
      const initTop = Math.max(38, Math.min(window.innerHeight - initH - 12, Math.round((window.innerHeight - initH) / 2)));

      backdrop.innerHTML = `
        <style>
          #agy-custom-theme-modal-dialog { container-type: inline-size; }
          @container (max-width: 520px) {
            #agy-theme-scroll-container, #agy-view-typo { padding: 10px 12px !important; }
          }
          .agy-wallpaper-view {
            --we-surface: #18212e;
            --we-border: #394759;
            --we-muted: #b6c2d0;
            --we-accent: #ecc28e;
            min-height: 100%; flex-direction: column; gap: 12px; padding: 16px;
            background: #111823; color: #f2f4f7; color-scheme: dark;
            font: 13px/1.45 system-ui, "Microsoft YaHei", sans-serif;
          }
          .agy-wallpaper-view, .agy-wallpaper-view * { box-sizing: border-box; }
          .agy-wallpaper-view [hidden] { display: none !important; }
          .agy-wallpaper-view :is(h2,p) { margin: 0; }
          .agy-wallpaper-view h2 { color: inherit; font-size: 15px; font-weight: 650; line-height: 1.35; }
          .agy-wallpaper-view :is(button,input,select,summary):focus-visible { outline: 2px solid #a6d6f4; outline-offset: 2px; }
          .agy-wallpaper-view :is(button,select,summary,input[type=range],input[type=checkbox]) { cursor: pointer; }
          .agy-wallpaper-view button:disabled { opacity: .55; cursor: default; }
          .agy-wallpaper-view input { accent-color: var(--we-accent); }
          .agy-wallpaper-view .we-surface { min-width: 0; background: var(--we-surface); border: 1px solid var(--we-border); border-radius: 12px; }
          .agy-wallpaper-view .we-button, .agy-wallpaper-view .we-field {
            min-height: 34px; min-width: 0; max-width: 100%; border: 1px solid var(--we-border); border-radius: 7px;
            background: #222d3b; color: inherit; font: inherit; padding: 5px 10px;
          }
          .agy-wallpaper-view .we-button { white-space: nowrap; }
          .agy-wallpaper-view .we-button:hover:enabled { background: #314053; }
          .agy-wallpaper-view .we-primary { border-color: var(--we-accent); background: var(--we-accent); color: #241a10; font-weight: 650; }
          .agy-wallpaper-view .we-primary:hover:enabled { background: #f4d5b1; }
          .agy-wallpaper-view .we-field { background: #131b27; }
          .agy-wallpaper-view .we-field::placeholder { color: var(--we-muted); }
          #agy-we-current { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding: 12px; }
          #agy-we-current-cover { width: 128px; aspect-ratio: 16 / 9; flex: none; }
          .agy-wallpaper-view .we-current-info { flex: 1 1 170px; min-width: 0; display: grid; align-content: center; gap: 4px; }
          .agy-wallpaper-view .we-current-label { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 9px; color: var(--we-muted); font-size: 12px; }
          #agy-we-now-state { color: var(--we-accent); }
          #agy-we-now-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
          .agy-wallpaper-view .we-meta, .agy-wallpaper-view .we-message { color: var(--we-muted); font-size: 12px; overflow-wrap: anywhere; }
          #agy-we-media-error { color: #f1ce9d; padding: 0 3px; }
          #agy-we-browser { display: grid; grid-template-columns: minmax(245px, .88fr) minmax(0, 1.55fr); gap: 12px; align-items: start; }
          .agy-wallpaper-view .we-pane { padding: 13px; display: grid; align-content: start; gap: 10px; }
          .agy-wallpaper-view .we-pane-head, .agy-wallpaper-view .we-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
          .agy-wallpaper-view .we-pane-head { justify-content: space-between; }
          .agy-wallpaper-view .we-toggles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
          .agy-wallpaper-view .we-toggles .we-row { justify-content: flex-start; }
          .agy-wallpaper-view .we-actions > * { max-width: 100%; }
          .agy-wallpaper-view .we-search-tools { display: grid; grid-template-columns: minmax(90px, 1fr) auto; gap: 7px; }
          #agy-we-cat-bar { display: flex; flex-wrap: wrap; gap: 4px; }
          .agy-wallpaper-view .agy-we-cat-pill { border-color: transparent; background: transparent; color: var(--we-muted); min-height: 32px; padding-inline: 8px; }
          .agy-wallpaper-view .agy-we-cat-pill[aria-pressed=true] { border-color: #8a7153; background: #372e26; color: #f0cfab; }
          #agy-we-import-progress { width: 100%; height: 6px; accent-color: var(--we-accent); }
          #agy-we-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 148px), 1fr)); gap: 9px; }
          .agy-wallpaper-view .we-empty { grid-column: 1 / -1; display: grid; justify-items: start; gap: 6px; border-top: 1px solid var(--we-border); padding-block: 12px 3px; }
          .agy-wallpaper-view .we-empty strong { font-weight: 650; }
          .agy-wallpaper-view .agy-we-more { grid-column: 1 / -1; justify-self: start; }
          .agy-wallpaper-view .we-card-shell { display: grid; align-content: start; min-width: 0; border: 1px solid var(--we-border); border-radius: 9px; background: #202b39; }
          .agy-wallpaper-view .we-card-shell:hover { border-color: #9caabd; }
          .agy-wallpaper-view .we-card-shell:has(> :is(.agy-we-card,.agy-sw-card)[aria-pressed=true]) { border-color: var(--we-accent); }
          .agy-wallpaper-view :is(.agy-we-card,.agy-sw-card) {
            display: grid; text-align: left; padding: 0; min-width: 0; color: inherit; font: inherit;
            border: 0; border-radius: 8px 8px 0 0; background: transparent; overflow: hidden;
          }
          .agy-wallpaper-view .we-card-footer { display: flex; align-items: center; justify-content: space-between; min-height: 32px; gap: 5px; padding: 0 8px 5px; }
          .agy-wallpaper-view .we-delete-video { min-height: 26px; padding: 2px 6px; color: #f0b5b2; font-size: 12px; }
          .agy-wallpaper-view .agy-we-card-thumb { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; min-width: 0; overflow: hidden; background: #111b29; color: #a5b5c9; }
          #agy-we-current .agy-we-card-thumb { border-radius: 7px; }
          .agy-wallpaper-view .agy-we-card-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
          .agy-wallpaper-view .we-thumb-symbol { font-size: 18px; }
          .agy-wallpaper-view .agy-we-check-slot { position: absolute; right: 6px; top: 6px; background: #241a10; color: #ffe0b9; border-radius: 4px; padding: 2px 6px; font-size: 11px; }
          .agy-wallpaper-view .agy-we-check-slot:empty { display: none; }
          .agy-wallpaper-view .we-card-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; min-height: 3.5em; padding: 5px 8px 0; overflow: hidden; overflow-wrap: anywhere; }
          #agy-we-delete-confirm {
            max-width: min(410px, calc(100vw - 34px)); padding: 18px; background: var(--we-surface);
            color: #f2f4f7; border: 1px solid var(--we-border); border-radius: 12px; pointer-events: auto;
          }
          #agy-we-delete-confirm::backdrop { background: rgba(8, 13, 20, .72); }
          #agy-we-delete-confirm form { display: grid; gap: 9px; }
          #agy-we-delete-confirm .we-actions { justify-content: flex-end; margin-top: 6px; }
          #agy-we-delete-confirm .we-danger { background: #682f2f; border-color: #a25955; color: #ffe9e6; }
          #agy-we-delete-confirm .we-danger:hover { background: #833b3b; }
          .agy-wallpaper-view .we-row { display: flex; justify-content: space-between; align-items: center; min-height: 30px; gap: 7px; min-width: 0; }
          .agy-wallpaper-view .we-lbl { flex: 0 1 auto; min-width: 0; overflow-wrap: anywhere; }
          .agy-wallpaper-view .we-chk { flex: none; width: 16px; height: 16px; }
          .agy-wallpaper-view .we-rng-wrap { display: flex; align-items: center; gap: 7px; flex: 0 1 56%; min-width: 76px; }
          .agy-wallpaper-view input[type=range] { min-width: 0; width: 100%; margin: 0; }
          .agy-wallpaper-view .we-num { min-width: 31px; text-align: right; font-size: 12px; color: var(--we-muted); font-variant-numeric: tabular-nums; }
          .agy-wallpaper-view .we-sel { flex: 0 1 57%; min-width: 0; }
          .agy-wallpaper-view .we-inspector-top, .agy-wallpaper-view .we-advanced { border-top: 1px solid var(--we-border); margin-top: 7px; padding-top: 7px; }
          .agy-wallpaper-view .we-advanced summary { color: #e5d0b6; padding-block: 4px; }
          .agy-wallpaper-view .we-advanced .we-actions { margin-top: 7px; }
          .agy-wallpaper-view .we-button[aria-pressed=true] { border-color: var(--we-accent); color: var(--we-accent); }
          @container (max-width: 610px) {
            .agy-wallpaper-view { padding: 11px; }
            #agy-we-browser { grid-template-columns: minmax(0, 1fr); }
            #agy-we-current-cover { width: 92px; }
          }
          @container (max-width: 345px) {
            #agy-we-current-cover { width: 78px; }
            .agy-wallpaper-view .we-current-info { flex-basis: 128px; }
            .agy-wallpaper-view .we-search-tools { grid-template-columns: minmax(0, 1fr); }
          }
          #agy-custom-theme-modal-header {
            display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 7px;
          }
          .agy-modal-brand, .agy-modal-actions { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
          .agy-modal-nav {
            display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; justify-self: start;
            background: #101721; border: 1px solid rgba(255,255,255,.1); border-radius: 8px;
          }
          .agy-modal-nav button {
            border: 0; border-radius: 5px; min-height: 29px; padding: 4px 8px; cursor: pointer;
            background: transparent; color: #c0c9d3; font: 12px/1.3 system-ui, "Microsoft YaHei", sans-serif; white-space: nowrap;
          }
          .agy-modal-nav button:hover { background: #263243; }
          .agy-modal-nav button[aria-pressed=true] { background: #3b3026; color: #f3d4ad; font-weight: 640; }
          .agy-modal-nav button:focus-visible { outline: 2px solid #a6d6f4; outline-offset: 1px; }
          .agy-sw-workspace { display: grid; grid-template-columns: minmax(0, 1fr) minmax(258px, 34%); grid-template-rows: max-content 1fr; grid-template-areas: "current controls" "library controls"; align-items: start; gap: 12px; }
          #agy-sw-current { grid-area: current; display: grid; grid-template-columns: minmax(116px, 45%) minmax(0, 1fr); align-items: center; gap: 12px; padding: 12px; }
          #agy-sw-preview { position: relative; min-width: 0; aspect-ratio: 16 / 10; border: 1px solid var(--we-border); border-radius: 7px; background-color: #0d141e; overflow: hidden; }
          #agy-sw-preview::before { content: ""; position: absolute; inset: 0; background: var(--agy-sw-preview-shade, transparent); pointer-events: none; }
          #agy-sw-image { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; }
          #agy-sw-preview > .we-meta { position: absolute; z-index: 1; inset: auto 5px 5px auto; padding: 2px 5px; border-radius: 4px; color: #d9e1ed; background: #141d29; }
          #agy-sw-preview.aw-over { outline: 2px solid var(--we-accent); outline-offset: 2px; }
          .agy-sw-settings { display: grid; min-width: 0; gap: 6px; }
          .agy-sw-settings h2 { overflow-wrap: anywhere; }
          .agy-sw-settings .we-actions { margin-top: 2px; }
          #agy-sw-status, #agy-sw-progress { grid-column: 1 / -1; width: 100%; }
          #agy-sw-library { grid-area: library; display: grid; gap: 9px; padding: 12px; }
          #agy-sw-library .we-pane-head { justify-content: space-between; }
          .agy-sw-toolbar { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
          #agy-sw-filter { display: flex; gap: 3px; flex-wrap: wrap; }
          #agy-sw-filter .we-button { min-height: 29px; border-color: transparent; padding: 3px 8px; background: transparent; color: var(--we-muted); }
          #agy-sw-filter .we-button[aria-pressed=true] { border-color: #6f5740; background: #3b3026; color: #f7d4a9; }
          #agy-sw-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 124px), 1fr)); gap: 8px; }
          #agy-sw-grid .we-card-shell { position: relative; overflow: hidden; }
          #agy-sw-grid .agy-sw-card { display: grid; width: 100%; text-align: left; border: 0; padding: 0; background: transparent; color: inherit; font: inherit; }
          #agy-sw-grid .agy-we-card-thumb { aspect-ratio: 3 / 2; }
          #agy-sw-grid .we-card-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 7px 8px; }
          #agy-sw-grid .agy-we-check-slot { top: 5px; left: 5px; right: auto; }
          #agy-sw-grid [aria-busy=true] .agy-we-check-slot { background: #18212e; }
          #agy-sw-grid :focus-visible { outline-offset: -2px; }
          .agy-sw-favorite { position: absolute; top: 5px; right: 5px; min-width: 29px; min-height: 28px; border: 1px solid #6c7684; border-radius: 6px; background: #17212e; color: #ecf1f7; font: 17px/1 system-ui; }
          .agy-sw-favorite[aria-pressed=true] { color: #f6cb87; border-color: #c79252; }
          .agy-sw-card .agy-we-card-thumb { background-image: linear-gradient(135deg, #202c3b, #151d29); }
          #agy-sw-pages { display: flex; justify-content: space-between; align-items: center; gap: 5px; }
          #agy-sw-empty { border: 1px dashed var(--we-border); border-radius: 7px; padding: 12px; }
          #agy-sw-controls { grid-area: controls; display: grid; gap: 10px; align-self: start; min-width: 0; }
          #agy-sw-controls .we-surface { display: grid; gap: 8px; padding: 12px; }
          #agy-sw-controls .we-pane-head { justify-content: space-between; }
          #agy-sw-layout-reset { min-height: 26px; font-size: 11px; padding-block: 2px; }
          .agy-sw-layout-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
          .agy-sw-layout-grid button { display: grid; justify-items: center; align-content: center; gap: 3px; min-height: 45px; padding: 3px; border: 1px solid var(--we-border); border-radius: 6px; background: #131b27; color: var(--we-muted); font: 11px/1.2 system-ui, "Microsoft YaHei", sans-serif; }
          .agy-sw-layout-grid button[aria-pressed=true], .agy-sw-point-grid button[aria-pressed=true] { color: #f6d7b3; border-color: #b58d5c; background: #3b3026; }
          .agy-sw-layout-art { position: relative; display: block; width: 26px; height: 15px; overflow: hidden; border: 1px solid currentColor; border-radius: 3px; }
          .agy-sw-layout-art::before { content: ""; position: absolute; inset: var(--sw-art, 2px); border-radius: 1px; background: currentColor; opacity: .75; }
          [data-sw-layout=cover] { --sw-art: 1px -3px; }
          [data-sw-layout=contain] { --sw-art: 2px 5px; }
          [data-sw-layout=fit] { --sw-art: 3px 7px; }
          [data-sw-layout=stretch] { --sw-art: 0; }
          [data-sw-layout=center] { --sw-art: 4px 9px; }
          [data-sw-layout=tile] .agy-sw-layout-art::before { inset: 1px; background: repeating-conic-gradient(currentColor 0% 25%, transparent 0% 50%) 0 0 / 8px 8px; }
          .agy-sw-placement { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px; padding: 6px 0; }
          .agy-sw-point-grid { display: grid; grid-template-columns: repeat(3, 24px); gap: 2px; }
          .agy-sw-point-grid button { min-height: 23px; color: #b6c2d0; border: 1px solid var(--we-border); border-radius: 3px; background: #131b27; padding: 0; }
          #agy-sw-controls .we-field { max-width: 60%; }
          #agy-sw-controls .we-lbl { min-width: 0; }
          #agy-sw-controls .we-rng-wrap { min-width: 0; }
          #agy-sw-controls .we-rng-wrap input { min-width: 35px; }
          @container (max-width: 655px) {
            .agy-sw-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; grid-template-areas: "current" "library" "controls"; }
            #agy-sw-controls { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); align-items: start; }
          }
          @container (max-width: 375px) {
            #agy-view-static { padding: 10px; }
            #agy-sw-current { grid-template-columns: minmax(0, 1fr); }
            #agy-sw-preview { max-height: 145px; }
            #agy-sw-grid { grid-template-columns: repeat(2, minmax(0,1fr)); }
          }
          #agy-we-local-tools { display: grid; gap: 7px; padding-top: 6px; }
          #agy-we-local-tools .aw-row { display: flex; flex-wrap: wrap; gap: 6px; }
          #agy-we-local-tools select[data-key=media] { flex: 1 1 125px; }
          #agy-we-performance label { justify-content: flex-start; }
          #agy-we-performance select { min-height: 30px; padding-inline: 6px; }
          #agy-theme-scroll-container {
            background: #111823; color: #f2f4f7; color-scheme: dark;
            font: 13px/1.45 system-ui, "Microsoft YaHei", sans-serif; padding: 16px;
          }
          #agy-theme-scroll-container .agy-studio-section {
            min-width: 0; border: 1px solid #394759; border-radius: 12px; background: #18212e;
            padding: 13px; margin-bottom: 12px;
          }
          #agy-theme-scroll-container :is(h2,h3) { margin: 0 0 8px; color: #f2f4f7; font-weight: 650; }
          #agy-theme-scroll-container h2 { font-size: 15px; }
          #agy-theme-scroll-container h3 { font-size: 13px; }
          #agy-theme-scroll-container .agy-studio-heading { color: #eed1ae; cursor: pointer; font-weight: 620; }
          #agy-theme-scroll-container details[open] > summary { margin-bottom: 12px; }
          #agy-theme-scroll-container .agy-studio-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 218px), 1fr)); gap: 8px; }
          #agy-theme-scroll-container .agy-studio-group + .agy-studio-group { margin-top: 14px; }
          #agy-theme-scroll-container .agy-studio-action {
            border: 1px solid #455569; border-radius: 7px; min-height: 32px; padding: 4px 9px;
            background: #222d3b; color: inherit; font: inherit; cursor: pointer;
          }
          #agy-theme-scroll-container .agy-studio-action:hover { background: #314053; }
          #agy-import-text { background: #131b27; color: #f2f4f7; border: 1px solid #455569; border-radius: 7px; padding: 6px 8px; }
          #agy-studio-workshop-host .agy-workshop { padding: 13px; margin-bottom: 12px; background: #18212e; border-color: #394759; }
          #agy-studio-workshop-host .aw-head { padding-bottom: 8px; }
          #agy-studio-workshop-host .aw-grid { margin-top: 10px; }
          #agy-studio-workshop-host .aw-presets { margin-top: 10px; padding-top: 8px; }
          @container (min-width: 620px) {
            #agy-studio-workshop-host .aw-grid > .aw-group {
              grid-template-columns: minmax(175px, 1fr) minmax(175px, auto); column-gap: 14px; align-content: center;
            }
            #agy-studio-workshop-host .aw-sample { grid-row: span 2; }
          }
          #agy-theme-scroll-container :is(.agy-preset-card, .agy-bubble-card, .agy-input-card) {
            min-width: 0; border: 1px solid #455569; border-radius: 8px; background: #202b39;
            color: inherit; font: inherit; text-align: left; cursor: pointer;
          }
          #agy-theme-scroll-container :is(.agy-preset-card, .agy-bubble-card, .agy-input-card)[aria-pressed=true] { border-color: #ecc28e; }
          #agy-theme-scroll-container :is(button,summary,input,select,textarea):focus-visible { outline: 2px solid #a6d6f4; outline-offset: 2px; }
          @container (max-width: 615px) {
            #agy-custom-theme-modal-header { grid-template-columns: minmax(0,1fr) auto; }
            .agy-modal-nav { grid-row: 2; grid-column: 1 / -1; justify-self: stretch; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
            .agy-modal-nav button { padding-inline: 2px; }
          }
          #agy-modal-resize-grip {
            position: absolute;
            right: 2px;
            bottom: 2px;
            width: 18px;
            height: 18px;
            cursor: nwse-resize;
            z-index: 5;
            display: flex;
            align-items: flex-end;
            justify-content: flex-end;
            padding: 3px;
            color: rgba(255, 255, 255, 0.55);
            user-select: none;
          }
          #agy-modal-resize-grip:hover { color: rgba(255, 255, 255, 0.95); }
        </style>
        <div id="agy-custom-theme-modal-dialog" role="dialog" aria-label="主题工作室" tabindex="-1" style="position: fixed; left: ${initLeft}px; top: ${initTop}px; width: ${initW}px; height: ${initH}px; box-sizing: border-box; min-width: min(280px, calc(100vw - 24px)); min-height: 48px; max-width: calc(100vw - 24px); max-height: calc(100vh - 44px); pointer-events: auto; -webkit-app-region: no-drag; background: rgba(16, 12, 11, 0.94); border: 1.2px solid rgba(212, 148, 106, 0.35); border-radius: 14px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.82), 0 0 32px rgba(224, 142, 85, 0.25); font-family: system-ui, -apple-system, sans-serif;">
          <div id="agy-custom-theme-modal-header" title="按住此处可拖动面板位置，拖动右下角手柄可任意缩放大小" style="flex-shrink: 0; align-items: center; padding: 8px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); background: #101827; cursor: move; user-select: none; -webkit-app-region: no-drag;">
            <div class="agy-modal-brand">
              <span style="font-size: 13px; color: #a1a1aa; cursor: move; flex-shrink: 0;">⋮⋮</span>
              <span style="font-size: 13.5px; font-weight: 600; color: #f4f4f5; white-space: nowrap; flex-shrink: 0;">主题工作室</span>
            </div>
            <nav class="agy-modal-nav" aria-label="工作室导航">
              <button id="agy-tab-static-btn" type="button" aria-controls="agy-view-static" aria-pressed="false">静态壁纸</button>
              <button id="agy-tab-we-btn" type="button" aria-controls="agy-view-we" aria-pressed="false">动态壁纸</button>
              <button id="agy-tab-studio-btn" type="button" aria-controls="agy-theme-scroll-container" aria-pressed="true">界面设置</button>
              <button id="agy-tab-typo-btn" type="button" aria-controls="agy-view-typo" aria-pressed="false">字体排版</button>
            </nav>
            <div class="agy-modal-actions">
              <button id="agy-modal-collapse-btn" type="button" title="收起/展开面板，方便直接看后面 Antigravity 实时效果" style="padding: 4px 8px; border-radius: 7px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.16); color: #f4f4f5; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;">👁 收起</button>
              <button id="agy-kill-restore-btn" type="button" title="立即恢复 Antigravity 原始界面，并在本次会话停止主题引擎" style="padding: 4px 8px; border-radius: 7px; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.45); color: #fcd34d; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;">⚡ 恢复原版</button>
              <button id="agy-theme-modal-close-btn" type="button" title="关闭面板 (ESC)" style="background: rgba(239, 68, 68, 0.22); border: 1px solid rgba(239, 68, 68, 0.55); color: #fecaca; cursor: pointer; width: 28px; height: 28px; border-radius: 7px; font-size: 15px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all 0.15s ease;">✕</button>
            </div>
          </div>
          <div id="agy-theme-modal-body" style="flex: 1; min-height: 0; overflow-y: auto;"></div>
          <div id="agy-modal-resize-grip" title="按住此处拖拽缩放窗口大小"><svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M9 1L1 9M9 5L5 9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></div>
        </div>
      `;

      document.body.appendChild(backdrop);

      const dialog = backdrop.querySelector('#agy-custom-theme-modal-dialog');
      const header = backdrop.querySelector('#agy-custom-theme-modal-header');
      const bodyEl = backdrop.querySelector('#agy-theme-modal-body');
      const collapseBtn = backdrop.querySelector('#agy-modal-collapse-btn');
      const resizeGrip = backdrop.querySelector('#agy-modal-resize-grip');
      const listenerOpts = window.__AGY_SCROLL_AC__ ? { signal: window.__AGY_SCROLL_AC__.signal } : undefined;

      let dragging = false;
      let dragOffX = 0;
      let dragOffY = 0;
      let dialogWidth = 0;
      let resizing = false;
      let resizeStartX = 0;
      let resizeStartY = 0;
      let resizeStartW = 0;
      let resizeStartH = 0;
      if (header && dialog) {
        header.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          if (e.target.closest('button, input, select, textarea, a, label')) return;
          const rect = dialog.getBoundingClientRect();
          dragging = true;
          dialogWidth = rect.width;
          dragOffX = e.clientX - rect.left;
          dragOffY = e.clientY - rect.top;
          e.preventDefault();
        });
        const updateDrag = oncePerFrame(e => {
          const maxLeft = Math.max(0, window.innerWidth - 120);
          const maxTop = Math.max(36, window.innerHeight - 48);
          const nextLeft = Math.max(-dialogWidth + 120, Math.min(maxLeft, e.clientX - dragOffX));
          const nextTop = Math.max(36, Math.min(maxTop, e.clientY - dragOffY));
          dialog.style.left = Math.round(nextLeft) + 'px';
          dialog.style.top = Math.round(nextTop) + 'px';
        });
        window.addEventListener('mousemove', e => { if (dragging) updateDrag(e); }, listenerOpts);
        window.addEventListener('mouseup', () => {
          dragging = false;
        }, listenerOpts);
      }
      if (resizeGrip && dialog) {
        resizeGrip.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          const rect = dialog.getBoundingClientRect();
          resizing = true;
          resizeStartX = e.clientX;
          resizeStartY = e.clientY;
          resizeStartW = rect.width;
          resizeStartH = rect.height;
          e.preventDefault();
          e.stopPropagation();
        });
        const updateResize = oncePerFrame(e => {
          const rect = dialog.getBoundingClientRect();
          const maxW = Math.max(280, window.innerWidth - rect.left - 12);
          const maxH = Math.max(180, window.innerHeight - rect.top - 12);
          const nextW = Math.max(280, Math.min(maxW, Math.round(resizeStartW + (e.clientX - resizeStartX))));
          const nextH = Math.max(180, Math.min(maxH, Math.round(resizeStartH + (e.clientY - resizeStartY))));
          dialog.style.width = nextW + 'px';
          dialog.style.height = nextH + 'px';
          savedHeight = dialog.style.height;
        });
        window.addEventListener('mousemove', e => { if (resizing) updateResize(e); }, listenerOpts);
        window.addEventListener('mouseup', () => {
          resizing = false;
        }, listenerOpts);
      }

      let isCollapsed = false;
      let savedHeight = initH + 'px';
      if (collapseBtn && dialog && bodyEl) {
        collapseBtn.addEventListener('click', () => {
          isCollapsed = !isCollapsed;
          if (isCollapsed) {
            savedHeight = dialog.style.height || (dialog.getBoundingClientRect().height + 'px');
            bodyEl.style.display = 'none';
            dialog.style.height = 'auto';
            if (resizeGrip) resizeGrip.style.display = 'none';
            collapseBtn.textContent = '👁 展开';
          } else {
            bodyEl.style.display = 'block';
            dialog.style.height = savedHeight;
            if (resizeGrip) resizeGrip.style.display = 'flex';
            collapseBtn.textContent = '👁 收起';
          }
        });
      }

      function closePanel() {
        backdrop.style.display = 'none';
        panelVersion++;
        disposePanel?.(true);
        disposePanel = null;
        if (backdrop.previousFocus?.isConnected) backdrop.previousFocus.focus({ preventScroll: true });
      }
      backdrop.querySelector('#agy-theme-modal-close-btn').addEventListener('click', closePanel);
      const killRestoreBtn = backdrop.querySelector('#agy-kill-restore-btn');
      if (killRestoreBtn) {
        killRestoreBtn.addEventListener('click', () => {
          agyFetchJson(`/api/theme/kill?mode=session`).catch(() => {});
          removeCustomTheme();
        });
      }
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && backdrop.style.display !== 'none' && !backdrop.querySelector('dialog[open]')) {
          closePanel();
        }
      }, listenerOpts);
    }

    const body = backdrop.querySelector('#agy-theme-modal-body');
    if (!body.hasChildNodes() || backdrop.style.display === 'none') backdrop.previousFocus = document.activeElement;
    backdrop.style.display = 'block';
    renderThemePanels(body);
    backdrop.querySelector('#agy-custom-theme-modal-dialog').focus({ preventScroll: true });
  }

  function renderThemePanels(container) {
    if (!container || stopped) return;
    disposePanel?.();
    const version = ++panelVersion;
    const currentPanel = () => !stopped && version === panelVersion && container.isConnected;
    window.__AGY_WE_CARD_OBSERVER__?.disconnect();
    const st = getState();
    const mainTheme = withPalette(THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY], st.palette);
    const effUserAv = st.userAvatar === 'none' ? '' : (st.userAvatar || mainTheme.userAvatar || '');
    const effAgentAv = st.agentAvatar === 'none' ? '' : (st.agentAvatar || mainTheme.agentAvatar || '');

    container.innerHTML = `
      <section id="agy-view-static" class="agy-wallpaper-view" aria-label="静态壁纸设置" style="display: none;">
        <div class="agy-sw-workspace">
          <div id="agy-sw-current" class="we-surface">
            <div id="agy-sw-preview" class="agy-sw-drop">
              <span class="we-meta">拖入图片</span>
              <img id="agy-sw-image" alt="静态壁纸预览" hidden>
            </div>
            <div class="agy-sw-settings">
              <p class="we-current-label">静态壁纸预览 <span id="agy-sw-state"></span></p>
              <h2 id="agy-sw-title"></h2>
              <p id="agy-sw-resolution" class="we-meta" hidden></p>
              <div class="we-actions">
                <button id="agy-sw-pick" class="we-button we-primary" type="button">选择图片</button>
                <input id="agy-sw-file" type="file" accept="image/*" aria-label="选择静态壁纸文件" hidden>
                <button id="agy-sw-toggle" class="we-button" type="button"></button>
              </div>
            </div>
            <progress id="agy-sw-progress" aria-label="图片导入进度" max="100" value="0" hidden></progress>
            <p id="agy-sw-status" class="we-message" role="status" hidden></p>
          </div>
          <section id="agy-sw-library" class="we-surface" aria-labelledby="agy-sw-library-title">
            <div class="we-pane-head">
              <h2 id="agy-sw-library-title">壁纸图库</h2>
              <div class="we-actions">
                <button id="agy-sw-folder-refresh" class="we-button" type="button" hidden>刷新</button>
                <button id="agy-sw-folder-pick" class="we-button" type="button">选择文件夹</button>
              </div>
            </div>
            <p id="agy-sw-folder-status" class="we-message" role="status"></p>
            <div id="agy-sw-filter" role="group" aria-label="图片来源">
              <button class="we-button" type="button" data-sw-filter="all" aria-pressed="true">全部</button>
              <button class="we-button" type="button" data-sw-filter="folder" aria-pressed="false">文件夹</button>
              <button class="we-button" type="button" data-sw-filter="import" aria-pressed="false">已导入</button>
              <button class="we-button" type="button" data-sw-filter="favorites" aria-pressed="false">收藏</button>
              <button class="we-button" type="button" data-sw-filter="theme" aria-pressed="false">内置</button>
            </div>
            <div class="agy-sw-toolbar">
              <input id="agy-sw-search" type="search" class="we-field" aria-label="搜索静态壁纸" placeholder="找图片">
              <select id="agy-sw-sort" class="we-field" aria-label="静态壁纸排序">
                <option value="default">默认顺序</option><option value="asc">名称升序</option><option value="desc">名称降序</option>
              </select>
            </div>
            <div id="agy-sw-grid"></div>
            <p id="agy-sw-empty" class="we-message" hidden></p>
            <div id="agy-sw-pages" hidden>
              <button id="agy-sw-page-prev" class="we-button" type="button">上一页</button>
              <output id="agy-sw-page-number" class="we-meta" aria-live="polite"></output>
              <button id="agy-sw-page-next" class="we-button" type="button">下一页</button>
            </div>
          </section>
          <div id="agy-sw-controls">
            <section class="we-surface" aria-labelledby="agy-sw-layout-title">
              <div class="we-pane-head">
                <h2 id="agy-sw-layout-title">画面布局</h2>
                <button id="agy-sw-layout-reset" class="we-button" type="button">重置取景</button>
              </div>
              <div id="agy-sw-layout" class="agy-sw-layout-grid" role="group" aria-label="铺放方式">
                ${Object.entries(STATIC_LAYOUTS).map(([value, [label,,description,shortLabel]]) => `
                  <button type="button" data-sw-layout="${value}" aria-label="${label}" title="${description}" aria-pressed="false">
                    <span class="agy-sw-layout-art" aria-hidden="true"></span><span>${shortLabel || label}</span>
                  </button>`).join('')}
              </div>
              <div id="agy-sw-placement" class="agy-sw-placement">
                <span class="we-lbl">取景位置</span>
                <div class="agy-sw-point-grid" role="group" aria-label="取景位置">
                  ${STATIC_POSITIONS.map(([position, label]) => `<button type="button" data-sw-position="${position}" title="${label}" aria-label="${label}" aria-pressed="false">•</button>`).join('')}
                </div>
              </div>
              <label class="we-row" id="agy-sw-zoom">
                <span class="we-lbl">取景缩放</span>
                <span class="we-rng-wrap">
                  <input id="agy-sw-scale" type="range" aria-label="取景缩放" min="100" max="200" step="5">
                  <output id="agy-sw-scale-value" class="we-num"></output>
                </span>
              </label>
              <label class="we-row">
                <span class="we-lbl">背景暗度</span>
                <span class="we-rng-wrap">
                  <input id="agy-dim-slider" aria-label="背景暗度" type="range" min="15" max="92" value="${st.dimming}">
                  <span id="agy-dim-val" class="we-num">${st.dimming}%</span>
                </span>
              </label>
              <p id="agy-sw-layout-status" class="we-message" role="status" hidden></p>
            </section>
            <section id="agy-sw-rotation" class="we-surface" aria-labelledby="agy-sw-rotation-title">
              <h2 id="agy-sw-rotation-title">壁纸轮换</h2>
              <label class="we-row">
                <span class="we-lbl">图片来源</span>
                <select id="agy-sw-playlist" class="we-field" aria-label="轮换来源"><option value="folder">当前文件夹</option><option value="favorites">收藏夹</option></select>
              </label>
              <div class="we-actions">
                <button id="agy-sw-prev" class="we-button" type="button">上一张</button>
                <button id="agy-sw-next" class="we-button" type="button">下一张</button>
                <button id="agy-sw-random" class="we-button" type="button">随机一张</button>
              </div>
              <label class="we-row">
                <span class="we-lbl">定时轮换</span>
                <select id="agy-sw-interval" class="we-field" aria-label="定时轮换">
                  ${ROTATION_INTERVALS.map(interval=>`<option value="${interval}">${interval ? interval+' 分钟' : '关闭'}</option>`).join('')}
                </select>
              </label>
              <label class="we-row">
                <span class="we-lbl">轮换顺序</span>
                <select id="agy-sw-order" class="we-field" aria-label="轮换顺序">
                  <option value="random">随机</option><option value="sequence">顺序</option>
                </select>
              </label>
              <p id="agy-sw-rotation-state" class="we-message" role="status"></p>
              <button id="agy-sw-rotation-action" class="we-button" type="button"></button>
            </section>
          </div>
        </div>
      </section>

      <div id="agy-view-we" class="agy-wallpaper-view" style="display: none;">
        <section id="agy-we-current" class="we-surface" aria-labelledby="agy-we-now-title">
          <div id="agy-we-current-cover" class="agy-we-card-thumb" hidden>
            <span class="we-thumb-symbol" aria-hidden="true">▷</span>
            <img alt="" hidden>
          </div>
          <div class="we-current-info">
            <p class="we-current-label">当前壁纸 <span id="agy-we-now-state"></span></p>
            <h2 id="agy-we-now-title">静态壁纸</h2>
            <p id="agy-we-now-meta" class="we-meta" hidden></p>
          </div>
          <div class="we-actions">
            <button id="agy-we-off-btn" class="we-button" type="button" hidden>切回静态</button>
            <button id="agy-we-import-btn" class="we-button we-primary" type="button">导入视频</button>
            <input id="agy-we-file" aria-label="选择本地视频" type="file" accept="video/mp4,video/webm,.mp4,.webm" hidden>
          </div>
        </section>
        <p id="agy-we-media-error" role="status" hidden></p>
        <progress id="agy-we-import-progress" aria-label="视频导入进度" max="100" value="0" hidden></progress>
        <p id="agy-we-import-status" class="we-message" role="status" hidden></p>
        <p id="agy-we-delete-status" class="we-message" role="status" hidden></p>
        <dialog id="agy-we-delete-confirm" aria-labelledby="agy-we-delete-title" aria-describedby="agy-we-delete-copy">
          <form method="dialog">
            <h2 id="agy-we-delete-title">删除本地视频</h2>
            <p id="agy-we-delete-name" style="overflow-wrap:anywhere;"></p>
            <p id="agy-we-delete-copy" class="we-message"></p>
            <div class="we-actions">
              <button class="we-button" value="cancel" autofocus>取消</button>
              <button class="we-button we-danger" value="delete">删除副本</button>
            </div>
          </form>
        </dialog>

        <div id="agy-we-browser">
          <section class="we-surface we-pane" aria-labelledby="agy-we-playback-title">
            <div class="we-pane-head">
              <h2 id="agy-we-playback-title">播放与画面</h2>
              <div id="agy-we-performance"></div>
            </div>
            <label class="we-row">
              <span class="we-lbl">背景暗度</span>
              <span class="we-rng-wrap">
                <input id="agy-we-dim-slider" aria-label="背景暗度" type="range" min="15" max="92" value="${st.dimming}">
                <span id="agy-we-dim-val" class="we-num">${st.dimming}%</span>
              </span>
            </label>
            <div class="we-toggles">
              <label class="we-row" title="窗口失去焦点时暂停视频，降低显卡占用">
                <input id="agy-we-pause-blur" class="we-chk" type="checkbox" ${st.livePauseBlur ? 'checked' : ''}>
                <span class="we-lbl">失焦暂停</span>
              </label>
              <label class="we-row">
                <input id="agy-we-audio" class="we-chk" type="checkbox" ${st.liveAudio ? 'checked' : ''}>
                <span class="we-lbl">播放原声</span>
              </label>
            </div>
            <div id="agy-we-inspector" hidden></div>
          </section>

          <section class="we-surface we-pane" aria-labelledby="agy-we-library-title">
            <div class="we-pane-head">
              <h2 id="agy-we-library-title">壁纸库</h2>
              <button id="agy-we-refresh-btn" class="we-button" type="button" title="重新读取本地视频和创意工坊">刷新</button>
            </div>
            <div id="agy-we-query" class="we-search-tools">
              <input id="agy-we-search" class="we-field" type="search" aria-label="搜索壁纸" placeholder="搜索壁纸">
              <select id="agy-we-sort" class="we-field" aria-label="壁纸排序">
                <option value="default">默认排序</option>
                <option value="title">按名称</option>
              </select>
            </div>
            <div id="agy-we-cat-bar" role="group" aria-label="壁纸分类" hidden>
              <button type="button" class="agy-we-cat-pill we-button" data-cat="all" aria-pressed="true">全部</button>
              <button type="button" class="agy-we-cat-pill we-button" data-cat="local" aria-pressed="false">本地</button>
              <button type="button" class="agy-we-cat-pill we-button" data-cat="video" aria-pressed="false">视频</button>
              <button type="button" class="agy-we-cat-pill we-button" data-cat="scene" aria-pressed="false">场景</button>
              <button type="button" class="agy-we-cat-pill we-button" data-cat="web" aria-pressed="false">网页</button>
            </div>
            <p id="agy-we-status" class="we-message" role="status" hidden></p>
            <div id="agy-we-grid"></div>
            <details id="agy-we-local-library" class="we-advanced" hidden>
              <summary>最近与收藏</summary>
              <div id="agy-we-local-tools"></div>
              <p id="agy-we-local-status" class="we-message" role="status" hidden></p>
            </details>
          </section>
        </div>
      </div>

      <div id="agy-view-typo" style="display: none; padding: 20px 26px 36px 26px; max-width: 820px; margin: 0 auto; overflow-y: auto; height: 100%; box-sizing: border-box; color: #f4f4f5;">
        <div id="agy-typo-host" style="border: 1px solid ${mainTheme.borderColor}; background: ${mainTheme.cardBg || 'rgba(22, 16, 14, 0.78)'}; border-radius: 12px; padding: 18px 20px;"></div>
      </div>

      <div id="agy-theme-scroll-container" style="display: none; min-height: 100%; box-sizing: border-box;">
        <section class="agy-studio-section" aria-labelledby="agy-studio-theme-title">
          <h2 id="agy-studio-theme-title">界面主题</h2>
          <div class="agy-studio-grid">
            ${THEME_KEYS.map(name => {
              const th = THEMES[name];
              return `
                <button type="button" class="agy-preset-card" data-name="${escapeHtml(name)}" aria-pressed="${name === st.themeName}" style="display:grid;gap:8px;padding:9px;">
                  <span aria-hidden="true" style="display:grid;grid-template-columns:1.2fr 1fr 1fr;height:34px;overflow:hidden;border-radius:4px;">
                    <span style="background:${th.sidebarBg || th.bg || '#1c2837'}"></span>
                    <span style="background:${th.primary || '#ecc28e'}"></span>
                    <span style="background:${th.secondary || th.primary || '#7f93aa'}"></span>
                  </span>
                  <span style="display:flex;gap:8px;justify-content:space-between;align-items:center;">
                    <span>${escapeHtml(name)}</span>
                    <span class="agy-card-check-slot" aria-hidden="true">${name === st.themeName ? CHECK_SVG : ''}</span>
                  </span>
                </button>`;
            }).join('')}
          </div>
        </section>

        <div id="agy-studio-workshop-host"></div>

        <section class="agy-studio-section" aria-labelledby="agy-studio-chat-title">
          <h2 id="agy-studio-chat-title">对话样式</h2>
          <div class="agy-studio-group">
            <h3>用户气泡</h3>
          <div class="agy-studio-grid">
            ${THEME_KEYS.map(name => {
              const th = THEMES[name];
              const isSelected = name === st.bubbleName;
              const stickerTop = th.isOrnament ? Math.round((th.stickerTop || 0) * 0.85) : Math.round((th.stickerTop || 0) * 0.74);
              const stickerW = Math.round((th.stickerW || 0) * 0.78);
              const stickerH = th.isOrnament ? Math.round((th.stickerH || 0) * 0.8) : Math.round((th.stickerH || 0) * 0.78);
              return `
                <button type="button" class="agy-bubble-card" data-name="${escapeHtml(name)}" aria-pressed="${isSelected}" style="padding: 14px 12px; display:flex; flex-direction:column; gap: 8px;">
                  <div style="display: flex; justify-content: center; align-items: center; width: 100%; margin-top: 6px; margin-bottom: 10px;">
                    <div style="position: relative; width: min(100%, 192px); height: 46px; padding: 1.2px; border-radius: ${th.isScroll ? '6px' : '12px'}; background: ${th.frameBg}; box-shadow: 0 4px 14px rgba(0,0,0,0.45), 0 0 10px ${th.glow};">
                      <div style="position: relative; width: 100%; height: 100%; background: ${th.bg}; border: ${th.innerBorder || '1px solid ' + th.borderColor}; border-radius: ${th.isScroll ? '4px' : '11px'}; display: flex; align-items: center; padding: 0 16px;">
                        ${th.sticker ? `<div style="position: absolute; top: ${stickerTop}px; right: 8px; width: ${stickerW}px; height: ${stickerH}px; background-image: url('${th.sticker}'); background-size: contain; background-position: ${th.isOrnament ? 'center' : 'bottom center'}; background-repeat: no-repeat; pointer-events: none;"></div>` : ''}
                        <span style="font-size: 13.5px; font-weight: 500; color: ${th.textColor};">你好 ✨</span>
                      </div>
                    </div>
                  </div>
                  <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 13.5px; font-weight: 500; color: #e4e4e7;">${name}</span>
                    <div class="agy-card-check-slot">${isSelected ? CHECK_SVG : ''}</div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
          <div class="agy-studio-group">
            <h3>输入框</h3>
          <div class="agy-studio-grid">
            ${Object.entries(INPUT_STYLES).map(([key, item]) => {
              const isSelected = key === st.inputStyle;
              const activeBubbleTh = THEMES[st.bubbleName] || mainTheme;
              const previewStickerStyle = activeBubbleTh.isOrnament
                ? 'top: -12px; right: 10px; width: 72px; height: 22px; background-position: center;'
                : 'top: -22px; right: 10px; width: 32px; height: 28px; background-position: bottom center;';
              const previewInnerBg = key === 'glass'
                ? (activeBubbleTh.inputGlassBg || 'rgba(20, 15, 13, 0.45)')
                : (activeBubbleTh.inputCardBg || 'rgba(26, 18, 15, 0.92)');
              return `
                <button type="button" class="agy-input-card" data-style="${key}" aria-pressed="${isSelected}" style="padding: 12px; display:grid; gap: 10px;">
                  <div class="agy-input-preview-outer" style="position: relative; margin-top: 8px; padding: 1.5px; border-radius: 10px; background: ${key === 'double_gold' ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' : activeBubbleTh.frameBg};">
                    <div class="agy-input-preview-sticker" style="position: absolute; ${previewStickerStyle} background-image: url('${activeBubbleTh.sticker || ''}'); background-size: contain; background-repeat: no-repeat; display: ${key !== 'minimal' && activeBubbleTh.sticker ? 'block' : 'none'}; pointer-events: none;"></div>
                    <div class="agy-input-preview-inner" style="background: ${previewInnerBg}; border-radius: 9px; padding: 8px 12px; font-size: 12px; color: #a1a1aa; display: flex; justify-content: space-between; align-items: center;">
                      <span>输入任何问题，@ 引用上下文...</span>
                      <span class="agy-input-preview-turbo" style="color: ${activeBubbleTh.primary}; font-size: 11px;">发送 →</span>
                    </div>
                  </div>
                  <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                      <div style="font-size: 13.5px; font-weight: 500; color: #e4e4e7;">${item.label}</div>
                      <div style="font-size: 11.5px; color: #a1a1aa;">${item.desc}</div>
                    </div>
                    <div class="agy-card-check-slot">${isSelected ? CHECK_SVG : ''}</div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
        </section>

        <details class="agy-studio-section">
          <summary class="agy-studio-heading">头像与毛玻璃</summary>
          <div class="agy-studio-group" style="display:grid;gap:10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
            <div>
              <div style="font-size: 14px; font-weight: 600; color: #f4f4f5; margin-bottom: 2px;">聊天头像</div>
            </div>
            <div style="display: flex; align-items: center; gap: 16px; flex-wrap: wrap;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <div id="agy-user-av-preview" style="width: 30px; height: 30px; border-radius: ${st.avatarRadius}%; border: 1.5px solid ${mainTheme.primary}; background: rgba(255,255,255,0.06) ${effUserAv ? `url('${effUserAv}') center/cover no-repeat` : ''}; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #a1a1aa;">${effUserAv ? '' : 'U'}</div>
                <label style="padding: 4px 10px; border-radius: 7px; background: rgba(255, 255, 255, 0.08); border: 1px solid ${mainTheme.borderColor}; color: #f4f4f5; font-size: 12px; cursor: pointer; white-space: nowrap;">
                  用户头像
                  <input id="agy-user-av-upload" type="file" accept="image/*" hidden />
                </label>
                <button id="agy-user-av-clear" type="button" style="padding: 4px 8px; border-radius: 7px; background: transparent; border: 1px solid rgba(255, 255, 255, 0.14); color: #a1a1aa; font-size: 11.5px; cursor: pointer;">关闭</button>
              </div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <div id="agy-agent-av-preview" style="width: 30px; height: 30px; border-radius: ${st.avatarRadius}%; border: 1.5px solid ${mainTheme.secondary || mainTheme.primary}; background: rgba(255,255,255,0.06) ${effAgentAv ? `url('${effAgentAv}') center/cover no-repeat` : ''}; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #a1a1aa;">${effAgentAv ? '' : 'AI'}</div>
                <label style="padding: 4px 10px; border-radius: 7px; background: rgba(255, 255, 255, 0.08); border: 1px solid ${mainTheme.borderColor}; color: #f4f4f5; font-size: 12px; cursor: pointer; white-space: nowrap;">
                  AI 头像
                  <input id="agy-agent-av-upload" type="file" accept="image/*" hidden />
                </label>
                <button id="agy-agent-av-clear" type="button" style="padding: 4px 8px; border-radius: 7px; background: transparent; border: 1px solid rgba(255, 255, 255, 0.14); color: #a1a1aa; font-size: 11.5px; cursor: pointer;">关闭</button>
              </div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 20px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.07);">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a1a1aa;">
              尺寸
              <input id="agy-av-size" type="range" min="22" max="52" value="${st.avatarSize}" style="width: 100px; cursor: pointer; accent-color: ${mainTheme.primary}; height: 5px;" />
              <span id="agy-av-size-val" style="min-width: 34px;">${st.avatarSize}px</span>
            </label>
            <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a1a1aa;">
              圆角
              <input id="agy-av-rad" type="range" min="0" max="50" value="${st.avatarRadius}" style="width: 100px; cursor: pointer; accent-color: ${mainTheme.primary}; height: 5px;" />
              <span id="agy-av-rad-val" style="min-width: 34px;">${st.avatarRadius}%</span>
            </label>
          </div>
        </div>
          <label class="agy-studio-group" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px;">
            毛玻璃模糊
            <input id="agy-blur-slider" type="range" min="0" max="16" value="${st.glassBlur}" style="width:110px;accent-color:#ecc28e;">
            <span id="agy-blur-val">${st.glassBlur}px</span>
          </label>
        </details>

        <details class="agy-studio-section">
          <summary class="agy-studio-heading">完整备份与恢复</summary>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button id="agy-export-btn" class="agy-studio-action" type="button">复制完整配置</button>
            <button id="agy-import-toggle" class="agy-studio-action" type="button">粘贴完整配置</button>
            <button id="agy-reset-btn" class="agy-studio-action" type="button" title="还原界面主题、聊天装饰和毛玻璃的默认设置">还原界面外观</button>
          </div>
          <div id="agy-import-box" style="display:none;flex-direction:column;gap:8px;margin-top:8px;">
            <textarea id="agy-import-text" rows="4" aria-label="完整配置 JSON" placeholder="粘贴完整配置 JSON" style="width:100%;box-sizing:border-box;resize:vertical;"></textarea>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <button id="agy-import-apply" class="agy-studio-action" type="button">应用完整配置</button>
              <span id="agy-import-msg" role="status" style="font-size:12px;color:#f0b5b2;"></span>
            </div>
          </div>
        </details>
      </div>
    `;

    function updateInputPreviews(bName) {
      const activeTh = THEMES[bName] || THEMES[DEFAULT_THEME_KEY];
      container.querySelectorAll('.agy-input-card').forEach(card => {
        const key = card.dataset.style;
        const outer = card.querySelector('.agy-input-preview-outer');
        if (outer) {
          outer.style.background = key === 'double_gold'
            ? 'linear-gradient(135deg, #f59e0b, #fbbf24)'
            : activeTh.frameBg;
        }
        const inner = card.querySelector('.agy-input-preview-inner');
        if (inner) {
          inner.style.background = key === 'glass'
            ? (activeTh.inputGlassBg || 'rgba(20, 15, 13, 0.45)')
            : (activeTh.inputCardBg || 'rgba(26, 18, 15, 0.92)');
        }
        const sticker = card.querySelector('.agy-input-preview-sticker');
        if (sticker) {
          if (key !== 'minimal' && activeTh.sticker) {
            sticker.style.display = 'block';
            sticker.style.backgroundImage = `url('${activeTh.sticker}')`;
            if (activeTh.isOrnament) {
              sticker.style.top = '-12px';
              sticker.style.width = '72px';
              sticker.style.height = '22px';
              sticker.style.backgroundPosition = 'center';
            } else {
              sticker.style.top = '-22px';
              sticker.style.width = '32px';
              sticker.style.height = '28px';
              sticker.style.backgroundPosition = 'bottom center';
            }
          } else {
            sticker.style.display = 'none';
          }
        }
        const turbo = card.querySelector('.agy-input-preview-turbo');
        if (turbo) {
          turbo.style.color = activeTh.primary;
        }
      });
    }

    const viewStatic = container.querySelector('#agy-view-static');
    const tabs = [
      ['static', viewStatic, 'flex'],
      ['we', container.querySelector('#agy-view-we'), 'flex'],
      ['studio', container.querySelector('#agy-theme-scroll-container'), 'block'],
      ['typo', container.querySelector('#agy-view-typo'), 'block']
    ].map(([name, view, display]) => ({ name, view, display, button: document.getElementById(`agy-tab-${name}-btn`) }));

    function switchModalTab(tab) {
      commitSliders();
      for (const { name, view, display, button } of tabs) {
        view.style.display = name === tab ? display : 'none';
        button.setAttribute('aria-pressed', String(name === tab));
      }
      container.scrollTop = 0;
      if (tab === 'static') {
        renderStaticWallpaper();
        if (!folderRequested) void loadStaticFolder();
        if (!importsRequested) void loadStaticImports();
      }
      if (tab === 'typo') workshopPanel?.loadSystemFonts();
      if (tab === 'we') {
        renderWeOverview();
        renderWeInspector();
        if (!weListRequested) loadWeList();
      }
    }
    for (const { name, button } of tabs) button.onclick = () => switchModalTab(name);

    const staticImage = container.querySelector('#agy-sw-image');
    const staticPreview = container.querySelector('#agy-sw-preview');
    const staticTitle = container.querySelector('#agy-sw-title');
    const staticState = container.querySelector('#agy-sw-state');
    const staticResolution = container.querySelector('#agy-sw-resolution');
    const staticToggle = container.querySelector('#agy-sw-toggle');
    const staticFile = container.querySelector('#agy-sw-file');
    const layoutButtons = container.querySelectorAll('[data-sw-layout]');
    const positionButtons = container.querySelectorAll('[data-sw-position]');
    const zoomRow = container.querySelector('#agy-sw-zoom');
    const zoomInput = container.querySelector('#agy-sw-scale');
    const zoomValue = container.querySelector('#agy-sw-scale-value');
    const layoutReset = container.querySelector('#agy-sw-layout-reset');
    const layoutStatus = container.querySelector('#agy-sw-layout-status');
    const placement = container.querySelector('#agy-sw-placement');
    const folderPick = container.querySelector('#agy-sw-folder-pick');
    const folderRefresh = container.querySelector('#agy-sw-folder-refresh');
    const folderStatus = container.querySelector('#agy-sw-folder-status');
    const staticGrid = container.querySelector('#agy-sw-grid');
    const staticEmpty = container.querySelector('#agy-sw-empty');
    const staticFilters = container.querySelectorAll('[data-sw-filter]');
    const staticSearch = container.querySelector('#agy-sw-search');
    const staticSort = container.querySelector('#agy-sw-sort');
    const staticPages = container.querySelector('#agy-sw-pages');
    const pageNumber = container.querySelector('#agy-sw-page-number');
    const previousPage = container.querySelector('#agy-sw-page-prev');
    const nextPage = container.querySelector('#agy-sw-page-next');
    const rotationPlaylist = container.querySelector('#agy-sw-playlist');
    const rotationInterval = container.querySelector('#agy-sw-interval');
    const rotationOrder = container.querySelector('#agy-sw-order');
    const rotationStatus = container.querySelector('#agy-sw-rotation-state');
    const rotationAction = container.querySelector('#agy-sw-rotation-action');
    const rotationButtons = [
      [container.querySelector('#agy-sw-prev'), -1],
      [container.querySelector('#agy-sw-next'), 1],
      [container.querySelector('#agy-sw-random'), 'random']
    ];
    const themeImages = staticThemeItems();
    const imageCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    let folderRequested = false;
    let importsRequested = false;
    let folderBusy = false;
    let folderPicking = false;
    let folderLoad = 0;
    let folderResult;
    let folderImages = [];
    let importedImages = [];
    let importError = false;
    let folderMessage = '';
    let staticFilter = 'all';
    let staticPage = 0;
    let staticSelection = 0;
    let loadingImageId = '';
    let failedImageId = '';
    let rotationMessage = '';
    let renderedGallery = '';
    let visibleImages = [];

    function playlistItems(st) {
      if (st.staticPlaylist === 'folder') return folderImages;
      const images = new Map([...folderImages, ...importedImages, ...themeImages].map(image => [image.id, image]));
      return st.staticFavorites.map(id => images.get(id)).filter(Boolean);
    }

    function renderRotation(st) {
      const items = playlistItems(st);
      const id = staticEntryId(st);
      const isStatic = st.wpEnabled && !st.liveWp && !nativePreview;
      const isInPlaylist = isStatic && items.some(image => image.id === id);
      const ready = items.length >= 2;
      const running = ready && isInPlaylist && st.staticInterval > 0;
      rotationPlaylist.value = st.staticPlaylist;
      rotationInterval.value = String(st.staticInterval);
      rotationOrder.value = st.staticOrder;
      for (const [button] of rotationButtons) button.disabled = !items.length || (isInPlaylist && items.length < 2);
      rotationAction.disabled = st.staticPlaylist === 'folder' && folderPicking;
      rotationAction.classList.toggle('we-primary', ready && !running);
      if (!ready) {
        const favorites = st.staticPlaylist === 'favorites';
        rotationStatus.textContent = favorites ? '收藏至少两张图片即可轮换。' :
          folderResult?.name ? '当前文件夹需要至少两张可用图片。' : '选择图片文件夹，或将两张图片加星后把来源改为收藏夹。';
        rotationAction.textContent = favorites ? '去收藏图片' : '选择轮换文件夹';
      } else {
        rotationStatus.textContent = running ? '正在轮换 · 每 ' + st.staticInterval + ' 分钟切换一张' :
          '已就绪 · ' + items.length + ' 张可轮换图片';
        rotationAction.textContent = running ? '停止轮换' : st.staticInterval ? '开始轮换' : '开始轮换（每 5 分钟）';
      }
      if (rotationMessage) rotationStatus.textContent = rotationMessage;
    }

    function renderStaticGallery(st) {
      const favorites = new Set(st.staticFavorites);
      let images = [...folderImages, ...importedImages, ...themeImages];
      if (staticFilter === 'folder') images = folderImages;
      if (staticFilter === 'import') images = importedImages;
      if (staticFilter === 'theme') images = themeImages;
      if (staticFilter === 'favorites') images = images.filter(image => favorites.has(image.id));
      const query = staticSearch.value.trim().toLocaleLowerCase();
      if (query) images = images.filter(image => image.title.toLocaleLowerCase().includes(query));
      const order = staticSort.value;
      if (order !== 'default') images = [...images].sort((a,b) =>
        (order === 'desc' ? -1 : 1) * imageCollator.compare(a.title, b.title));
      const pages = Math.max(1, Math.ceil(images.length / STATIC_PAGE_SIZE));
      staticPage = Math.min(staticPage, pages - 1);
      visibleImages = images.slice(staticPage * STATIC_PAGE_SIZE, (staticPage + 1) * STATIC_PAGE_SIZE);
      for (const filter of staticFilters) filter.setAttribute('aria-pressed', String(filter.dataset.swFilter === staticFilter));
      staticPages.hidden = pages === 1;
      previousPage.disabled = staticPage === 0;
      nextPage.disabled = staticPage === pages - 1;
      pageNumber.value = [staticPage + 1, pages].join(' / ') + ' · ' + images.length + ' 张';
      staticEmpty.hidden = visibleImages.length !== 0;
      if (!staticEmpty.hidden) {
        staticEmpty.textContent = query ? '没有找到匹配的图片。' : {
          favorites: '点图片右上角的星标，就能在这里找到它。',
          folder: '从本机选择一个图片文件夹。',
          import: importError ? '暂时无法读取已导入的图片，可以刷新重试。' : '用「选择图片」或拖入图片添加壁纸。',
          theme: '此版本没有内置静态壁纸。'
        }[staticFilter] || '添加一张图片就可以开始。';
      }
      const signature = JSON.stringify(visibleImages);
      if (signature !== renderedGallery) {
        renderedGallery = signature;
        staticGrid.innerHTML = visibleImages.map(image => {
          const title = escapeHtml(image.title);
          const id = escapeHtml(image.id);
          const src = staticItemUrl(image);
          return `<article class="we-card-shell">
            <button type="button" class="agy-sw-card" data-sw-image="${id}" aria-label="${title}" aria-pressed="false" title="${title}">
              <span class="agy-we-card-thumb">
                ${src ? `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}
                <span class="agy-we-check-slot" aria-hidden="true"></span>
              </span>
              <span class="we-card-title">${title}</span>
            </button>
            <button type="button" class="agy-sw-favorite" data-sw-favorite="${id}" data-sw-title="${title}"></button>
          </article>`;
        }).join('');
      }
      const currentId = staticEntryId(st);
      const inUse = st.wpEnabled && !st.liveWp && !nativePreview;
      for (const button of staticGrid.querySelectorAll('[data-sw-image]')) {
        const active = button.dataset.swImage === currentId;
        const pending = button.dataset.swImage === loadingImageId;
        const failed = button.dataset.swImage === failedImageId;
        button.setAttribute('aria-pressed', String(active));
        button.setAttribute('aria-busy', String(pending));
        button.querySelector('.agy-we-check-slot').textContent =
          pending ? '读取中' : failed ? '读取失败' : active ? (inUse ? '使用中' : '已选') : '';
      }
      for (const star of staticGrid.querySelectorAll('[data-sw-favorite]')) {
        const favorited = favorites.has(star.dataset.swFavorite);
        const title = star.dataset.swTitle;
        star.setAttribute('aria-pressed', String(favorited));
        star.setAttribute('aria-label', (favorited ? '取消收藏 ' : '收藏 ') + title);
        star.title = favorited ? '取消收藏' : '收藏';
        star.textContent = favorited ? '★' : '☆';
      }
    }

    function renderFolderStatus() {
      folderRefresh.hidden = !folderResult?.name && !importError;
      if (folderBusy) return;
      if (folderMessage) folderStatus.textContent = folderMessage;
      else if (folderResult?.unavailable) folderStatus.textContent = '找不到这个文件夹，可以重新选择。';
      else if (!folderResult?.name) folderStatus.textContent = '选择一个文件夹即可切换其中的图片。';
      else folderStatus.textContent = folderResult.name + ' · ' + folderImages.length + ' 张' +
        (folderResult.limited ? '（已达到显示上限）' : '');
    }

    async function loadStaticFolder(pick = false, refresh = false) {
      if (folderBusy && (!pick || folderPicking)) return;
      const request = ++folderLoad;
      folderRequested = true;
      folderBusy = folderRefresh.disabled = true;
      folderPicking = folderPick.disabled = pick;
      folderMessage = '';
      rotationMessage = pick ? '等待选择文件夹…' : '';
      folderStatus.textContent = pick ? '请选择壁纸文件夹…' : '正在读取文件夹…';
      renderRotation(getState());
      try {
        const result = pick
          ? await agyFetchJson('/api/theme/static/pick-folder', null, 190000)
          : await agyFetchJson('/api/theme/static/folder' + (refresh ? '?refresh=1' : ''));
        if (request !== folderLoad) return;
        if (result?.canceled) return;
        if (result?.empty) { folderMessage = '所选文件夹没有可用图片。'; return; }
        folderImages = readStaticImages(result, FOLDER_IMAGE_ID);
        folderResult = result;
        if (pick && folderImages.length && !stopped) {
          staticFilter = 'folder';
          staticPage = 0;
          staticSearch.value = '';
          folderStatus.textContent = '正在打开文件夹里的图片…';
          rotationMessage = '正在读取轮换图片…';
          renderRotation(getState());
          const saved = folderImages.find(image => image.id === getState().staticWallpaper?.id);
          const first = saved && await canReadStaticImage(saved) ? saved : await nextReadableStaticImage(folderImages, '', 1);
          if (!first) folderMessage = '所选文件夹的图片暂时无法打开。';
          else if (currentPanel() && viewStatic.style.display !== 'none') useStaticWallpaper({ ...staticItemPatch(first), staticPlaylist: 'folder' });
        }
      } catch {
        if (request !== folderLoad) return;
        folderMessage = pick ? '无法打开文件夹选择器，请重试。' : '无法读取壁纸文件夹，请重试。';
        if (!folderResult) folderRequested = false;
      } finally {
        if (request === folderLoad) {
          folderBusy = folderPicking = false;
          rotationMessage = pick ? folderMessage : '';
          if (currentPanel()) {
            folderPick.disabled = folderRefresh.disabled = false;
            renderStaticWallpaper();
          }
        }
      }
    }

    function rememberImportedImage(images, item) {
      return STILL_IMAGE_ID.test(item?.id) && !images.some(image => image.id === item.id)
        ? [item, ...images] : images;
    }

    async function loadStaticImports() {
      importsRequested = true;
      try {
        const images = readStaticImages(await agyFetchJson('/api/theme/static/import/list'), STILL_IMAGE_ID);
        importedImages = rememberImportedImage(images, getState().staticWallpaper);
        importError = false;
      } catch { importError = true; }
      if (currentPanel()) renderStaticWallpaper();
    }

    function renderStaticPreview(st) {
      if (!staticImage.naturalWidth || staticImage.hidden) {
        staticPreview.style.removeProperty('background-image');
        return;
      }
      staticPreview.style.backgroundImage = 'url("' + staticImage.src + '")';
      staticPreview.style.backgroundPosition = st.staticPosition;
      staticPreview.style.backgroundRepeat = st.staticLayout === 'tile' ? 'repeat' : 'no-repeat';
      const shell = document.querySelector('.agy-shell');
      if (shell?.clientWidth && shell.clientHeight) staticPreview.style.aspectRatio = shell.clientWidth + ' / ' + shell.clientHeight;
      if (staticNeedsPixels(st)) {
        const width = staticPreview.clientWidth;
        const height = staticPreview.clientHeight;
        const previewDensity = (window.devicePixelRatio || 1) * (shell?.clientWidth || width) / width;
        staticPreview.style.backgroundSize = wallpaperPixelSize(st, staticImage.naturalWidth, staticImage.naturalHeight,
          width, height, previewDensity) || 'contain';
      } else staticPreview.style.backgroundSize = STATIC_LAYOUTS[st.staticLayout][1];
    }

    function setStaticPreviewDimming(dimming) {
      const theme = THEMES[getState().themeName] || THEMES[DEFAULT_THEME_KEY];
      const color = theme.overlayRgb || '10, 7, 6';
      const alpha = overlayOpacity(theme, dimming);
      const top = theme.clearBackdrop ? alpha : alpha * 0.85;
      staticPreview.style.setProperty('--agy-sw-preview-shade',
        'linear-gradient(rgba(' + color + ', ' + top + '), rgba(' + color + ', ' + alpha + '))');
    }

    function renderStaticWallpaper() {
      const st = getState();
      const { customWp, wpEnabled, liveWp, staticWallpaper } = st;
      const source = staticWallpaperUrl(st);
      const usingStatic = Boolean(source && wpEnabled && !liveWp && !nativePreview);
      staticTitle.textContent = source ? (staticWallpaper?.title || (customWp ? '本地图片' : staticEntryId(st).slice(6))) : '请选择一张图片';
      staticState.textContent = !source ? '' : nativePreview ? '原生对比中' :
        !wpEnabled ? '已隐藏' : liveWp ? '当前使用动态壁纸' : '使用中';
      staticToggle.textContent = usingStatic ? '隐藏壁纸' : '使用静态壁纸';
      staticToggle.disabled = !source;
      layoutStatus.hidden = usingStatic || !source;
      layoutStatus.textContent = '铺放和取景会显示在静态预览中。点「使用静态壁纸」应用到主界面。';
      for (const button of layoutButtons) button.setAttribute('aria-pressed', String(st.staticLayout === button.dataset.swLayout));
      for (const button of positionButtons) button.setAttribute('aria-pressed', String(st.staticPosition === button.dataset.swPosition));
      zoomRow.hidden = st.staticLayout !== 'cover';
      placement.hidden = st.staticLayout === 'stretch';
      zoomInput.value = st.staticScale;
      zoomValue.value = st.staticScale + '%';
      layoutReset.disabled = st.staticLayout === 'cover' && st.staticScale === 100 && st.staticPosition === STATIC_CENTER;
      if (source && staticImage.getAttribute('src') !== source) {
        staticResolution.hidden = true;
        staticImage.hidden = false;
        staticPreview.style.removeProperty('background-image');
        staticImage.src = source;
      } else if (!source) {
        staticResolution.hidden = true;
        staticImage.hidden = true;
        staticImage.removeAttribute('src');
      }
      importedImages = rememberImportedImage(importedImages, staticWallpaper);
      setStaticPreviewDimming(st.dimming);
      renderStaticPreview(st);
      renderFolderStatus();
      renderStaticGallery(st);
      renderRotation(st);
    }

    function useStaticWallpaper(patch = {}) {
      applyTheme({ ...patch, wpEnabled: true, liveWp: null });
      if (nativePreview) setNativePreview(false);
      if (currentPanel()) renderStaticWallpaper();
    }

    staticImage.addEventListener('load', () => {
      staticResolution.hidden = false;
      const { staticWallpaper, customWp } = getState();
      const type = staticWallpaper ? ' · 原图' : customWp ? ' · 旧版导入' : '';
      staticResolution.textContent = staticImage.naturalWidth + ' × ' + staticImage.naturalHeight + type;
      renderStaticPreview(getState());
    });
    staticImage.addEventListener('error', () => {
      staticImage.hidden = true;
      staticResolution.hidden = false;
      staticResolution.textContent = '图片无法读取';
      renderStaticPreview(getState());
    });
    const staticObserver = typeof ResizeObserver !== 'undefined' && new ResizeObserver(() => {
      if (currentPanel() && viewStatic.style.display !== 'none') renderStaticPreview(getState());
    });
    staticObserver?.observe?.(staticPreview);
    container.querySelector('#agy-sw-pick').onclick = () => staticFile.click();
    staticToggle.onclick = () => {
      if (getState().wpEnabled && !getState().liveWp && !nativePreview) applyTheme({ wpEnabled: false });
      else useStaticWallpaper();
    };
    for (const button of layoutButtons) button.onclick = () => applyTheme({ staticLayout: button.dataset.swLayout });
    for (const button of positionButtons) button.onclick = () => applyTheme({ staticPosition: button.dataset.swPosition });
    zoomInput.oninput = () => {
      zoomValue.value = zoomInput.value + '%';
      renderStaticPreview({ ...getState(), staticScale: Number(zoomInput.value) });
    };
    zoomInput.onchange = () => applyTheme({ staticScale: Number(zoomInput.value) });
    layoutReset.onclick = () => applyTheme({ staticLayout: 'cover', staticPosition: STATIC_CENTER, staticScale: 100 });
    folderPick.onclick = () => void loadStaticFolder(true);
    folderRefresh.onclick = () => { void loadStaticFolder(false, true); void loadStaticImports(); };
    for (const filter of staticFilters) filter.onclick = () => {
      staticFilter = filter.dataset.swFilter;
      staticPage = 0;
      renderStaticGallery(getState());
    };
    staticSearch.oninput = staticSort.onchange = () => { staticPage = 0; renderStaticGallery(getState()); };
    previousPage.onclick = () => { staticPage--; renderStaticGallery(getState()); };
    nextPage.onclick = () => { staticPage++; renderStaticGallery(getState()); };
    staticGrid.addEventListener('error', event => {
      const img = event.target;
      if (img.tagName === 'IMG') img.hidden = true;
    }, true);
    staticGrid.onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      const { swImage, swFavorite } = button.dataset;
      if (swFavorite) {
        const favorites = getState().staticFavorites;
        if (favorites.length >= 512 && !favorites.includes(swFavorite)) {
          folderMessage = '收藏夹已满，取消一项收藏后再添加。';
          renderFolderStatus();
          return;
        }
        const next = favorites.includes(swFavorite) ? favorites.filter(id => id !== swFavorite) : [...favorites, swFavorite];
        applyTheme({ staticFavorites: next });
      } else if (swImage) {
        const image = visibleImages.find(item => item.id === swImage);
        if (image) void selectStaticImage(async () => await canReadStaticImage(image) ? image : null, { imageId: image.id });
      }
    };

    async function selectStaticImage(findImage, { imageId = '', rotation = false, patch = {} } = {}) {
      const attempt = ++staticSelection;
      loadingImageId = imageId;
      failedImageId = '';
      rotationMessage = rotation ? '正在读取轮换图片…' : '';
      renderStaticGallery(getState());
      renderRotation(getState());
      let image;
      try { image = await findImage(() => attempt === staticSelection && currentPanel()); } catch {}
      if (attempt !== staticSelection || !currentPanel() || stopped) return;
      loadingImageId = '';
      if (image && viewStatic.style.display !== 'none') {
        rotationMessage = '';
        folderMessage = '';
        useStaticWallpaper({ ...staticItemPatch(image), ...patch });
      } else {
        failedImageId = image ? '' : imageId;
        if (rotation && !image) rotationMessage = '找不到能打开的图片，可以刷新图库或更换轮换来源。';
        renderStaticGallery(getState());
        renderRotation(getState());
      }
    }
    for (const [button, direction] of rotationButtons) {
      button.onclick = () => {
        const st = getState();
        const id = st.wpEnabled && !st.liveWp && !nativePreview ? staticEntryId(st) : '';
        void selectStaticImage(current => nextReadableStaticImage(playlistItems(st), id, direction, current), { rotation: true });
      };
    }
    rotationAction.onclick = () => {
      const st = getState();
      const items = playlistItems(st);
      if (items.length < 2) {
        if (st.staticPlaylist === 'folder') void loadStaticFolder(true);
        else {
          staticFilter = 'all';
          staticPage = 0;
          staticSearch.value = '';
          renderStaticGallery(st);
          staticSearch.focus();
          container.querySelector('#agy-sw-library').scrollIntoView({ block: 'start' });
        }
        return;
      }
      const id = staticEntryId(st);
      const active = st.wpEnabled && !st.liveWp && !nativePreview && items.some(image => image.id === id);
      rotationMessage = '';
      if (active) {
        applyTheme({ staticInterval: st.staticInterval ? 0 : 5 });
      } else {
        updateRotation({ staticInterval: st.staticInterval || 5 });
      }
    };
    function resetSelectionFeedback() {
      staticSelection++;
      loadingImageId = '';
      rotationMessage = '';
    }
    function updateRotation(patch) {
      resetSelectionFeedback();
      const st = { ...getState(), ...patch };
      const items = playlistItems(st);
      const active = st.wpEnabled && !st.liveWp && !nativePreview && items.some(image => image.id === staticEntryId(st));
      if (st.staticInterval && items.length >= 2 && !active) {
        const find = current => nextReadableStaticImage(items, '', st.staticOrder === 'random' ? 'random' : 1, current);
        void selectStaticImage(find, { rotation: true, patch });
      } else applyTheme(patch);
    }
    rotationPlaylist.onchange = () => updateRotation({ staticPlaylist: rotationPlaylist.value });
    rotationInterval.onchange = () => updateRotation({ staticInterval: Number(rotationInterval.value) });
    rotationOrder.onchange = () => applyTheme({ staticOrder: rotationOrder.value });

    const slider = container.querySelector('#agy-dim-slider');
    const valLabel = container.querySelector('#agy-dim-val');
    const weDimSlider = container.querySelector('#agy-we-dim-slider');
    const weDimVal = container.querySelector('#agy-we-dim-val');
    let pendingSliders = {};
    const previewSliders = oncePerFrame(() => {
      if (!currentPanel() || nativePreview) return;
      const shell = document.querySelector('.agy-shell');
      if (!shell || !Object.keys(pendingSliders).length) return;
      const st = getState();
      const theme = THEMES[st.themeName] || THEMES[DEFAULT_THEME_KEY];
      const alpha = overlayOpacity(theme, pendingSliders.dimming ?? st.dimming);
      shell.style.setProperty('--agy-overlay-alpha', String(alpha));
      shell.style.setProperty('--agy-overlay-top', String(alpha * 0.85));
      shell.style.setProperty('--agy-preview-glass', 'none');
      shell.style.setProperty('--agy-preview-filter', 'blur(' + (pendingSliders.glassBlur ?? st.glassBlur) + 'px)');
    });
    function commitSliders() {
      if (!Object.keys(pendingSliders).length) return;
      const patch = pendingSliders;
      pendingSliders = {};
      applyTheme(patch);
    }
    function setDimmingControls(v) {
      if (slider) slider.value = v;
      if (valLabel) valLabel.textContent = v + '%';
      if (weDimSlider) weDimSlider.value = v;
      if (weDimVal) weDimVal.textContent = v + '%';
      if (viewStatic.style.display !== 'none') setStaticPreviewDimming(v);
    }
    function onDimInput(v) {
      setDimmingControls(v);
      pendingSliders.dimming = v;
      previewSliders();
    }
    if (slider) slider.addEventListener('input', (e) => onDimInput(parseInt(e.target.value, 10)));
    if (weDimSlider) weDimSlider.addEventListener('input', (e) => onDimInput(parseInt(e.target.value, 10)));

    const userAvUpload = container.querySelector('#agy-user-av-upload');
    const userAvPreview = container.querySelector('#agy-user-av-preview');
    const userAvClear = container.querySelector('#agy-user-av-clear');
    const agentAvUpload = container.querySelector('#agy-agent-av-upload');
    const agentAvPreview = container.querySelector('#agy-agent-av-preview');
    const agentAvClear = container.querySelector('#agy-agent-av-clear');

    function syncAvPreview(el, url, fallbackText) {
      if (!el) return;
      if (url) {
        el.style.backgroundImage = `url("${url}")`;
        el.style.backgroundSize = 'cover';
        el.style.backgroundPosition = 'center';
        el.textContent = '';
      } else {
        el.style.backgroundImage = 'none';
        el.textContent = fallbackText;
      }
    }

    if (userAvUpload) {
      userAvUpload.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        compressAvatarFile(file, (dataUrl) => {
          if (!currentPanel()) return;
          applyTheme({ userAvatar: dataUrl });
          syncAvPreview(userAvPreview, dataUrl, 'U');
        });
      });
    }
    if (userAvClear) {
      userAvClear.addEventListener('click', () => {
        applyTheme({ userAvatar: 'none' });
        syncAvPreview(userAvPreview, '', 'U');
      });
    }
    if (agentAvUpload) {
      agentAvUpload.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        compressAvatarFile(file, (dataUrl) => {
          if (!currentPanel()) return;
          applyTheme({ agentAvatar: dataUrl });
          syncAvPreview(agentAvPreview, dataUrl, 'AI');
        });
      });
    }
    if (agentAvClear) {
      agentAvClear.addEventListener('click', () => {
        applyTheme({ agentAvatar: 'none' });
        syncAvPreview(agentAvPreview, '', 'AI');
      });
    }

    const blurSlider = container.querySelector('#agy-blur-slider');
    const blurLabel = container.querySelector('#agy-blur-val');
    if (blurSlider) {
      blurSlider.addEventListener('input', (e) => {
        const v = parseInt(e.target.value, 10);
        if (blurLabel) blurLabel.textContent = v + 'px';
        pendingSliders.glassBlur = v;
        previewSliders();
      });
    }

    [slider, weDimSlider, blurSlider].forEach(control => {
      control?.addEventListener('change', commitSliders);
      control?.addEventListener('blur', commitSliders);
    });

    const avSizeSlider = container.querySelector('#agy-av-size');
    const avSizeVal = container.querySelector('#agy-av-size-val');
    if (avSizeSlider) {
      avSizeSlider.addEventListener('input', (e) => {
        const v = parseInt(e.target.value, 10);
        if (avSizeVal) avSizeVal.textContent = v + 'px';
        applyTheme({ avatarSize: v });
      });
    }

    const avRadSlider = container.querySelector('#agy-av-rad');
    const avRadVal = container.querySelector('#agy-av-rad-val');
    if (avRadSlider) {
      avRadSlider.addEventListener('input', (e) => {
        const v = parseInt(e.target.value, 10);
        if (avRadVal) avRadVal.textContent = v + '%';
        if (userAvPreview) userAvPreview.style.borderRadius = v + '%';
        if (agentAvPreview) agentAvPreview.style.borderRadius = v + '%';
        applyTheme({ avatarRadius: v });
      });
    }

    const exportBtn = container.querySelector('#agy-export-btn');
    const importToggle = container.querySelector('#agy-import-toggle');
    const importBox = container.querySelector('#agy-import-box');
    const importText = container.querySelector('#agy-import-text');
    const importApply = container.querySelector('#agy-import-apply');
    const importMsg = container.querySelector('#agy-import-msg');

    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const json = JSON.stringify(getState(), null, 2);
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(json).then(() => {
            exportBtn.textContent = '已复制';
            later(() => { exportBtn.textContent = '复制完整配置'; }, 1500);
          }).catch(() => {
            if (importBox && importText) {
              importBox.style.display = 'flex';
              importText.value = json;
              importText.select();
            }
          });
        } else if (importBox && importText) {
          importBox.style.display = 'flex';
          importText.value = json;
          importText.select();
        }
      });
    }
    if (importToggle && importBox) {
      importToggle.addEventListener('click', () => {
        importBox.style.display = importBox.style.display === 'none' ? 'flex' : 'none';
        if (importMsg) importMsg.textContent = '';
      });
    }
    if (importApply && importText) {
      importApply.addEventListener('click', () => {
        try {
          const parsed = JSON.parse(importText.value.trim());
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('配置必须是 JSON 对象');
          }
          const allowed = {};
          const keys = Object.keys(stateKeys);
          keys.forEach((k) => {
            if (parsed[k] !== undefined) allowed[k] = parsed[k];
          });
          applyTheme(allowed);
          renderThemePanels(container);
        } catch (err) {
          if (importMsg) importMsg.textContent = 'JSON 格式错误：' + err.message;
        }
      });
    }

    container.querySelector('#agy-reset-btn').addEventListener('click', () => {
      applyTheme({
        themeName: DEFAULT_THEME_KEY,
        bubbleName: DEFAULT_THEME_KEY,
        inputStyle: 'sync',
        userAvatar: '',
        agentAvatar: '',
        glassBlur: 3,
        avatarSize: 32,
        avatarRadius: 50,
        palette: null
      });
      renderThemePanels(container);
    });

    const weGrid = container.querySelector('#agy-we-grid');
    const weInspector = container.querySelector('#agy-we-inspector');
    const weStatus = container.querySelector('#agy-we-status');
    const weQuery = container.querySelector('#agy-we-query');
    const weSearch = container.querySelector('#agy-we-search');
    const weSort = container.querySelector('#agy-we-sort');
    const weRefreshBtn = container.querySelector('#agy-we-refresh-btn');
    const weImportInput = container.querySelector('#agy-we-file');
    const weOffBtn = container.querySelector('#agy-we-off-btn');
    const wePauseBlurToggle = container.querySelector('#agy-we-pause-blur');
    const weAudioToggle = container.querySelector('#agy-we-audio');
    const weCatPills = container.querySelectorAll('.agy-we-cat-pill');
    const weCats = container.querySelector('#agy-we-cat-bar');
    const weNowTitle = container.querySelector('#agy-we-now-title');
    const weNowState = container.querySelector('#agy-we-now-state');
    const weNowMeta = container.querySelector('#agy-we-now-meta');
    const weNowCover = container.querySelector('#agy-we-current-cover');
    const weNowImage = weNowCover.querySelector('img');
    const weDeleteDialog = container.querySelector('#agy-we-delete-confirm');
    const weDeleteStatus = container.querySelector('#agy-we-delete-status');
    const weDeletedIds = new Set();
    const weDeletingIds = new Set();
    const weCoverJobs = new Set();
    const weCoverIntake = new AbortController();
    let weCoverQueue = Promise.resolve();
    let weDeleteItem;
    let weWorkshopItems = [];
    let weLocalItems = [];
    let weAllItems = [];
    let weItemsById = new Map();
    let weActiveCat = 'all';
    let weListRequested = false;
    let weListLoading = false;
    let weListIssue = '';
    let weListVersion = 0;
    let weSearchTimer;
    let weResults = [];
    let weRendered = 0;
    const weCards = new Map();

    function isLocalVideo(id) {
      return /^import-[a-f\d]{32}$/.test(id);
    }

    function weTypeLabel(item) {
      if (String(item.category).startsWith('scene')) return '场景';
      return item.type === 'web' ? '网页' : item.type === 'video' ? '视频' : '图片';
    }

    function weSourceLabel(item) {
      return isLocalVideo(item.id) ? '本地视频' : `创意工坊 · ${weTypeLabel(item)}`;
    }

    function wePreviewUrl(item) {
      return (item?.previewFile && buildMediaUrl(item.id, item.previewFile)) || localVideoPoster(item);
    }

    function renderWeOverview() {
      const { liveWp, wpEnabled, performanceMode } = getState();
      const item = liveWp && { ...liveWp, ...weItemsById.get(liveWp.id) };
      weNowTitle.textContent = liveWp?.title || (wpEnabled ? '静态壁纸' : '壁纸已关闭');
      weNowTitle.title = liveWp?.title || '';
      weNowState.textContent = !liveWp ? '' : nativePreview ? '原生对比中' :
        !wpEnabled ? '壁纸已关闭' : performanceMode === 'static' ? '仅显示封面' : '使用中';
      const size = item && (item.sizeMb || (Number.isFinite(item.size) && `${Number((item.size / 1048576).toFixed(1))} MB`));
      weNowMeta.textContent = item ? [weSourceLabel(item), item.resolution, size, item.author].filter(Boolean).join(' · ') : '';
      weNowMeta.hidden = !item;
      const preview = wePreviewUrl(item);
      weNowCover.hidden = !item;
      weNowImage.hidden = !preview;
      if (preview) {
        if (weNowImage.getAttribute('src') !== preview) weNowImage.src = preview;
      } else {
        weNowImage.removeAttribute('src');
      }
      weOffBtn.hidden = !liveWp;
    }

    function renderWeInspector() {
      if (!weInspector) return;
      const curLive = getState().liveWp;
      weInspector.hidden = !curLive?.id;
      if (!curLive || !curLive.id) {
        weInspector.replaceChildren();
        weInspector.removeAttribute('data-wallpaper-id');
        return;
      }

      const advancedOpen = weInspector.dataset.wallpaperId === curLive.id && weInspector.querySelector('details')?.open;
      weInspector.dataset.wallpaperId = curLive.id;
      const catalogItem = { ...curLive, ...weItemsById.get(curLive.id) };
      const customProps = Array.isArray(catalogItem.customProps) ? catalogItem.customProps : [];
      const savedWe = (catalogItem.savedWeProps && typeof catalogItem.savedWeProps === 'object') ? catalogItem.savedWeProps : {};
      const cfg = (curLive.settings && typeof curLive.settings === 'object') ? curLive.settings : {};

      const audioRecording = cfg.audioRecording !== undefined
        ? Boolean(cfg.audioRecording)
        : (savedWe.audioprocessing !== undefined ? Boolean(savedWe.audioprocessing) : Boolean(catalogItem.supportsAudio));
      const schemeColor = cfg.schemeColor || catalogItem.schemeColor || '#19191d';
      const volume = cfg.volume !== undefined ? Number(cfg.volume) : 0;
      const speed = cfg.speed !== undefined ? Number(cfg.speed) : 100;
      const mouseParallax = cfg.mouseParallax === true;
      const fit = cfg.fit || 'cover';
      const posX = cfg.posX !== undefined ? Number(cfg.posX) : 50;
      const posY = cfg.posY !== undefined ? Number(cfg.posY) : 50;
      const flip = Boolean(cfg.flip);
      const imageFilter = cfg.imageFilter || 'none';
      const showColor = Boolean(cfg.showColor);
      const brs = cfg.brightness !== undefined ? Number(cfg.brightness) : 100;
      const con = cfg.contrast !== undefined ? Number(cfg.contrast) : 100;
      const sat = cfg.saturate !== undefined ? Number(cfg.saturate) : 100;
      const hue = cfg.hue !== undefined ? Number(cfg.hue) : 0;
      const customValues = (cfg.customValues && typeof cfg.customValues === 'object') ? cfg.customValues : {};

      const steamItem = /^\d{1,24}$/.test(catalogItem.id);
      const isFav = Boolean(storageJson('agy_we_favs_v1', {})?.[catalogItem.id]);

      weInspector.innerHTML = `
        <div class="we-inspector-top">
          ${catalogItem.type === 'video' ? `
          <div class="we-row">
            <span class="we-lbl"><span>播放速度</span></span>
            <div class="we-rng-wrap">
              <input id="agy-insp-speed" aria-label="播放速度" class="we-rng" type="range" min="10" max="200" value="${speed}" />
              <span id="agy-insp-speed-val" class="we-num">${speed}%</span>
            </div>
          </div>

          <div class="we-row">
            <span class="we-lbl"><span>音量</span></span>
            <div class="we-rng-wrap">
              <input id="agy-insp-vol" aria-label="音量" class="we-rng" type="range" min="0" max="100" value="${volume}" />
              <span id="agy-insp-vol-val" class="we-num">${volume}%</span>
            </div>
          </div>
          ` : ''}
          <div class="we-row">
            <span class="we-lbl"><span>填充方式</span></span>
            <select id="agy-insp-fit" aria-label="填充方式" class="we-sel we-field">
              <option value="cover" ${fit === 'cover' ? 'selected' : ''}>铺满裁剪</option>
              <option value="none" ${fit === 'none' ? 'selected' : ''}>居中原始</option>
              <option value="contain" ${fit === 'contain' ? 'selected' : ''}>完整适应</option>
              <option value="fill" ${fit === 'fill' ? 'selected' : ''}>拉伸填满</option>
              <option value="free" ${fit === 'free' ? 'selected' : ''}>自由定位</option>
            </select>
          </div>
        </div>
        <details class="we-advanced" ${advancedOpen ? 'open' : ''}>
          <summary>更多画面设置</summary>
          <label class="we-row" style="cursor: pointer;">
            <span class="we-lbl" title="画质优先模式下，壁纸会随指针轻微移动">跟随鼠标</span>
            <input id="agy-insp-parallax" class="we-chk" type="checkbox" ${mouseParallax ? 'checked' : ''} />
          </label>

          <div class="we-row">
            <span class="we-lbl"><span>水平位置</span></span>
            <div class="we-rng-wrap">
              <input id="agy-insp-posx" aria-label="水平位置" class="we-rng" type="range" min="0" max="100" value="${posX}" />
              <span id="agy-insp-posx-val" class="we-num">${posX}</span>
            </div>
          </div>

          <div id="agy-insp-posy-row" class="we-row" style="display: ${fit === 'free' ? 'flex' : 'none'};">
            <span class="we-lbl"><span>垂直位置</span></span>
            <div class="we-rng-wrap">
              <input id="agy-insp-posy" aria-label="垂直位置" class="we-rng" type="range" min="0" max="100" value="${posY}" />
              <span id="agy-insp-posy-val" class="we-num">${posY}</span>
            </div>
          </div>

          <label class="we-row" style="cursor: pointer;">
            <span class="we-lbl"><span>水平翻转</span></span>
            <input id="agy-insp-flip" class="we-chk" type="checkbox" ${flip ? 'checked' : ''} />
          </label>

          <div class="we-row">
            <span class="we-lbl"><span>画面滤镜</span></span>
            <select id="agy-insp-imgfilter" aria-label="画面滤镜" class="we-sel we-field">
              <option value="none" ${imageFilter === 'none' ? 'selected' : ''}>无</option>
              <option value="pixelate" ${imageFilter === 'pixelate' ? 'selected' : ''}>像素化</option>
              <option value="bilinear" ${imageFilter === 'bilinear' ? 'selected' : ''}>双线性平滑</option>
              <option value="sepia" ${imageFilter === 'sepia' ? 'selected' : ''}>复古棕褐</option>
              <option value="grayscale" ${imageFilter === 'grayscale' ? 'selected' : ''}>黑白灰度</option>
              <option value="invert" ${imageFilter === 'invert' ? 'selected' : ''}>反色</option>
              <option value="crt" ${imageFilter === 'crt' ? 'selected' : ''}>CRT 增强</option>
            </select>
          </div>

          <label class="we-row" style="cursor: pointer;">
            <span class="we-lbl"><span>显示色彩调节</span></span>
            <input id="agy-insp-color-toggle" class="we-chk" type="checkbox" ${showColor ? 'checked' : ''} />
          </label>

          <div id="agy-insp-color-box" style="display: ${showColor ? 'flex' : 'none'}; flex-direction: column; gap: 7px; padding: 8px 10px; border-radius: 6px; background: #151619; border: 1px solid rgba(255,255,255,0.07);">
            <div class="we-row">
              <span class="we-lbl"><span>亮度</span></span>
              <div class="we-rng-wrap">
                <input id="agy-insp-brs" aria-label="亮度" class="we-rng" type="range" min="50" max="150" value="${brs}" />
                <span id="agy-insp-brs-val" class="we-num">${brs}</span>
              </div>
            </div>
            <div class="we-row">
              <span class="we-lbl"><span>对比度</span></span>
              <div class="we-rng-wrap">
                <input id="agy-insp-con" aria-label="对比度" class="we-rng" type="range" min="50" max="150" value="${con}" />
                <span id="agy-insp-con-val" class="we-num">${con}</span>
              </div>
            </div>
            <div class="we-row">
              <span class="we-lbl"><span>饱和度</span></span>
              <div class="we-rng-wrap">
                <input id="agy-insp-sat" aria-label="饱和度" class="we-rng" type="range" min="0" max="200" value="${sat}" />
                <span id="agy-insp-sat-val" class="we-num">${sat}</span>
              </div>
            </div>
            <div class="we-row">
              <span class="we-lbl"><span>色相偏移</span></span>
              <div class="we-rng-wrap">
                <input id="agy-insp-hue" aria-label="色相偏移" class="we-rng" type="range" min="0" max="360" value="${hue}" />
                <span id="agy-insp-hue-val" class="we-num">${hue}</span>
              </div>
            </div>
          </div>
          ${catalogItem.category === 'scene' ? `
          <label class="we-row" style="cursor: pointer;">
            <span class="we-lbl"><span>音频响应</span></span>
            <input id="agy-insp-audiorec" class="we-chk" type="checkbox" ${audioRecording ? 'checked' : ''} />
          </label>

          <label class="we-row" style="cursor: pointer;">
            <span class="we-lbl"><span>主题主色</span></span>
            <input id="agy-insp-schemecolor" type="color" value="${escapeHtml(schemeColor)}" style="width: 38px; height: 22px; padding: 0; border: 1px solid rgba(255,255,255,0.22); border-radius: 4px; background: #141519; cursor: pointer;" />
          </label>
          ` : ''}
        ${customProps.length ? `
          <p class="we-meta">场景参数</p>
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${customProps.map(p => {
              const curVal = customValues[p.key] !== undefined
                ? customValues[p.key]
                : (savedWe[p.key] !== undefined ? savedWe[p.key] : p.value);
              if (p.type === 'bool') {
                return `
                  <label class="we-row" style="cursor: pointer;">
                    <span class="we-lbl" title="${escapeHtml(p.text)}">${escapeHtml(p.text)}</span>
                    <input class="agy-insp-cprop we-chk" data-key="${escapeHtml(p.key)}" data-type="bool" type="checkbox" ${curVal ? 'checked' : ''} />
                  </label>
                `;
              }
              if (p.type === 'slider') {
                const numV = Number(curVal) || 0;
                return `
                  <div class="we-row">
                    <span class="we-lbl" title="${escapeHtml(p.text)}">${escapeHtml(p.text)}</span>
                    <div class="we-rng-wrap">
                      <input class="agy-insp-cprop we-rng" data-key="${escapeHtml(p.key)}" data-type="slider" type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${numV}" />
                      <span class="we-num">${numV}</span>
                    </div>
                  </div>
                `;
              }
              if (p.type === 'color') {
                const hexV = String(curVal || '#2b7de9').startsWith('#') ? curVal : '#2b7de9';
                return `
                  <label class="we-row" style="cursor: pointer;">
                    <span class="we-lbl" title="${escapeHtml(p.text)}">${escapeHtml(p.text)}</span>
                    <input class="agy-insp-cprop" data-key="${escapeHtml(p.key)}" data-type="color" type="color" value="${escapeHtml(hexV)}" style="width: 38px; height: 22px; padding: 0; border: 1px solid rgba(255,255,255,0.22); border-radius: 4px; background: #141519; cursor: pointer;" />
                  </label>
                `;
              }
              if (p.type === 'combo' && p.options.length) {
                return `
                  <div class="we-row">
                    <span class="we-lbl" title="${escapeHtml(p.text)}">${escapeHtml(p.text)}</span>
                    <select class="agy-insp-cprop we-sel we-field" data-key="${escapeHtml(p.key)}" data-type="combo">
                      ${p.options.map(opt => `<option value="${escapeHtml(opt.value)}" ${String(curVal) === String(opt.value) ? 'selected' : ''}>${escapeHtml(opt.label || opt.value)}</option>`).join('')}
                    </select>
                  </div>
                `;
              }
              return '';
            }).join('')}
          </div>
        ` : ''}
          <div class="we-actions">
            <button id="agy-insp-reset" class="we-button" type="button">恢复默认</button>
            <button id="agy-insp-preset-save" class="we-button" type="button">保存参数</button>
            <button id="agy-insp-preset-load" class="we-button" type="button">读取参数</button>
          </div>
          ${steamItem ? `
            <div class="we-actions">
              <button id="agy-insp-fav-btn" class="we-button" type="button" aria-pressed="${isFav}">收藏</button>
              <button id="agy-insp-steam-btn" class="we-button" type="button">Steam 工坊</button>
              <button id="agy-insp-open-dir" class="we-button" type="button">打开目录</button>
              <button id="agy-insp-copy-id" class="we-button" type="button">复制 ID</button>
            </div>
          ` : ''}
        </details>
      `;

      function patchLiveSettings(patch, rebuildScene = false) {
        const latest = getState().liveWp;
        if (!latest) return;
        const nextSettings = { ...(latest.settings || {}), ...patch };
        const nextLive = { ...catalogItem, ...latest, settings: nextSettings };
        if (!rebuildScene) {
          const layer = document.getElementById('agy-live-wp-layer');
          if (layer) {
            const isDx11 = nextLive.category === 'scene' || nextLive.type === 'image';
            const mUrl = buildMediaUrl(nextLive.id, nextLive.relFile);
            const dxObj = { ...(nextSettings.customValues || {}) };
            if (nextSettings.audioRecording !== undefined) dxObj.__audioprocessing = Boolean(nextSettings.audioRecording);
            if (nextSettings.schemeColor) dxObj.__schemecolor = String(nextSettings.schemeColor);
            layer.dataset.mediaKey = `${nextLive.category || nextLive.type}|${nextLive.id}|${mUrl}|${isDx11 ? JSON.stringify(dxObj) : ''}`;
          }
        }
        applyTheme({ liveWp: nextLive });
      }

      const favBtn = weInspector.querySelector('#agy-insp-fav-btn');
      if (favBtn) {
        favBtn.addEventListener('click', () => {
          try {
            const m = JSON.parse(localStorage.getItem('agy_we_favs_v1') || '{}') || {};
            m[catalogItem.id] = !m[catalogItem.id];
            localStorage.setItem('agy_we_favs_v1', JSON.stringify(m));
            favBtn.setAttribute('aria-pressed', String(m[catalogItem.id]));
          } catch (e) {}
        });
      }

      const steamBtn = weInspector.querySelector('#agy-insp-steam-btn');
      if (steamBtn) {
        steamBtn.addEventListener('click', () => {
          window.open(`steam://url/CommunityFilePage/${encodeURIComponent(catalogItem.id)}`, '_self');
        });
      }

      const openDirBtn = weInspector.querySelector('#agy-insp-open-dir');
      if (openDirBtn) {
        openDirBtn.addEventListener('click', () => {
          agyFetchJson(`/api/we/open-folder?id=${encodeURIComponent(catalogItem.id)}`).catch(() => {});
        });
      }
      const copyIdBtn = weInspector.querySelector('#agy-insp-copy-id');
      if (copyIdBtn) {
        copyIdBtn.addEventListener('click', () => {
          if (navigator.clipboard) navigator.clipboard.writeText(catalogItem.id).catch(() => {});
        });
      }

      const resetInsp = weInspector.querySelector('#agy-insp-reset');
      if (resetInsp) {
        resetInsp.addEventListener('click', () => {
          const latest = getState().liveWp;
          if (!latest) return;
          const resetVals = {};
          customProps.forEach(p => { resetVals[p.key] = p.value; });
          applyTheme({
            liveWp: {
              ...catalogItem,
              settings: {
                audioRecording: Boolean(catalogItem.supportsAudio),
                schemeColor: catalogItem.schemeColor || '#19191d',
                customValues: resetVals
              }
            }
          });
          renderWeInspector();
        });
      }

      const audioRecEl = weInspector.querySelector('#agy-insp-audiorec');
      if (audioRecEl) {
        audioRecEl.addEventListener('change', (e) => {
          patchLiveSettings({ audioRecording: e.target.checked }, true);
        });
      }

      const schemeColEl = weInspector.querySelector('#agy-insp-schemecolor');
      if (schemeColEl) {
        schemeColEl.addEventListener('change', (e) => {
          patchLiveSettings({ schemeColor: e.target.value }, true);
        });
      }

      const volEl = weInspector.querySelector('#agy-insp-vol');
      const volVal = weInspector.querySelector('#agy-insp-vol-val');
      if (volEl) {
        volEl.addEventListener('input', (e) => {
          const v = parseInt(e.target.value, 10);
          if (volVal) volVal.textContent = v + '%';
          if (v > 0 && !getState().liveAudio) {
            if (weAudioToggle) weAudioToggle.checked = true;
            applyTheme({ liveAudio: true });
          }
          patchLiveSettings({ volume: v }, false);
        });
      }

      const spEl = weInspector.querySelector('#agy-insp-speed');
      const spVal = weInspector.querySelector('#agy-insp-speed-val');
      if (spEl) {
        spEl.addEventListener('input', (e) => {
          const v = parseInt(e.target.value, 10);
          if (spVal) spVal.textContent = v + '%';
          patchLiveSettings({ speed: v }, false);
        });
      }

      const parEl = weInspector.querySelector('#agy-insp-parallax');
      if (parEl) {
        parEl.addEventListener('change', (e) => {
          patchLiveSettings({ mouseParallax: e.target.checked }, false);
        });
      }

      const fitEl = weInspector.querySelector('#agy-insp-fit');
      const posyRow = weInspector.querySelector('#agy-insp-posy-row');
      if (fitEl) {
        fitEl.addEventListener('change', (e) => {
          const val = e.target.value;
          if (posyRow) posyRow.style.display = val === 'free' ? 'flex' : 'none';
          patchLiveSettings({ fit: val === 'free' ? 'cover' : val }, false);
        });
      }

      const pxEl = weInspector.querySelector('#agy-insp-posx');
      const pxVal = weInspector.querySelector('#agy-insp-posx-val');
      if (pxEl) {
        pxEl.addEventListener('input', (e) => {
          const v = parseInt(e.target.value, 10);
          if (pxVal) pxVal.textContent = String(v);
          patchLiveSettings({ posX: v }, false);
        });
      }

      const pyEl = weInspector.querySelector('#agy-insp-posy');
      const pyVal = weInspector.querySelector('#agy-insp-posy-val');
      if (pyEl) {
        pyEl.addEventListener('input', (e) => {
          const v = parseInt(e.target.value, 10);
          if (pyVal) pyVal.textContent = String(v);
          patchLiveSettings({ posY: v }, false);
        });
      }

      const flipEl = weInspector.querySelector('#agy-insp-flip');
      if (flipEl) {
        flipEl.addEventListener('change', (e) => patchLiveSettings({ flip: e.target.checked }, false));
      }

      const imgFilterEl = weInspector.querySelector('#agy-insp-imgfilter');
      if (imgFilterEl) {
        imgFilterEl.addEventListener('change', (e) => patchLiveSettings({ imageFilter: e.target.value }, false));
      }

      const colTog = weInspector.querySelector('#agy-insp-color-toggle');
      const colBox = weInspector.querySelector('#agy-insp-color-box');
      if (colTog && colBox) {
        colTog.addEventListener('change', (e) => {
          colBox.style.display = e.target.checked ? 'flex' : 'none';
          patchLiveSettings({ showColor: e.target.checked }, false);
        });
      }

      ['brs', 'con', 'sat', 'hue'].forEach(k => {
        const mapKey = { brs: 'brightness', con: 'contrast', sat: 'saturate', hue: 'hue' }[k];
        const el = weInspector.querySelector('#agy-insp-' + k);
        const valSpan = weInspector.querySelector('#agy-insp-' + k + '-val');
        if (el) {
          el.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            if (valSpan) valSpan.textContent = String(v);
            patchLiveSettings({ [mapKey]: v }, false);
          });
        }
      });

      weInspector.querySelectorAll('.agy-insp-cprop').forEach(el => {
        const pType = el.dataset.type;
        if (pType === 'slider') {
          el.addEventListener('input', () => {
            const numSpan = el.parentElement && el.parentElement.querySelector('.we-num');
            if (numSpan) numSpan.textContent = String(el.value);
          });
        }
        el.addEventListener('change', () => {
          const key = el.dataset.key;
          const val = pType === 'bool' ? el.checked : (pType === 'slider' ? Number(el.value) : el.value);
          const latest = getState().liveWp;
          const prevCustom = (latest && latest.settings && latest.settings.customValues) || {};
          patchLiveSettings({ customValues: { ...prevCustom, [key]: val } }, true);
        });
      });

      const presetSaveBtn = weInspector.querySelector('#agy-insp-preset-save');
      const presetLoadBtn = weInspector.querySelector('#agy-insp-preset-load');
      if (presetSaveBtn) {
        presetSaveBtn.addEventListener('click', () => {
          try {
            const latest = getState().liveWp;
            if (!latest) return;
            const map = JSON.parse(localStorage.getItem('agy_we_presets_v1') || '{}') || {};
            map[catalogItem.id] = latest.settings || {};
            localStorage.setItem('agy_we_presets_v1', JSON.stringify(map));
            presetSaveBtn.textContent = '✓ 已保存';
            later(() => { presetSaveBtn.textContent = '保存参数'; }, 1200);
          } catch (e) {}
        });
      }
      if (presetLoadBtn) {
        presetLoadBtn.addEventListener('click', () => {
          try {
            const map = JSON.parse(localStorage.getItem('agy_we_presets_v1') || '{}') || {};
            const savedCfg = map[catalogItem.id];
            if (savedCfg) {
              applyTheme({ liveWp: { ...catalogItem, settings: savedCfg } });
              renderWeInspector();
            } else {
              presetLoadBtn.textContent = '暂无记录';
              later(() => { presetLoadBtn.textContent = '读取参数'; }, 1200);
            }
          } catch (e) {}
        });
      }
    }

    if (wePauseBlurToggle) {
      wePauseBlurToggle.addEventListener('change', (e) => {
        applyTheme({ livePauseBlur: e.target.checked });
      });
    }
    if (weAudioToggle) {
      weAudioToggle.addEventListener('change', (e) => {
        applyTheme({ liveAudio: e.target.checked });
      });
    }

    function escapeHtml(str) {
      return String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function weMatchesCategory(item, category) {
      switch (category) {
        case 'local': return isLocalVideo(item.id);
        case 'video': return item.type === 'video';
        case 'scene': return item.category === 'scene' || item.category === 'scene-video';
        case 'web': return item.type === 'web';
        default: return true;
      }
    }

    function updateCatPillCounts() {
      const labels = { all: '全部', local: '本地', video: '视频', scene: '场景', web: '网页' };
      weCats.hidden = weQuery.hidden = !weAllItems.length;
      weCatPills.forEach(p => {
        const c = p.dataset.cat;
        const count = weAllItems.filter(item => weMatchesCategory(item, c)).length;
        const selected = c === weActiveCat;
        p.textContent = `${labels[c]} ${count}`;
        p.hidden = !count && !selected;
        p.setAttribute('aria-pressed', String(selected));
      });
    }

    weCatPills.forEach(pill => {
      pill.addEventListener('click', () => {
        weActiveCat = pill.dataset.cat || 'all';
        updateCatPillCounts();
        renderWeCards(weSearch ? weSearch.value : '');
      });
    });

    if (weSort) {
      weSort.addEventListener('change', () => renderWeCards(weSearch ? weSearch.value : ''));
    }

    function renderWeCards(filterText) {
      if (!weGrid || !currentPanel()) return;
      cancelLater(weSearchTimer);
      window.__AGY_WE_CARD_OBSERVER__?.disconnect();
      window.__AGY_WE_CARD_OBSERVER__ = null;
      weCards.clear();
      weRendered = 0;
      weGrid.replaceChildren();
      const q = String(filterText || '').trim().toLowerCase();
      weResults = weAllItems.filter(item => weMatchesCategory(item, weActiveCat) &&
        (!q || [item.title, item.id, weSourceLabel(item)].some(value => value.toLowerCase().includes(q))));

      weResults.sort((a, b) => {
        if (weSort.value === 'title') return a.title.localeCompare(b.title, 'zh-CN');
        return Number(isLocalVideo(b.id)) - Number(isLocalVideo(a.id)) || (b.mtimeMs || 0) - (a.mtimeMs || 0);
      });

      if (!weResults.length) {
        const filtered = weAllItems.length > 0;
        const title = filtered ? '没有符合条件的壁纸' :
          weListLoading ? '正在读取壁纸库…' : weListIssue ? '暂时无法读取壁纸库' : '壁纸库为空';
        weGrid.innerHTML = `
          <div class="we-empty" role="status">
            <strong>${title}</strong>
            ${filtered ? '<button id="agy-we-clear-btn" class="we-button" type="button">清除筛选</button>' :
              weListLoading ? '' : `<p class="we-message">${weListIssue || '可以导入 MP4 或 WebM 视频。'}</p>`}
          </div>`;
        return;
      }
      if (typeof IntersectionObserver !== 'undefined') {
        const observer = new IntersectionObserver(entries => {
          if (!currentPanel() || window.__AGY_WE_CARD_OBSERVER__ !== observer) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer.unobserve(entry.target);
            loadWeThumb(entry.target);
          }
        }, { root: container, rootMargin: '140px' });
        window.__AGY_WE_CARD_OBSERVER__ = observer;
      }
      appendWeCards();
    }

    function weCardMarkup(it) {
      const live = getState().liveWp;
      const local = isLocalVideo(it.id);
      const hasPreview = local || it.previewFile || (live?.id === it.id && localVideoPoster(live));
      return `
        <div class="we-card-shell">
          <button type="button" class="agy-we-card" data-we-id="${escapeHtml(it.id)}" title="${escapeHtml(it.title)}">
            <span class="agy-we-card-thumb">
              <span class="we-thumb-symbol" aria-hidden="true">${it.type === 'video' ? '▷' : '▧'}</span>
              ${hasPreview ? '<img alt="" class="agy-we-thumb-image" loading="lazy" decoding="async">' : ''}
              <span class="agy-we-check-slot" aria-hidden="true"></span>
            </span>
            <span class="we-card-title">${escapeHtml(it.title)}</span>
          </button>
          <div class="we-card-footer">
            <span class="we-meta">${weSourceLabel(it)}</span>
            ${local ? `<button type="button" class="we-button we-delete-video" data-delete-we-id="${escapeHtml(it.id)}"
              aria-label="删除 ${escapeHtml(it.title)}" ${weDeletingIds.has(it.id) ? 'disabled' : ''}>删除</button>` : ''}
          </div>
        </div>`;
    }

    function useSavedCover(id, previewFile) {
      const live = getState().liveWp;
      if (live?.id !== id || (live.previewFile === previewFile && !live.posterData)) return;
      const updated = { ...live, previewFile };
      delete updated.posterData;
      applyTheme({ liveWp: updated });
    }

    function queueWeCover(id) {
      const item = weItemsById.get(id);
      const capture = window.__AGY_WORKSHOP__?.makeLocalCover;
      if (!capture || !isLocalVideo(id) || !item || item.previewFile || weCoverJobs.has(id)) return;
      weCoverJobs.add(id);
      const current = () => currentPanel() && !weCoverIntake.signal.aborted && weItemsById.has(id) && !weDeletingIds.has(id);
      weCoverQueue = weCoverQueue.then(async () => {
        if (!current() || weItemsById.get(id).previewFile) return;
        const source = buildMediaUrl(id, item.relFile);
        if (!source) return;
        const cover = await capture(source, weCoverIntake.signal);
        if (!cover || !current()) return;
        const result = await agyFetchJson('/api/theme/import/cover', { id, cover });
        if (!result?.ok || result.previewFile !== 'cover.webp' || !current()) return;
        const updated = { ...weItemsById.get(id), previewFile: result.previewFile };
        delete updated.posterData;
        const index = weLocalItems.findIndex(entry => entry.id === id);
        if (index !== -1) weLocalItems[index] = updated;
        weItemsById.set(id, updated);
        const img = weCards.get(id)?.querySelector('.agy-we-thumb-image');
        if (img) {
          img.hidden = false;
          img.src = wePreviewUrl(updated);
        }
        useSavedCover(id, updated.previewFile);
        if (getState().liveWp?.id === id) renderWeOverview();
      }).catch(() => {}).finally(() => weCoverJobs.delete(id));
    }

    function loadWeThumb(img) {
      const id = img.closest('.agy-we-card')?.dataset.weId;
      const item = weItemsById.get(id);
      if (!item || !currentPanel() || !img.isConnected) return;
      const live = getState().liveWp;
      const url = wePreviewUrl(item) || (live?.id === id && localVideoPoster(live));
      if (url) img.src = url;
      queueWeCover(id);
    }

    function setWeCardSelected(card, selected) {
      if (!card) return;
      card.setAttribute('aria-pressed', String(selected));
      card.querySelector('.agy-we-check-slot').textContent = selected ? '使用中' : '';
    }

    function appendWeCards() {
      const batch = weResults.slice(weRendered, weRendered + 24);
      const more = weGrid.querySelector('.agy-we-more');
      const template = document.createElement('template');
      template.innerHTML = batch.map(weCardMarkup).join('');
      const cards = Array.from(template.content.querySelectorAll('.agy-we-card'));
      weGrid.insertBefore(template.content, more);
      const { liveWp, wpEnabled } = getState();
      for (const card of cards) {
        const id = card.dataset.weId;
        weCards.set(id, card);
        setWeCardSelected(card, wpEnabled && liveWp?.id === id);
        const image = card.querySelector('.agy-we-thumb-image');
        if (!image) continue;
        image.addEventListener('error', () => { image.hidden = true; });
        if (window.__AGY_WE_CARD_OBSERVER__) window.__AGY_WE_CARD_OBSERVER__.observe(image);
        else loadWeThumb(image);
      }
      weRendered += batch.length;
      if (weRendered >= weResults.length) more?.remove();
      else if (!more) weGrid.insertAdjacentHTML('beforeend', '<button class="agy-we-more we-button" type="button">加载更多壁纸</button>');
    }

    function syncWeSelection(previousId) {
      if (!currentPanel()) return;
      const { liveWp: live, wpEnabled } = getState();
      if (previousId !== live?.id) setWeCardSelected(weCards.get(previousId), false);
      setWeCardSelected(weCards.get(live?.id), wpEnabled);
      renderWeOverview();
      renderWeInspector();
      if (weListRequested && previousId !== live?.id && isLocalVideo(live?.id) && !weItemsById.has(live.id)) {
        loadWeList();
      }
    }

    function showDeleteStatus(message) {
      weDeleteStatus.textContent = message;
      weDeleteStatus.hidden = !message;
    }

    async function deleteWeVideo(id) {
      if (!currentPanel() || !isLocalVideo(id) || !weItemsById.has(id) || weDeletingIds.has(id)) return;
      weDeletingIds.add(id);
      const button = () => weCards.get(id)?.parentElement?.querySelector('.we-delete-video');
      if (button()) button().disabled = true;
      const selected = getState().liveWp;
      const wasActive = selected?.id === id;
      if (wasActive) applyTheme({ liveWp: null });
      showDeleteStatus('正在删除本地副本…');
      let result;
      try {
        result = await agyFetchJson('/api/theme/import/delete', { id });
        if (!result?.ok) throw new Error('Delete failed');
      } catch {
        if (wasActive && !stopped && !getState().liveWp) applyTheme({ liveWp: selected });
        if (currentPanel()) showDeleteStatus('删除失败，请刷新后重试。');
        return;
      } finally {
        weDeletingIds.delete(id);
        if (button()) button().disabled = false;
      }
      if (stopped) return;
      const { liveWp, workshop } = getState();
      applyTheme({
        ...(liveWp?.id === id ? { liveWp: null } : {}),
        workshop: {
          ...workshop,
          recent: workshop.recent.filter(value => value !== id),
          favorites: workshop.favorites.filter(value => value !== id),
          profiles: workshop.profiles.map(profile => profile?.videoId === id ? { ...profile, videoId: undefined } : profile)
        }
      });
      if (!currentPanel()) return;
      weDeletedIds.add(id);
      weLocalItems = weLocalItems.filter(item => item.id !== id);
      weAllItems = weAllItems.filter(item => item.id !== id);
      weItemsById.delete(id);
      updateCatPillCounts();
      renderWeCards(weSearch.value);
      workshopPanel?.refreshMedia();
      showDeleteStatus(result.cleanupPending ? '已移出壁纸库，主题引擎下次启动时会重试清理占用中的文件。' : '已删除本地视频副本。');
    }

    weDeleteDialog.addEventListener('close', () => {
      const id = weDeleteItem;
      weDeleteItem = null;
      if (weDeleteDialog.returnValue === 'delete') void deleteWeVideo(id);
    });

    weGrid?.addEventListener('click', event => {
      if (event.target.closest('.agy-we-more')) { appendWeCards(); return; }
      if (event.target.closest('#agy-we-clear-btn')) {
        weSearch.value = '';
        weActiveCat = 'all';
        updateCatPillCounts();
        renderWeCards('');
        weSearch.focus();
        return;
      }
      const deleteId = event.target.closest('.we-delete-video')?.dataset.deleteWeId;
      if (deleteId) {
        const item = weItemsById.get(deleteId);
        if (isLocalVideo(deleteId) && item && !weDeletingIds.has(deleteId)) {
          weDeleteItem = deleteId;
          weDeleteDialog.returnValue = '';
          weDeleteDialog.querySelector('#agy-we-delete-name').textContent = item.title;
          weDeleteDialog.querySelector('#agy-we-delete-copy').textContent = getState().liveWp?.id === deleteId
            ? '将删除主题工坊保存的视频副本，并切回静态壁纸。'
            : '将删除主题工坊保存的视频副本。';
          weDeleteDialog.showModal();
        }
        return;
      }
      const id = event.target.closest('.agy-we-card')?.dataset.weId;
      const item = weItemsById.get(id);
      if (!item || weDeletingIds.has(id)) return;
      const previous = getState().liveWp;
      if (previous?.id !== id || !getState().wpEnabled) {
        const next = previous?.id === id ? previous : item;
        if (isLocalVideo(id) && workshopPanel) workshopPanel.useLocalVideo(next);
        else applyTheme({ liveWp: next, wpEnabled: true });
      }
    });

    weOffBtn.addEventListener('click', () => applyTheme({ liveWp: null }));
    weNowImage.addEventListener('error', () => { weNowImage.hidden = true; });
    container.querySelector('#agy-we-import-btn').addEventListener('click', () => weImportInput.click());
    if (weSearch) {
      weSearch.addEventListener('input', () => {
        cancelLater(weSearchTimer);
        weSearchTimer = later(() => renderWeCards(weSearch.value), 150);
      });
    }

    const mediaBase = window.__AGY_MEDIA_BASE__ || '';
    async function readWeItems(route) {
      const data = await agyFetchJson(route);
      if (data?.ok === false || !Array.isArray(data?.items)) throw new Error('Invalid wallpaper list');
      return data.items.filter(it => typeof it?.id === 'string' && typeof it.title === 'string');
    }

    async function loadWeList(force = false) {
      weListRequested = true;
      const requestVersion = ++weListVersion;
      if (!mediaBase) {
        weListIssue = '壁纸服务尚未连接。';
        updateCatPillCounts();
        renderWeCards(weSearch.value);
        return;
      }
      weListLoading = true;
      weRefreshBtn.disabled = true;
      weGrid.setAttribute('aria-busy', 'true');
      weStatus.hidden = true;
      if (!weAllItems.length) {
        updateCatPillCounts();
        renderWeCards(weSearch.value);
      }
      const [workshop, local] = await Promise.allSettled([
        readWeItems(`/api/we/list?${force ? 'refresh=1&' : ''}_t=${Date.now()}`),
        readWeItems('/api/theme/import/list')
      ]);
      if (!currentPanel() || requestVersion !== weListVersion) return;
      if (workshop.status === 'fulfilled') weWorkshopItems = workshop.value;
      if (local.status === 'fulfilled') {
        const live = getState().liveWp;
        weLocalItems = local.value.filter(item => isLocalVideo(item.id) && item.type === 'video' && !weDeletedIds.has(item.id)).map(item => {
          if (item.previewFile) return item;
          const previousCover = weItemsById.get(item.id)?.previewFile;
          if (previousCover) return { ...item, previewFile: previousCover };
          const posterData = (live?.id === item.id && localVideoPoster(live)) || localVideoPoster(weItemsById.get(item.id));
          return posterData ? { ...item, posterData } : item;
        });
        workshopPanel?.setLocalVideos(weLocalItems);
      }
      weItemsById = new Map([...weWorkshopItems, ...weLocalItems].map(item => [item.id, item]));
      weAllItems = [...weItemsById.values()];
      const failedSources = [];
      if (local.status === 'rejected') failedSources.push('本地视频');
      if (workshop.status === 'rejected') failedSources.push('创意工坊');
      weListIssue = failedSources.length ? failedSources.join('和') + '暂时无法读取，请刷新重试。' : '';
      weListLoading = false;
      weRefreshBtn.disabled = false;
      weGrid.removeAttribute('aria-busy');
      weStatus.textContent = weListIssue;
      weStatus.hidden = !weListIssue || !weAllItems.length;
      const live = getState().liveWp;
      const localCover = isLocalVideo(live?.id) && weItemsById.get(live.id)?.previewFile;
      if (localCover) useSavedCover(live.id, localCover);
      else queueWeCover(live?.id);
      updateCatPillCounts();
      renderWeCards(weSearch.value);
      renderWeOverview();
      renderWeInspector();
    }
    if (weRefreshBtn) {
      weRefreshBtn.addEventListener('click', () => loadWeList(true));
    }

    function syncStudioChoices(appearance) {
      const controls = [
        ['.agy-preset-card', 'name', appearance.themeName],
        ['.agy-bubble-card', 'name', appearance.bubbleName],
        ['.agy-input-card', 'style', appearance.inputStyle]
      ];
      for (const [selector, key, value] of controls) {
        for (const card of container.querySelectorAll(selector)) {
          const selected = card.dataset[key] === value;
          card.setAttribute('aria-pressed', String(selected));
          const slot = card.querySelector('.agy-card-check-slot');
          if (slot) slot.innerHTML = selected ? CHECK_SVG : '';
        }
      }
      updateInputPreviews(appearance.bubbleName);
    }

    for (const card of container.querySelectorAll('.agy-preset-card')) {
      card.onclick = () => applyTheme({ themeName: card.dataset.name, bubbleName: card.dataset.name, palette: null });
    }
    for (const card of container.querySelectorAll('.agy-bubble-card')) {
      card.onclick = () => applyTheme({ bubbleName: card.dataset.name });
    }
    for (const card of container.querySelectorAll('.agy-input-card')) {
      card.onclick = () => applyTheme({ inputStyle: card.dataset.style });
    }
    const workshopPanel = window.__AGY_WORKSHOP__?.mount(container, {
      getState, getMediaError: () => mediaError,
      apply: applyTheme,
      preserveStaticImages: true,
      videoImport: {
        input: weImportInput,
        status: container.querySelector('#agy-we-import-status'),
        progress: container.querySelector('#agy-we-import-progress')
      },
      imageImport: {
        input: staticFile,
        drop: container.querySelector('#agy-sw-preview'),
        status: container.querySelector('#agy-sw-status'),
        progress: container.querySelector('#agy-sw-progress'),
        apply: useStaticWallpaper
      },
      previewTypography: preview => {
        if (!stopped && !nativePreview) syncTypography(preview);
      },
      request: agyFetchJson,
      setNativePreview, isNativePreview
    });
    syncThemePanels = (current, previous) => {
      const playbackChanged = current.liveWp?.id !== previous.liveWp?.id || current.wpEnabled !== previous.wpEnabled ||
        current.performanceMode !== previous.performanceMode;
      if (playbackChanged) syncWeSelection(previous.liveWp?.id);
      if (current.dimming !== previous.dimming) setDimmingControls(current.dimming);
      if (current.performanceMode !== previous.performanceMode) workshopPanel?.syncControls();
      if (current.themeName !== previous.themeName || current.bubbleName !== previous.bubbleName ||
        current.inputStyle !== previous.inputStyle) syncStudioChoices(current);
      if (viewStatic.style.display !== 'none' && (playbackChanged || current.customWp !== previous.customWp ||
        current.staticWallpaper?.id !== previous.staticWallpaper?.id || current.staticLayout !== previous.staticLayout ||
        current.staticPosition !== previous.staticPosition || current.staticScale !== previous.staticScale ||
        current.staticPlaylist !== previous.staticPlaylist || current.staticFavorites.join('\n') !== previous.staticFavorites.join('\n') ||
        current.staticInterval !== previous.staticInterval || current.staticOrder !== previous.staticOrder ||
        current.wallpaperTheme !== previous.wallpaperTheme || current.themeName !== previous.themeName)) renderStaticWallpaper();
    };
    setMediaError(mediaError);
    disposePanel = commitControls => {
      syncThemePanels = null;
      staticObserver?.disconnect?.();
      weCoverIntake.abort();
      if (weDeleteDialog.open) weDeleteDialog.close('cancel');
      if (commitControls) commitSliders();
      cancelLater(weSearchTimer);
      window.__AGY_WE_CARD_OBSERVER__?.disconnect();
      window.__AGY_WE_CARD_OBSERVER__ = null;
      workshopPanel?.dispose(commitControls);
    };
    switchModalTab('studio');
  }

  function injectMainSidebarButton() {
    if (document.getElementById('agy-custom-theme-sidebar-btn')) return;

    if (IS_CODEX) {
      const menubar = document.querySelector('[role="menubar"]');
      if (!menubar) return;
      const btn = document.createElement('button');
      btn.id = 'agy-custom-theme-sidebar-btn';
      btn.type = 'button';
      btn.className = 'no-drag rounded-md border border-transparent px-2.5 py-1 text-base font-normal leading-none outline-none text-tertiary hover:text-primary cursor-pointer select-none';
      btn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12.5px;color:#fbbf24;background:rgba(251,191,36,0.1);border:1px solid rgba(251,191,36,0.28);margin-left:4px;';
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg><span>自定义主题</span>`;
      menubar.appendChild(btn);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        window.__ANTIGRAVITY_OPEN_THEME_MODAL__();
      });
      return;
    }

    const splitLeft = document.querySelector('[data-testid="sidebar-split"]')?.firstElementChild;
    const candidates = [splitLeft, ...Array.from(document.querySelectorAll('.bg-sidebar'))].filter(Boolean);
    // In 2.40 the Plugins link shares a horizontal row with its actions.
    const nav = document.querySelector('[data-testid="sidebar-navigation-items"]');
    let row = nav && Array.from(nav.children).find(el =>
      el.matches('[data-testid="plugins-button"]') || el.querySelector('[data-testid="plugins-button"]'));
    if (!row) {
      for (const root of candidates) {
        const label = Array.from(root.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Customizations');
        if (!label) continue;
        row = label.closest('a, button, div[role="button"], .group\\/headerbtn') || label.parentElement;
        break;
      }
    }
    if (!row || !row.parentNode) return;

    const btn = document.createElement('button');
    btn.id = 'agy-custom-theme-sidebar-btn';
    btn.type = 'button';
    btn.className = 'w-full flex items-center gap-2.5 px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground rounded-lg transition-colors cursor-pointer select-none';
    btn.style.cssText = 'text-align: left;';
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
      <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">自定义主题</span>
    `;

    row.parentNode.insertBefore(btn, row.nextSibling);

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      window.__ANTIGRAVITY_OPEN_THEME_MODAL__();
    });
  }

  function injectSettingsModalButton() {
    const modal = document.querySelector('.settings-modal-container');
    if (!modal || document.getElementById('agy-custom-theme-settings-btn')) return;

    const headers = Array.from(modal.querySelectorAll('h2, h3'));
    const appearanceHeader = headers.find(h => h.textContent?.trim() === 'Appearance');
    if (!appearanceHeader) return;

    let targetContainer = appearanceHeader.parentElement;
    while (targetContainer && !targetContainer.className.includes('justify-between') && targetContainer !== modal) {
      targetContainer = targetContainer.parentElement;
    }

    if (!targetContainer || !targetContainer.parentNode) return;

    Array.from(targetContainer.parentNode.children).forEach(child => {
      if (child.id === 'agy-custom-theme-settings-btn') child.remove();
    });

    const btn = document.createElement('button');
    btn.id = 'agy-custom-theme-settings-btn';
    btn.type = 'button';
    btn.className = 'select-none rounded px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer text-white';
    btn.style.cssText = 'background: linear-gradient(135deg, #e08e55 0%, #b45309 100%); border: 1px solid rgba(251, 191, 36, 0.4); box-shadow: 0 2px 10px rgba(224, 142, 85, 0.3); margin-top: 8px; margin-bottom: 8px; display: inline-flex; align-items: center; gap: 6px;';
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
      <span>打开自定义主题工作室</span>
    `;

    targetContainer.parentNode.insertBefore(btn, targetContainer.nextSibling);

    btn.addEventListener('click', () => {
      window.__ANTIGRAVITY_OPEN_THEME_MODAL__();
    });
  }

  function hookSidebarScroll() {
    if (!window.__AGY_SCROLL_AC__) return;
    const scrollers = document.querySelectorAll('.agy-shell .bg-sidebar .overflow-y-auto');
    scrollers.forEach(sc => {
      if (sc.dataset.agyScrollBound) return;
      sc.dataset.agyScrollBound = '1';
      const sync = () => sc.classList.toggle('agy-scrolled', sc.scrollTop > 2);
      sync();
      sc.addEventListener('scroll', sync, { passive: true, signal: window.__AGY_SCROLL_AC__.signal });
    });
  }

  function syncShellMetrics() {
    if (stopped || nativePreview) return;
    const shell = ensureCodexShell() || document.querySelector('.agy-shell');
    if (!shell) return;
    const pixelSource = nativeWallpaperImage?.getAttribute('src');
    if (pixelSource) syncNativeWallpaperSize(shell, pixelSource);
    const split = shell.querySelector('[data-testid="sidebar-split"]');
    const sidebarPane = IS_CODEX ? shell.querySelector('aside.app-shell-left-panel') : (split ? split.firstElementChild : null);
    const titleBar = IS_CODEX ? shell.querySelector('div.h-toolbar-sm') : shell.querySelector('[class*="@container/titlebar"]');
    const sw = sidebarPane ? Math.round(sidebarPane.getBoundingClientRect().width) : 0;
    const shellRect = shell.getBoundingClientRect();
    const hdrBottom = titleBar ? Math.round(titleBar.getBoundingClientRect().bottom - shellRect.top) : 35;
    shell.style.setProperty('--agy-sidebar-w', sw + 'px');
    shell.style.setProperty('--agy-hdr-h', hdrBottom + 'px');

    const hasHoleAttr = document.body.getAttribute('data-has-browser-hole') === 'true';
    const holeEl = hasHoleAttr ? shell.querySelector('[data-browser-hole]:not([data-browser-hole="false"])') : null;
    if (holeEl) {
      if (window.__AGY_SHELL_RO__ && window.__AGY_HOLE_EL__ !== holeEl) {
        try { window.__AGY_SHELL_RO__.observe(holeEl); } catch (e) {}
        window.__AGY_HOLE_EL__ = holeEl;
      }
      const hRect = holeEl.getBoundingClientRect();
      if (hRect.width > 1 && hRect.height > 1) {
        const l = Math.max(0, Math.round(hRect.left - shellRect.left));
        const t = Math.max(0, Math.round(hRect.top - shellRect.top));
        const r = Math.max(l, Math.round(hRect.right - shellRect.left));
        const b = Math.max(t, Math.round(hRect.bottom - shellRect.top));
        shell.style.setProperty(
          '--agy-hole-clip',
          `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`
        );
        shell.dataset.agyHoleActive = '1';
        delete shell.dataset.agySideGlass;
        return;
      }
    }
    window.__AGY_HOLE_EL__ = null;
    delete shell.dataset.agyHoleActive;
    shell.style.removeProperty('--agy-hole-clip');

    const sideBody = shell.querySelector('[data-side-panel-body="true"]');
    if (sideBody) {
      if (window.__AGY_SHELL_RO__ && window.__AGY_SIDE_EL__ !== sideBody) {
        try { window.__AGY_SHELL_RO__.observe(sideBody); } catch (e) {}
        window.__AGY_SIDE_EL__ = sideBody;
      }
      const sRect = sideBody.getBoundingClientRect();
      const hasContent = sideBody.children.length > 0;
      if (hasContent && sRect.width > 24 && sRect.height > 24 && sRect.left < shellRect.right - 8 && sRect.right > shellRect.left + 8) {
        const sl = Math.max(sw, Math.round(sRect.left - shellRect.left));
        const st = Math.max(hdrBottom, Math.round(sRect.top - shellRect.top));
        const sr = Math.min(Math.round(shellRect.width), Math.max(sl, Math.round(sRect.right - shellRect.left)));
        const sb = Math.min(Math.round(shellRect.height), Math.max(st, Math.round(sRect.bottom - shellRect.top)));
        if (sr - sl > 20 && sb - st > 20) {
          shell.style.setProperty('--agy-side-l', sl + 'px');
          shell.style.setProperty('--agy-side-t', st + 'px');
          shell.style.setProperty('--agy-side-r', sr + 'px');
          shell.style.setProperty('--agy-side-b', sb + 'px');
          shell.dataset.agySideGlass = '1';
          return;
        }
      }
    }
    delete shell.dataset.agySideGlass;
  }

  function hookShellMetrics() {
    const shell = document.querySelector('.agy-shell');
    if (!shell) return;
    if (metricsShell !== shell) {
      window.__AGY_SHELL_RO__?.disconnect();
      window.__AGY_SHELL_RO__ = null;
      metricsShell = shell;
    }
    let needsMeasure = false;
    if (!shell.dataset.agyTboMounted) {
      shell.dataset.agyTboMounted = '1';
      scheduleTitleBarSync();
      needsMeasure = true;
    }
    if (!window.__AGY_SHELL_RO__ && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncShellMetrics);
      ro.observe(shell);
      const sidebarPane = shell.querySelector('[data-testid="sidebar-split"]')?.firstElementChild;
      if (sidebarPane) ro.observe(sidebarPane);
      window.__AGY_SHELL_RO__ = ro;
      needsMeasure = true;
    }
    const hasHoleAttr = document.body.getAttribute('data-has-browser-hole') === 'true';
    const holeEl = hasHoleAttr ? shell.querySelector('[data-browser-hole]:not([data-browser-hole="false"])') : null;
    const sideBody = shell.querySelector('[data-side-panel-body="true"]');
    const sideCount = sideBody ? sideBody.children.length : 0;
    if (window.__AGY_HOLE_EL__ !== holeEl || window.__AGY_SIDE_EL__ !== sideBody || window.__AGY_SIDE_COUNT__ !== sideCount) {
      window.__AGY_SIDE_COUNT__ = sideCount;
      needsMeasure = true;
    }
    if (needsMeasure) {
      syncShellMetrics();
    }
  }

  function tick() {
    if (stopped) return;
    ensureCodexShell();
    injectMainSidebarButton();
    injectSettingsModalButton();
    if (nativePreview) return;
    const shell = document.querySelector('.agy-shell');
    if (shell && shell !== styledShell) applyTheme();
    hookSidebarScroll();
    hookShellMetrics();
    const st = getState();
    if (st.wpEnabled && st.performanceMode !== 'static' && st.liveWp?.id && !document.getElementById('agy-live-wp-layer') && buildMediaUrl(st.liveWp.id, st.liveWp.relFile)) {
      applyTheme();
    }
  }

  function scheduleTick() {
    if (stopped || window.__AGY_TICK_TIMER__) return;
    window.__AGY_TICK_TIMER__ = later(() => {
      window.__AGY_TICK_TIMER__ = 0;
      tick();
    }, 180);
  }

  clearTitleBarTimers();
  if (window.__AGY_TICK_RAF__) {
    cancelAnimationFrame(window.__AGY_TICK_RAF__);
    window.__AGY_TICK_RAF__ = 0;
  }
  if (window.__AGY_TICK_TIMER__) {
    cancelLater(window.__AGY_TICK_TIMER__);
    window.__AGY_TICK_TIMER__ = 0;
  }
  if (window.__AGY_SHELL_RO__) {
    try { window.__AGY_SHELL_RO__.disconnect(); } catch (e) {}
    window.__AGY_SHELL_RO__ = null;
  }
  if (window.__AGY_SCROLL_AC__) {
    try { window.__AGY_SCROLL_AC__.abort(); } catch (e) {}
  }
  window.__AGY_SCROLL_AC__ = listeners;
  window.__AGY_WORKSHOP__?.attachWallpaperDrop?.({
    getState, request: agyFetchJson, preserveStaticImages: true,
    apply(patch) {
      applyTheme(patch);
      if (nativePreview) setNativePreview(false);
    }
  }, listeners.signal);
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && String(e.key).toLowerCase() === 't') {
      e.preventDefault();
      const bd = document.getElementById('agy-custom-theme-modal-backdrop');
      if (bd && bd.style.display !== 'none') bd.querySelector('#agy-theme-modal-close-btn')?.click();
      else window.__ANTIGRAVITY_OPEN_THEME_MODAL__();
    }
  }, { signal: window.__AGY_SCROLL_AC__.signal });
  window.addEventListener('load', () => scheduleTitleBarSync(), { signal: window.__AGY_SCROLL_AC__.signal });
  function syncVideoPlaybackState() {
    const st = getState();
    const shouldPause = playbackPaused();
    if (activeMedia && st.liveWp?.type === 'web') {
      const frame = activeMedia.querySelector('iframe');
      if ((shouldPause && frame) || (!shouldPause && !frame && !mediaError)) {
        releaseMedia();
        applyTheme();
      }
      return;
    }
    if (window.__AGY_SCENE_ENGINE__) {
      if (shouldPause) window.__AGY_SCENE_ENGINE__.pause();
      else window.__AGY_SCENE_ENGINE__.resume();
    }
    const vid = document.getElementById('agy-live-wp-video');
    if (!vid) return;
    activeMedia?.syncVideoLoadTimeout?.();
    if (shouldPause && !vid.paused) {
      try { vid.pause(); } catch (e) {}
    } else if (!shouldPause && vid.paused && vid.getAttribute('src')) {
      const p = vid.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }
  window.addEventListener('focus', () => {
    syncTitleBarOverlay();
    syncVideoPlaybackState();
  }, { signal: window.__AGY_SCROLL_AC__.signal });
  window.addEventListener('blur', () => {
    syncVideoPlaybackState();
  }, { signal: window.__AGY_SCROLL_AC__.signal });
  document.addEventListener('visibilitychange', () => {
    syncVideoPlaybackState();
    if (!document.hidden && rotationDue && staticRotationKey) {
      rotationDue = false;
      scheduleStaticRotation(staticRotationKey, 0);
    }
    if (!document.hidden) syncTitleBarOverlay();
  }, { signal: window.__AGY_SCROLL_AC__.signal });
  document.querySelectorAll('[data-agy-scroll-bound]').forEach(el => delete el.dataset.agyScrollBound);
  document.querySelectorAll('[data-agy-tbo-mounted]').forEach(el => delete el.dataset.agyTboMounted);
  const staleBackdrop = document.getElementById('agy-custom-theme-modal-backdrop');
  const wasModalOpen = Boolean(staleBackdrop && staleBackdrop.style.display !== 'none');
  if (staleBackdrop) staleBackdrop.remove();
  const staleSidebarBtn = document.getElementById('agy-custom-theme-sidebar-btn');
  if (staleSidebarBtn) staleSidebarBtn.remove();
  const staleSettingsBtn = document.getElementById('agy-custom-theme-settings-btn');
  if (staleSettingsBtn) staleSettingsBtn.remove();

  window.__AGY_HOLE_EL__ = null;
  if (window.__AGY_MODAL_OBSERVER__) {
    window.__AGY_MODAL_OBSERVER__.disconnect();
  }
  window.__AGY_MODAL_OBSERVER__ = new MutationObserver(scheduleTick);
  window.__AGY_MODAL_OBSERVER__.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-has-browser-hole', 'data-browser-hole']
  });
  tick();
  if (wasModalOpen || reopenPanel) {
    openCustomThemeModal();
  }

  return 'Antigravity Custom Theme Engine Ready!';
})();
