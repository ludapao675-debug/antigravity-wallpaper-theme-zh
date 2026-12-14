'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require(process.env.WORKSHOP_PLAYWRIGHT || 'playwright')); } catch {}
const browserTest = { skip: !chromium && 'set WORKSHOP_PLAYWRIGHT to a Playwright module for browser verification' };
// Original 16×16, three-frame VP8 clip generated from two solid canvas fills.
const testClip = Buffer.from(
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAHnEU2bdLlNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgcFN' +
  'u4xTq4QcU7trU6yCAdXsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYRDna30TYCGQ2hyb21lV0GGQ2h' +
  'yb21lFlSua6mup9eBAXPFh4/jmO/7O4ODgQFV7oEBhoVWX1ZQOOCKsIEQuoEQU8CBAR9DtnUBAAAAAAABCOeBAKDkobmBAAAA8AIAnQEqEAAQAAAHCIWFiJmEiAEkEB' +
  'OtUB/AH8AQam2w/v6uLH/qC0NfL8aL/2Mx+0Z/jeB1oaampO6BAaWfEAIAnQEqEAAQAAAHCIWFiJmEiAEkEABgawD+/7qDAKDQoa+BAJ4A8QEAABAJIADAOcBBqf+' +
  'Wagbg/vpxH//eTRvx1df/vJr/99UqNEgv/75sAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABAAAD7gQCgy6GqgQE7APEBAAAQCSAAwDn/wan/lmoG4P7+rix/6gtD' +
  'Xy/Gi/9jMftGf43gdaGZppfugQGlktEBAAAQCSAAwADCwX+gAEAAAPuBnhxTu2uNu4uzgQC3hveBAfGBwQ==',
  'base64'
);
test('workshop supports media, palette, profiles, preview and modes from the keyboard at 320px', {
  skip: !chromium && 'set WORKSHOP_PLAYWRIGHT to a Playwright module for browser verification'
}, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
    await page.setContent('<main id="panel"></main>');
    await page.addInitScript(() => {});
    await page.evaluate(() => {
      window.state = { performanceMode: 'balanced', palette: null, dimming: 69, customWp: 'old-wallpaper' };
      window.native = false;
      window.video = { id: 'local-1', title: '测试视频', type: 'video', relFile: 'test.mp4' };
      window.options = {
        getState: () => window.state,
        apply: patch => Object.assign(window.state, patch),
        isNativePreview: () => window.native,
        setNativePreview: value => { window.native = value; },
        request: async url => {
          if (url.endsWith('/start')) return { ok: true, uploadId: 'test' };
          if (url.endsWith('/finish')) return { ok: true, item: window.video };
          if (url.endsWith('/list')) return { ok: true, items: window.state.liveWp ? [window.video] : [] };
          return { ok: true };
        }
      };
    });
    const source = path.resolve(__dirname, '../engine/workshop.js');
    if (require('node:fs').existsSync(source)) await page.addScriptTag({ path: source });
    assert.ok(await page.evaluate(() => !!window.__AGY_WORKSHOP__?.mount), 'workshop must expose mount');
    const mount = () => page.evaluate(() => window.__AGY_WORKSHOP__.mount(document.querySelector('main'), window.options));
    await mount();
    await page.getByRole('button', { name: '对比原生界面' }).press('Enter');
    assert.equal(await page.evaluate(() => window.native), true);
    await page.getByRole('button', { name: '恢复主题' }).press('Enter');
    await page.getByLabel('性能档位').selectOption('static');
    assert.equal(await page.evaluate(() => window.state.performanceMode), 'static');
    await page.getByLabel('性能档位').selectOption('quality');
    assert.equal(await page.evaluate(() => window.state.performanceMode), 'quality');
    await page.getByLabel('性能档位').selectOption('balanced');
    const image = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 4;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#184055'; ctx.fillRect(0, 0, 4, 4);
      return c.toDataURL().split(',')[1];
    });
    await page.getByLabel('选择取色图片').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
    await page.getByRole('button', { name: '应用配色' }).click();
    assert.deepEqual(await page.evaluate(() => [window.state.palette.primary, window.state.customWp]), ['#184055', 'old-wallpaper']);
    await page.getByLabel('选择壁纸文件').setInputFiles({ name: 'test.webm', mimeType: 'video/webm', buffer: testClip });
    await page.waitForFunction(() => window.state.liveWp?.id === 'local-1');
    assert.match(await page.getByAltText('所选壁纸预览').getAttribute('src'), /^data:image\/webp/);
    await page.getByRole('button', { name: '收藏视频' }).click();
    await page.getByLabel('预设名称', {exact: true}).fill('海岸');
    await page.getByRole('button', { name: '保存当前预设' }).click();
    await mount();
    await page.getByLabel('已存预设').selectOption({ label: '海岸' });
    await page.getByLabel('预设名称', {exact: true}).fill('海岸夜色');
    await page.getByRole('button', { name: '重命名' }).click();
    await page.getByRole('button', { name: '使用预设' }).click();
    assert.deepEqual(await page.evaluate(() => [window.state.workshop.profiles[0].name, window.state.workshop.favorites]), ['海岸夜色', ['local-1']]);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 JSON' }).click();
    const download = await downloadPromise;
    const exported = fs.readFileSync(await download.path());
    assert.equal(download.suggestedFilename(), '海岸夜色.json');
    assert.equal(JSON.parse(exported).name, '海岸夜色');
    assert.doesNotMatch(exported.toString(), /local-1|data:image/);
    await page.getByLabel('选择预设文件').setInputFiles({ name: 'foreign.json', mimeType: 'application/json', buffer: exported });
    assert.equal(await page.getByLabel('已存预设').inputValue(), '海岸夜色 (2)');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320));
    await page.getByRole('button', { name: '删除预设' }).click();
    assert.deepEqual(await page.evaluate(() => window.state.workshop.profiles.map(p => p.name)), ['海岸夜色']);
    await page.evaluate(base64 => {
      const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], 'wallpaper.png', { type: 'image/png' }));
      document.querySelector('.aw-drop').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }));
    }, image);
    await page.waitForFunction(() => window.state.liveWp === null && window.state.customWp.startsWith('data:image/webp'));
    assert.match(await page.getByText(/wallpaper.png.*4 × 4/).textContent(), /wallpaper.png/);
  } finally {
    await browser.close();
  }
});

async function loadRenderer(page, catalog = [], fonts = [], { imports = [], initialConfig = {}, extraThemes = {} } = {}) {
  await page.route('http://workshop.test/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<main class="agy-shell" style="width:100%;height:100vh"></main>'
  }));
  await page.goto('http://workshop.test/');
  await page.evaluate(({ items, fonts, imports, initialConfig }) => {
    window.__AGY_MEDIA_BASE__ = 'http://media.test/private';
    window.__AGY_INITIAL_CONFIG__ = initialConfig;
    window.bridgeCalls = [];
    window.agyBridgeCall = wire => {
      const { reqId, path, data } = JSON.parse(wire);
      window.bridgeCalls.push(path);
      let result;
      if (path === '/api/theme/static/import/start') {
        window.imageUpload = { ...data, chunks: [] };
        result = { ok: true, uploadId: 'still-66666666666666666666666666666666' };
      } else if (path === '/api/theme/static/import/append') {
        window.imageUpload.chunks.push(data.base64);
        result = { ok: true };
      } else if (path === '/api/theme/static/import/finish') {
        result = {
          ok: true, item: {
            id: data.uploadId, type: 'image', title: window.imageUpload.name,
            relFile: 'media' + window.imageUpload.name.slice(window.imageUpload.name.lastIndexOf('.'))
          }
        };
      } else if (path === '/api/theme/fonts') result = { ok: true, fonts };
      else result = { ok: true, items: path.startsWith('/api/we/list') ? items : path === '/api/theme/import/list' ? imports : [] };
      queueMicrotask(() => window.__AGY_BRIDGE_RESOLVE__(reqId, JSON.stringify(result)));
    };
    window.agySaveThemeConfig = value => { window.saved = JSON.parse(value); };
  }, { items: catalog, fonts, imports, initialConfig });
  await page.route('http://media.test/**', () => {});
  await page.route('http://media.test/private/assets/**', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkioAAAAASUVORK5CYII=', 'base64')
  }));
  await page.addScriptTag({ path: path.resolve(__dirname, '../engine/workshop.js') });
  const themes = JSON.stringify({
    '陆大炮 · 深海金': {
      primary: '#efc683', secondary: '#81b9d4', glow: '#111111', clearBackdrop: true,
      textColor: '#ffffff', wallpaper: 'agy-asset:wallpaper-abcdef0123456789.webp'
    },
    ...extraThemes
  });
  const source = fs.readFileSync(path.resolve(__dirname, '../engine/core.js'), 'utf8');
  await page.addScriptTag({ content: source.replace('/*__THEMES_PLACEHOLDER__*/{}', themes) });
}

test('the integrated workshop fits a 320px host, preserves the wallpaper and saves a release theme', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await loadRenderer(page);
    await page.keyboard.press('Alt+Shift+T');
    const box = await page.locator('#agy-custom-theme-modal-dialog').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320, JSON.stringify(box));
    await page.getByRole('button', { name: '对比原生界面' }).press('Enter');
    assert.equal(await page.locator('#antigravity-custom-theme-active').count(), 0);
    await page.getByRole('button', { name: '恢复主题' }).press('Enter');
    assert.match(await page.locator('.agy-shell').evaluate(shell => shell.style.getPropertyValue('--agy-static-wp')), /private\/assets\/wallpaper-abcdef0123456789\.webp/);
    await page.getByText('保存的主题预设', { exact: true }).click();
    await page.getByRole('button', { name: '使用预设' }).click();
    await page.getByLabel('预设名称', { exact: true }).fill('出厂配色');
    await page.getByRole('button', { name: '保存当前预设' }).click();
    await page.waitForFunction(() => window.saved?.workshop.profiles[0]?.name === '出厂配色', null, { timeout: 3000 });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('static wallpapers have their own tab and can change independently of the interface and typography', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
    const video = {
      id: 'import-44444444444444444444444444444444', title: '正在播放.webm',
      type: 'video', relFile: 'media.webm', previewFile: 'cover.webp'
    };
    await loadRenderer(page, [], ['SimSun'], {
      imports: [video], initialConfig: { liveWp: video, wpEnabled: true, fontSize: 17 },
      extraThemes: { 极夜: {
        primary: '#c3c5db', secondary: '#989ce9', glow: '#151520', clearBackdrop: true,
        textColor: '#ffffff', wallpaper: 'agy-asset:wallpaper-fedcba9876543210.webp'
      } }
    });
    await page.keyboard.press('Alt+Shift+T');
    const studio = page.locator('#agy-theme-scroll-container');
    assert.equal(await studio.getByLabel('正文字体').count(), 0);
    assert.equal(await studio.getByLabel('选择壁纸文件').count(), 0);
    assert.equal(await studio.getByLabel('性能档位').count(), 0);

    await page.getByRole('button', { name: '静态壁纸', exact: true }).click();
    const staticPane = page.locator('#agy-view-static');
    await staticPane.getByRole('button', { name: '极夜', exact: true }).click();
    await page.waitForFunction(() => window.saved?.wallpaperTheme === '极夜');
    assert.deepEqual(await page.evaluate(() => [window.saved.liveWp, window.saved.themeName, window.saved.fontSize]),
      [null, '陆大炮 · 深海金', 17]);
    assert.match(await staticPane.locator('#agy-sw-image').getAttribute('src'), /wallpaper-fedcba9876543210.webp$/);

    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 4;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#cc7848';
      ctx.fillRect(0, 0, 4, 4);
      return canvas.toDataURL().split(',')[1];
    });
    const picker = page.waitForEvent('filechooser');
    await staticPane.getByRole('button', { name: '选择图片' }).click();
    await (await picker).setFiles({ name: '夕阳.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => window.saved?.staticWallpaper?.id.startsWith('still-'));
    assert.match(await staticPane.locator('#agy-sw-image').getAttribute('src'), /\/still-[a-f\d]{32}\/media\.png$/);
    assert.equal((await page.evaluate(() => window.imageUpload.chunks)).join(''), png);
    await staticPane.getByRole('button', { name: '隐藏壁纸' }).click();
    await page.waitForFunction(() => window.saved?.wpEnabled === false);
    await staticPane.getByRole('button', { name: '使用静态壁纸' }).click();
    await page.waitForFunction(() => window.saved?.wpEnabled === true);
    assert.match(await staticPane.locator('#agy-sw-image').getAttribute('src'), /\/media\.png$/);
    assert.ok(await page.evaluate(() => {
      const body = document.querySelector('#agy-theme-modal-body');
      return body.scrollWidth <= body.clientWidth;
    }));
    assert.equal(await page.evaluate(() => window.bridgeCalls.some(route => route.startsWith('/api/we/list'))), false);

    await page.getByRole('button', { name: '字体排版', exact: true }).click();
    assert.ok(await page.locator('#agy-view-typo').getByLabel('正文字体').isVisible());
    await page.getByRole('button', { name: '界面设置', exact: true }).click();
    assert.equal(await studio.getByLabel('正文字体').count(), 0);
    const uploaded = await page.evaluate(() => window.saved.staticWallpaper);
    await studio.getByRole('button', { name: '极夜', exact: true }).click();
    await page.waitForFunction(() => window.saved?.themeName === '极夜');
    await studio.getByText('完整备份与恢复', { exact: true }).click();
    await studio.getByRole('button', { name: '还原界面外观' }).click();
    await page.waitForFunction(() => window.saved?.themeName === '陆大炮 · 深海金');
    assert.deepEqual(await page.evaluate(() => [window.saved.staticWallpaper, window.saved.fontSize]), [uploaded, 17]);

    await page.getByRole('button', { name: '动态壁纸', exact: true }).click();
    await page.locator(`[data-we-id="${video.id}"]`).click();
    await page.waitForFunction(id => window.saved?.workshop.recent.includes(id), video.id);
    await page.getByText('最近与收藏', { exact: true }).click();
    assert.equal(await page.getByLabel('已导入的视频').inputValue(), video.id);
    await page.getByRole('button', { name: '收藏视频' }).click();
    await page.waitForFunction(id => window.saved?.workshop.favorites.includes(id), video.id);
    assert.ok(await page.locator('#agy-view-we').getByLabel('性能档位').isVisible());
  } finally {
    await browser.close();
  }
});

test('static layout, folder navigation and random rotation work after closing the studio', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
    await loadRenderer(page);
    const first = 'folder-11111111111111111111111111111111';
    const next = 'folder-22222222222222222222222222222222';
    const broken = 'folder-33333333333333333333333333333333';
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#eda14d';
      ctx.fillRect(0, 0, 240, 160);
      return canvas.toDataURL().split(',')[1];
    });
    await page.route('http://media.test/private/we/folder-*/image', route => route.fulfill({
      contentType: 'image/png', body: route.request().url().includes(broken) ? 'invalid image' : Buffer.from(image, 'base64')
    }));
    await page.evaluate(({ first, next, broken }) => {
      const fallback = window.agyBridgeCall;
      const items = [
        { id: first, title: '01.png', relFile: 'image' },
        { id: broken, title: '02.png', relFile: 'image' },
        { id: next, title: '03.png', relFile: 'image' }
      ];
      let picked = false;
      window.agyBridgeCall = wire => {
        const { reqId, path } = JSON.parse(wire);
        if (path === '/api/theme/static/pick-folder') picked = true;
        else if (!path.startsWith('/api/theme/static/folder')) return fallback(wire);
        const result = { ok: true, name: picked ? '旅行相册' : '', items: picked ? items : [] };
        queueMicrotask(() => window.__AGY_BRIDGE_RESOLVE__(reqId, JSON.stringify(result)));
      };
    }, { first, next, broken });
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: '静态壁纸', exact: true }).click();
    await page.getByLabel('定时轮换').selectOption('2');
    await page.waitForFunction(() => window.saved?.staticInterval === 2);
    await page.getByRole('button', { name: '选择轮换文件夹' }).click();
    await page.waitForFunction(id => window.saved?.staticWallpaper?.id === id, first);
    await page.getByRole('button', { name: '停止轮换' }).click();
    await page.waitForFunction(() => window.saved?.staticInterval === 0);
    const card = id => page.locator('[data-sw-image="' + id + '"]');
    assert.equal(await card(first).getAttribute('aria-pressed'), 'true');
    await card(broken).click();
    await card(broken).getByText('读取失败', { exact: true }).waitFor();
    assert.equal(await card(first).getAttribute('aria-pressed'), 'true');
    const layout = page.getByRole('group', { name: '铺放方式' });
    await layout.getByRole('button', { name: '完整适应' }).click();
    assert.match(await page.locator('.agy-shell').evaluate(el => getComputedStyle(el).backgroundSize), /, contain$/);
    await layout.getByRole('button', { name: '只缩不放' }).click();
    await page.waitForFunction(() => document.querySelector('.agy-shell').style.getPropertyValue('--agy-static-pixels') === '240px 160px');
    await page.getByRole('button', { name: '右下', exact: true }).click();
    assert.match(await page.locator('.agy-shell').evaluate(el => getComputedStyle(el).backgroundPosition), /, 100% 100%$/);
    await layout.getByRole('button', { name: '原始像素平铺' }).click();
    await page.waitForFunction(() => document.querySelector('.agy-shell').style.getPropertyValue('--agy-static-pixels') === '240px 160px');
    assert.match(await page.locator('.agy-shell').evaluate(el => getComputedStyle(el).backgroundRepeat), /, repeat$/);
    await page.getByRole('button', { name: '下一张' }).click();
    await card(next).and(page.locator('[aria-pressed=true]')).waitFor();
    await page.getByRole('button', { name: '随机一张' }).click();
    await card(first).and(page.locator('[aria-pressed=true]')).waitFor();
    await page.getByRole('button', { name: '收藏 01.png', exact: true }).click();
    await page.getByRole('button', { name: '收藏 03.png', exact: true }).click();
    await page.getByRole('button', { name: '收藏', exact: true }).click();
    assert.equal(await page.locator('[data-sw-image]').count(), 2);
    await page.getByRole('searchbox', { name: '搜索静态壁纸' }).fill('03');
    assert.equal(await page.locator('[data-sw-image]').count(), 1);
    await page.getByRole('searchbox', { name: '搜索静态壁纸' }).fill('');
    await page.getByLabel('轮换来源').selectOption('favorites');
    await page.evaluate(() => window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({
      liveWp: { id: '123', type: 'video', relFile: 'clip.mp4', title: '测试动态壁纸' }
    }));
    await page.locator('#agy-sw-layout-status').getByText(/应用到主界面/).waitFor();
    const previewShade = () => page.locator('#agy-sw-preview').evaluate(preview =>
      preview.style.getPropertyValue('--agy-sw-preview-shade'));
    const shade = await previewShade();
    await page.locator('#agy-dim-slider').press('ArrowLeft');
    assert.notEqual(await previewShade(), shade);
    await page.getByLabel('轮换顺序').selectOption('sequence');
    await page.getByRole('button', { name: '开始轮换（每 5 分钟）' }).click();
    await page.waitForFunction(id => window.saved?.staticWallpaper?.id === id && window.saved?.liveWp === null &&
      window.saved?.staticInterval === 5, first);
    assert.equal(await page.locator('#agy-sw-layout-status').isVisible(), false);
    await page.getByLabel('轮换顺序').selectOption('random');
    await page.getByRole('button', { name: '重置取景' }).click();
    await page.getByRole('slider', { name: '取景缩放' }).press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.agy-shell').style.getPropertyValue('--agy-static-pixels').length > 0);
    await page.clock.install();
    await page.getByLabel('定时轮换').selectOption('1');
    await page.clock.runFor(160);
    assert.deepEqual(await page.evaluate(() => [window.saved.staticInterval, window.saved.staticOrder, window.saved.staticPlaylist,
      window.saved.staticFavorites, window.saved.staticScale]), [1, 'random', 'favorites', [first, next], 105]);
    await page.keyboard.press('Escape');
    await page.clock.fastForward(61000);
    await page.clock.runFor(300);
    await page.waitForFunction(id => window.saved?.staticWallpaper?.id === id, next);
    assert.equal(await page.locator('#agy-custom-theme-modal-backdrop').isVisible(), false);
  } finally {
    await browser.close();
  }
});

test('file drops route by destination with the workshop closed or open', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await loadRenderer(page);
    await page.evaluate(() => {
      document.querySelector('.agy-shell').innerHTML = `
        <main id="chat-background"></main>
        <section class="surface-composer"><div class="surface-composer-card">
          <div id="prompt" contenteditable="true" role="textbox"></div>
          <div id="attachment-area"></div>
        </div></section>`;
      window.nativeDrops = [];
      document.addEventListener('drop', event => window.nativeDrops.push(event.target.id));
      window.sendFile = async (id, type = 'image/png') => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 4;
        canvas.getContext('2d').fillRect(0, 0, 4, 4);
        const media = await new Promise(resolve => canvas.toBlob(resolve));
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(type === 'image/png'
          ? new File([media], 'background.png', { type })
          : new File(['notes'], 'notes.txt', { type }));
        const node = document.getElementById(id);
        const over = new DragEvent('dragover', { dataTransfer, bubbles: true, cancelable: true });
        node.dispatchEvent(over);
        window.dragAccepted = over.defaultPrevented;
        const drop = new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true });
        node.dispatchEvent(drop);
        return drop.defaultPrevented;
      };
    });
    assert.equal(await page.evaluate(() => window.sendFile('prompt')), false);
    assert.equal(await page.evaluate(() => window.dragAccepted), false);
    assert.equal(await page.evaluate(() => window.sendFile('chat-background', 'text/plain')), false);
    assert.equal(await page.evaluate(() => window.sendFile('chat-background')), true);
    assert.equal(await page.evaluate(() => window.dragAccepted), true);
    await page.waitForFunction(() => window.saved?.staticWallpaper?.id.startsWith('still-'), null, { timeout: 3000 });
    assert.deepEqual(await page.evaluate(() => window.nativeDrops), ['prompt', 'chat-background']);

    await page.keyboard.press('Alt+Shift+T');
    assert.equal(await page.evaluate(() => window.sendFile('attachment-area')), false);
    assert.equal(await page.evaluate(() => window.sendFile('chat-background')), true);
    assert.deepEqual(await page.evaluate(() => window.nativeDrops), ['prompt', 'chat-background', 'attachment-area']);
  } finally {
    await browser.close();
  }
});

test('a video dropped on the main interface goes to the wallpaper import bridge', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage();
    await loadRenderer(page);
    await page.evaluate(bytes => {
      const item = { id: 'local-1', title: 'sample', type: 'video', relFile: 'sample.webm' };
      window.received = [];
      window.agyBridgeCall = raw => {
        const { reqId, path } = JSON.parse(raw);
        window.received.push(path);
        const result = path.endsWith('/start') ? { ok: true, uploadId: 'upload-1' }
          : path.endsWith('/finish') ? { ok: true, item } : { ok: true };
        queueMicrotask(() => window.__AGY_BRIDGE_RESOLVE__(reqId, JSON.stringify(result)));
      };
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], 'sample.webm', { type: 'video/webm' }));
      const drop = new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true });
      document.querySelector('.agy-shell').dispatchEvent(drop);
      window.dropHandled = drop.defaultPrevented;
    }, [...testClip]);
    assert.equal(await page.evaluate(() => window.dropHandled), true);
    await page.waitForFunction(() => window.saved?.liveWp?.id === 'local-1', null, { timeout: 3500 });
    assert.deepEqual(await page.evaluate(() => window.received), [
      '/api/theme/import/start', '/api/theme/import/append', '/api/theme/import/finish'
    ]);
    assert.deepEqual(await page.evaluate(() => window.saved.workshop.recent), ['local-1']);
  } finally {
    await browser.close();
  }
});

test('the wallpaper tab scans on demand, debounces search and preserves rendered cards on selection', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1350, height: 800 } });
    await loadRenderer(page, Array.from({ length: 100 }, (_, i) => ({
      id: 'catalog-' + i, title: 'Wallpaper ' + i, type: 'video', relFile: 'clip.mp4', previewFile: 'cover.png',
      mtimeMs: 100 - i
    })));
    await page.keyboard.press('Alt+Shift+T');
    assert.equal(await page.evaluate(() => window.bridgeCalls.some(path => path.startsWith('/api/we/list'))), false);
    await page.getByRole('button', { name: /动态壁纸/ }).click();
    const cards = page.locator('.agy-we-card');
    await cards.first().waitFor();
    assert.ok(await cards.count() < 100);
    const thumbnails = await cards.locator('img[src]').count();
    assert.ok(thumbnails > 0 && thumbnails < await cards.count());
    await page.evaluate(() => { window.firstCard = document.querySelector('.agy-we-card'); });
    await cards.first().click();
    assert.equal(await cards.first().getAttribute('aria-pressed'), 'true');
    assert.ok(await page.evaluate(() => document.querySelector('.agy-we-card') === window.firstCard));
    const search = page.locator('#agy-we-search');
    await search.fill('Wallpaper 99');
    assert.ok(await cards.count() > 1);
    await page.waitForFunction(() => document.querySelectorAll('.agy-we-card').length === 1);
    assert.match(await cards.first().textContent(), /Wallpaper 99/);
  } finally {
    await browser.close();
  }
});

test('the dynamic wallpaper tab lists the current local video and keeps playback controls reachable', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
    const local = {
      id: 'import-11111111111111111111111111111111', title: '光影樱落.mp4',
      type: 'video', relFile: 'media.mp4', size: 50331648
    };
    await loadRenderer(page, [], [], { imports: [local], initialConfig: { liveWp: local, wpEnabled: true } });
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: /动态壁纸/ }).click();
    const card = page.locator('.agy-we-card');
    await card.first().waitFor({ timeout: 2800 });
    assert.equal(await card.count(), 1);
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#agy-we-current').textContent(), /光影樱落.*本地视频.*48 MB/s);
    assert.doesNotMatch(await page.locator('#agy-view-we').textContent(), /4K|★★★★★|壁纸作者|17 MB/);
    assert.equal(await page.locator('#agy-insp-steam-btn').count(), 0);
    assert.ok(await page.getByLabel('播放速度', { exact: true }).isVisible());
    assert.ok(await page.evaluate(() => {
      const modal = document.getElementById('agy-theme-modal-body');
      return modal.scrollWidth <= modal.clientWidth && getComputedStyle(document.getElementById('agy-we-inspector')).overflowY === 'visible';
    }));
    await page.getByLabel('搜索壁纸').fill('没找到');
    await page.getByRole('button', { name: '清除筛选' }).click();
    assert.equal(await card.count(), 1);
    await page.getByRole('button', { name: '切回静态' }).click();
    assert.equal(await card.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByLabel('播放速度', { exact: true }).isVisible(), false);
    await card.click();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
  } finally {
    await browser.close();
  }
});

test('a video imported from the wallpaper tab appears in the library even if Steam is unavailable', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1061, height: 662 } });
    await loadRenderer(page);
    await page.evaluate(() => {
      const fallback = window.agyBridgeCall;
      const items = [];
      window.agyBridgeCall = raw => {
        const { reqId, path, data } = JSON.parse(raw);
        let result;
        if (path.startsWith('/api/we/list?')) result = { ok: false, error: 'Steam is unavailable' };
        else if (path === '/api/theme/import/list') result = { ok: true, items: [...items] };
        else if (path === '/api/theme/import/start') result = { ok: true, uploadId: 'upload-1' };
        else if (path === '/api/theme/import/append') result = { ok: true };
        else if (path === '/api/theme/import/finish') {
          const item = {
            id: 'import-22222222222222222222222222222222', title: '新壁纸.webm', type: 'video',
            relFile: 'media.webm', previewFile: 'cover.webp'
          };
          window.uploadedCover = data.cover;
          items.push(item);
          result = { ok: true, item };
        } else return fallback(raw);
        queueMicrotask(() => window.__AGY_BRIDGE_RESOLVE__(reqId, JSON.stringify(result)));
      };
    });
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: /动态壁纸/ }).click();
    await page.getByText('暂时无法读取壁纸库', { exact: true }).waitFor();
    const dialog = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '导入视频' }).click();
    const chooser = await dialog;
    await chooser.setFiles({ name: '新壁纸.webm', mimeType: 'video/webm', buffer: testClip });
    const card = page.locator('.agy-we-card');
    await card.first().waitFor({ timeout: 4000 });
    assert.equal(await card.count(), 1);
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#agy-we-import-status').textContent(), /已应用壁纸/);
    assert.match(await page.locator('#agy-we-status').textContent(), /创意工坊暂时无法读取/);
    assert.match(await page.locator('#agy-we-current-cover img').getAttribute('src'), /\/cover\.webp$/);
    await page.waitForFunction(() => window.saved?.liveWp?.id === 'import-22222222222222222222222222222222');
    const persisted = await page.evaluate(() => ({ cover: window.uploadedCover, inlinePoster: window.saved.liveWp.posterData }));
    assert.equal(Buffer.from(persisted.cover, 'base64').toString('ascii', 8, 12), 'WEBP');
    assert.equal(persisted.inlinePoster, undefined);
    const speed = page.getByLabel('播放速度', { exact: true });
    await speed.fill('125');
    await page.waitForFunction(() => window.saved?.liveWp?.settings?.speed === 125);
    assert.match(await page.locator('#agy-insp-speed-val').textContent(), /125%/);
  } finally {
    await browser.close();
  }
});

test('legacy covers are backfilled, mouse motion is opt-in, and deleting an active local video requires confirmation', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1061, height: 662 } });
    const local = {
      id: 'import-33333333333333333333333333333333', title: '本地旧视频.webm',
      type: 'video', relFile: 'media.webm', size: testClip.length
    };
    const steam = { id: '123', title: 'Steam 素材', type: 'video', relFile: 'clip.mp4' };
    await loadRenderer(page, [steam], [], { imports: [local], initialConfig: { liveWp: local, wpEnabled: true, performanceMode: 'quality' } });
    await page.route('http://media.test/private/we/**/media.webm', route => route.fulfill({
      contentType: 'video/webm', headers: { 'Access-Control-Allow-Origin': 'http://workshop.test' }, body: testClip
    }));
    await page.evaluate(legacy => {
      const fallback = window.agyBridgeCall;
      let item = legacy;
      window.deletions = 0;
      window.agyBridgeCall = raw => {
        const { reqId, path, data } = JSON.parse(raw);
        let result;
        if (path === '/api/theme/import/list') result = { ok: true, items: item ? [{ ...item }] : [] };
        else if (path === '/api/theme/import/cover') {
          window.generatedCover = data;
          item = { ...item, previewFile: 'cover.webp' };
          result = { ok: true, previewFile: 'cover.webp' };
        } else if (path === '/api/theme/import/delete') {
          window.deletions++;
          window.requestedDeletion = data;
          window.playbackReleased = !document.getElementById('agy-live-wp-video');
          if (window.deletions === 1) result = { ok: false, error: 'Fixture failure' };
          else {
            item = null;
            result = { ok: true, removed: true };
          }
        } else return fallback(raw);
        queueMicrotask(() => window.__AGY_BRIDGE_RESOLVE__(reqId, JSON.stringify(result)));
      };
    }, local);
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: /动态壁纸/ }).click();
    const remove = page.getByRole('button', { name: '删除 本地旧视频.webm' });
    await remove.waitFor();
    assert.equal(await page.locator('.we-delete-video').count(), 1);
    await page.waitForFunction(() => window.generatedCover?.cover, null, { timeout: 5500 });
    const generated = await page.evaluate(() => window.generatedCover);
    assert.equal(generated.id, local.id);
    assert.equal(Buffer.from(generated.cover, 'base64').toString('ascii', 8, 12), 'WEBP');
    assert.match(await page.locator('#agy-we-current-cover img').getAttribute('src'), /\/cover\.webp$/);
    await page.getByText('更多画面设置', { exact: true }).click();
    const follow = page.getByRole('checkbox', { name: '跟随鼠标' });
    assert.equal(await follow.isChecked(), false);
    assert.equal(await page.evaluate(() => window.__AGY_WE_PARALLAX_ON__), false);
    await follow.check();
    assert.equal(await page.evaluate(() => window.__AGY_WE_PARALLAX_ON__), true);
    await remove.click();
    const confirm = page.getByRole('dialog', { name: '删除本地视频' });
    await confirm.waitFor();
    await page.keyboard.press('Escape');
    await confirm.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.deletions), 0);
    await remove.click();
    await confirm.getByRole('button', { name: '删除副本' }).click();
    await page.getByText('删除失败，请刷新后重试。', { exact: true }).waitFor();
    assert.equal(await page.locator(`[data-we-id="${local.id}"]`).getAttribute('aria-pressed'), 'true');
    await remove.click();
    await confirm.getByRole('button', { name: '删除副本' }).click();
    await page.getByText('已删除本地视频副本。', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => [window.requestedDeletion, window.playbackReleased]), [{ id: local.id }, true]);
    assert.equal(await page.locator('#agy-we-now-title').textContent(), '静态壁纸');
    assert.equal(await page.locator('.agy-we-card').count(), 1);
    assert.match(await page.locator('.agy-we-card').textContent(), /Steam 素材/);
    await page.waitForFunction(() => window.saved?.liveWp === null);
  } finally {
    await browser.close();
  }
});

test('brightness drag uses preview variables and replaces the stylesheet once on release', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await loadRenderer(page);
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: '静态壁纸', exact: true }).click();
    const counts = await page.evaluate(async () => {
      const slider = document.querySelector('#agy-dim-slider');
      let writes = 0;
      const observer = new MutationObserver(records => { writes += records.length; });
      observer.observe(document.getElementById('antigravity-custom-theme-active'), {childList:true});
      for (let i = 0; i < 40; i++) {
        slider.value = String(22 + i);
        slider.dispatchEvent(new Event('input', {bubbles:true}));
      }
      await new Promise(requestAnimationFrame);
      const previewWrites = writes;
      slider.dispatchEvent(new Event('change', {bubbles:true}));
      await new Promise(requestAnimationFrame);
      observer.disconnect();
      return [previewWrites, writes - previewWrites];
    });
    assert.deepEqual(counts, [0, 1]);
  } finally {
    await browser.close();
  }
});

test('typography sliders preview without rebuilding the theme and save on release', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await loadRenderer(page, [], ['Microsoft YaHei', 'SimSun']);
    await page.evaluate(() => {
      const article = document.createElement('article');
      article.dataset.mainContentBody = 'true';
      article.innerHTML = '<p id="sample">中文排版测试。English sample.</p>';
      document.querySelector('.agy-shell').append(article);
    });
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: '字体排版', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('option[value="sys:SimSun"]'));
    const measurement = await page.evaluate(async () => {
      const sample = document.querySelector('#sample');
      const input = document.querySelector('[data-key=fontSize]');
      const fontOption = document.querySelector('option[value="sys:SimSun"]');
      let themeWrites = 0;
      const observer = new MutationObserver(records => { themeWrites += records.length; });
      observer.observe(document.getElementById('antigravity-custom-theme-active'), {childList:true});
      const sizes = [];
      for (const px of [17, 19, 14, 16]) {
        input.value = String(px);
        input.dispatchEvent(new Event('input', {bubbles:true}));
        await new Promise(requestAnimationFrame);
        sizes.push(getComputedStyle(sample).fontSize);
      }
      const savedWhileDragging = localStorage.getItem('agy_font_size_v1');
      input.dispatchEvent(new Event('change', {bubbles:true}));
      await new Promise(requestAnimationFrame);
      observer.disconnect();
      return { sizes, themeWrites, savedWhileDragging, fontOptionReused: fontOption.isConnected };
    });
    assert.deepEqual(measurement, {
      sizes: ['17px', '19px', '14px', '16px'], themeWrites: 0, savedWhileDragging: null, fontOptionReused: true
    });
    await page.waitForFunction(() => window.saved?.fontSize === 16, null, { timeout: 2500 });
    const font = page.getByLabel('正文字体');
    const simSun = page.locator('option[value="sys:SimSun"]');
    await font.selectOption('sys:SimSun');
    await page.locator('[data-key=fontSearch]').fill('YaHei');
    assert.equal(await simSun.count(), 1);
    await font.selectOption('host');
    assert.equal(await simSun.count(), 0);
  } finally {
    await browser.close();
  }
});

test('typography controls update the host stylesheet and keep the panel inside 320px', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
    await loadRenderer(page);
    await page.keyboard.press('Alt+Shift+T');
    await page.getByRole('button', { name: '字体排版', exact: true }).click();
    await page.getByLabel('正文字体').selectOption('songti');
    const setRange = (label, value) => page.getByLabel(label).evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    await setRange('字号', 16);
    await setRange('行高', 1.6);
    await setRange('对话列宽', 900);
    await page.waitForFunction(() => {
      const css = document.getElementById('antigravity-custom-theme-typography')?.textContent || '';
      return css.includes('max-width: 900px') && css.includes('font-size: 16px');
    }, null, { timeout: 3000 });
    const css = await page.evaluate(() => document.getElementById('antigravity-custom-theme-typography').textContent);
    assert.match(css, /SimSun/);
    assert.match(css, /line-height: 1.6/);
    assert.match(css, /monospace/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320));
  } finally {
    await browser.close();
  }
});

test('the current video survives palette changes and a ready frame covers the latest pending video', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage();
    await loadRenderer(page);
    await page.evaluate(() => {
      HTMLMediaElement.prototype.play = function () {
        this.playCalls = (this.playCalls || 0) + 1;
        return Promise.resolve();
      };
      const set = id => window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({ liveWp: { id, type: 'video', relFile: 'clip.mp4' } });
      const current = () => document.querySelector('#agy-live-wp-video');
      set('one');
      window.first = current();
      window.first.dispatchEvent(new Event('loadeddata'));
      window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({ palette: { primary: '#fffefe', secondary: '#222211' } });
      window.palettePreserved = window.first === current();
      window.firstPlayCalls = window.first.playCalls;
      set('two');
      window.second = current();
      set('three');
      window.third = current();
      window.second.dispatchEvent(new Event('loadeddata'));
    });
    assert.deepEqual(await page.evaluate(() => ({
      palettePreserved: window.palettePreserved,
      visibleFirst: window.first.isConnected && window.first.style.opacity === '1',
      pausedFirst: window.first.muted && window.first.playCalls === window.firstPlayCalls,
      releasedSecond: !window.second.isConnected && !window.second.hasAttribute('src'),
      waitingThird: window.third.style.opacity === '0' && window.third.playCalls > 0
    })), { palettePreserved: true, visibleFirst: true, pausedFirst: true, releasedSecond: true, waitingThird: true });
    await page.evaluate(() => window.third.dispatchEvent(new Event('loadeddata')));
    assert.deepEqual(await page.evaluate(() => [
      document.querySelectorAll('#agy-live-wp-layer video').length,
      window.first.isConnected, window.first.hasAttribute('src'), window.third.style.opacity
    ]), [1, false, false, '1']);
    await page.evaluate(() => window.third.dispatchEvent(new Event('error')));
    assert.equal(await page.locator('#agy-live-wp-video').count(), 0);
    assert.match(await page.locator('.agy-shell').evaluate(shell => shell.style.getPropertyValue('--agy-static-wp')), /private\/assets/);
  } finally {
    await browser.close();
  }
});

test('rotation starts from another wallpaper, skips consecutive failures and catches up on restore', browserTest, async () => {
  const browser = await chromium.launch({ executablePath: process.env.WORKSHOP_CHROME });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await loadRenderer(page);
    const items = ['1','2','3','4','5'].map(n => ({id:'folder-'+n.repeat(32),title:n+'.png',relFile:'image'}));
    await page.route('http://media.test/private/we/folder-*/image', route => route.fulfill({
      contentType:'image/png', body: [items[0],items[4]].some(i=>route.request().url().includes(i.id))
        ? Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkioAAAAASUVORK5CYII=','base64') : 'broken'
    }));
    await page.evaluate(items => {
      const fallback = window.agyBridgeCall;
      window.agyBridgeCall = wire => {
        const {reqId,path} = JSON.parse(wire);
        if (path !== '/api/theme/static/folder') return fallback(wire);
        queueMicrotask(()=>window.__AGY_BRIDGE_RESOLVE__(reqId,JSON.stringify({ok:true,name:'album',items})));
      };
    },items);
    await page.keyboard.press('Alt+Shift+T');
    await page.locator('#agy-tab-static-btn').click();
    await page.locator('[data-sw-image="'+items[0].id+'"]').waitFor();
    await page.getByLabel('轮换顺序').selectOption('sequence');
    await page.locator('#agy-sw-next').click();
    const selected = i => page.waitForFunction(id=>window.saved?.staticWallpaper?.id===id,items[i].id);
    await selected(0);
    await page.locator('#agy-sw-next').click();
    await selected(4);
    await page.locator('#agy-sw-prev').click();
    await selected(0);
    await page.evaluate(()=>window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({liveWp:{id:'123',type:'video',relFile:'clip.mp4',title:'test'}}));
    await page.clock.install();
    await page.getByLabel('定时轮换').selectOption('1');
    await page.waitForFunction(()=>window.saved?.staticInterval===1 && !window.saved.liveWp);
    await page.keyboard.press('Escape');
    const hide = hidden=>page.evaluate(hidden=>{
      Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    },hidden);
    await hide(true);
    await page.clock.fastForward(61000);
    assert.equal(await page.evaluate(()=>window.saved.staticWallpaper.id),items[0].id);
    await hide(false);
    await selected(4);
    await page.clock.fastForward(61000);
    await selected(0);
  } finally {await browser.close();}
});
