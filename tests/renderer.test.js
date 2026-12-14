const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../engine/core.js'), 'utf8')
  .replace('/*__THEMES_PLACEHOLDER__*/{}', JSON.stringify({ Default: { primary: '#c7acfc', clearBackdrop: true } }))
  .replace("return 'Antigravity Custom Theme Engine Ready!';",
    'window.testApi = { getState, agyFetchJson, setNativePreview, syncPrebakedGlass };');

function boot(initial = {}) {
  const nodes = new Map();
  const storage = new Map();
  const timers = new Map();
  const observers = [];
  const messages = [];
  let seq = 0;
  const document = Object.assign(new EventTarget(), {
    createElement: () => ({ style: {}, remove() { nodes.delete(this.id); } }),
    getElementById: id => nodes.get(id),
    querySelector: () => null, querySelectorAll: () => [],
    body: {}, head: { appendChild(el) { nodes.set(el.id, el); } },
    hasFocus: () => true
  });
  const window = Object.assign(new EventTarget(), {
    __AGY_INITIAL_CONFIG__: initial, __AGY_MEDIA_BASE__: 'http://127.0.0.1:12345/private',
    agyBridgeCall: msg => messages.push(JSON.parse(msg))
  });
  class Observer {
    constructor(cb) { this.cb = cb; observers.push(this); }
    observe() {} disconnect() { this.disconnected = true; }
  }
  const schedule = (cb) => { timers.set(++seq, cb); return seq; };
  const globals = { window, document, localStorage: {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => storage.set(k, String(v))
  }, AbortController, MutationObserver: Observer, setTimeout: schedule, clearTimeout: id => timers.delete(id),
    requestAnimationFrame: schedule, cancelAnimationFrame: id => timers.delete(id) };
  vm.runInNewContext(source, globals);
  return { window, document, nodes, timers, observers, messages, globals };
}

test('studio settings survive unrelated changes, native preview and legacy config sync', () => {
  const {window, nodes} = boot({customWp: 'first'});
  const api = window.testApi;
  assert.equal(api.getState().performanceMode, 'balanced');
  const workshop = {profiles: [{name: 'dusk', settings: {dimming: 55}}], favorites: ['a'], recent: ['a','b']};
  const palette = {primary:'#de009b', secondary:'#adec68'};
  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({customWp:'', palette, workshop, performanceMode:'static'});
  api.setNativePreview(true);
  assert.equal(nodes.has('antigravity-custom-theme-active'), false);
  window.__ANTIGRAVITY_SYNC_EXTERNAL_CONFIG__({dimming:50});
  assert.equal(nodes.has('antigravity-custom-theme-active'), false);
  api.setNativePreview(false);
  assert.ok(nodes.get('antigravity-custom-theme-active').textContent.includes('#de009b'));
  assert.equal(api.getState().customWp, '');
  assert.deepEqual(JSON.parse(JSON.stringify(api.getState().workshop)), workshop);
  assert.equal(api.getState().performanceMode, 'static');
  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({performanceMode:'other',palette:{primary:'bogus', secondary:'#ffdddd'}});
  assert.equal(api.getState().palette, null);
  assert.equal(api.getState().performanceMode, 'balanced');
});

test('typography settings normalize, persist and reach the host stylesheet', () => {
  const {window, nodes} = boot({fontSize: 16, lineHeight: 1.6, chatWidth: 900, fontFamily: 'songti'});
  const api = window.testApi;
  assert.equal(api.getState().fontSize, 16);
  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({letterSpacing: 0.5, paragraphSpacing: 12});
  const css = nodes.get('antigravity-custom-theme-typography').textContent;
  assert.match(css, /SimSun/);
  assert.match(css, /font-size: 16px/);
  assert.match(css, /line-height: 1.6/);
  assert.match(css, /letter-spacing: 0.5px/);
  assert.match(css, /margin-bottom: 12px/);
  assert.match(css, /max-width: 900px/);
  assert.match(css, /monospace/);
  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({fontSize: 999, fontFamily: 'bogus', chatWidth: -5});
  const st = api.getState();
  assert.equal(st.fontSize, 0);
  assert.equal(st.fontFamily, 'host');
  assert.equal(st.chatWidth, 0);
  assert.doesNotMatch(nodes.get('antigravity-custom-theme-typography').textContent, /max-width: 900px/);
  api.setNativePreview(true);
  assert.equal(nodes.has('antigravity-custom-theme-typography'), false);
  api.setNativePreview(false);
  assert.match(nodes.get('antigravity-custom-theme-typography').textContent, /line-height: 1.6/);
  window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__({lineHeight: 0, letterSpacing: 0, paragraphSpacing: 0});
  assert.equal(nodes.has('antigravity-custom-theme-typography'), false);
});

test('bridge sends control payload privately and releases outstanding calls on teardown', async () => {
  const {window, messages, timers} = boot();
  const data = {name:'sample.mp4'};
  const operation = window.testApi.agyFetchJson('/api/import/begin', data);
  assert.deepEqual(messages.at(-1).data, data);
  window.__AGY_BRIDGE_RESOLVE__(messages.at(-1).reqId, '{"ok":true}');
  assert.equal((await operation).ok,true);
  const pending = window.testApi.agyFetchJson('/api/we/list');
  window.__ANTIGRAVITY_REMOVE_CUSTOM_THEME__();
  await assert.rejects(pending);
  assert.equal(timers.size,0);
});

test('unload and hot replacement invalidate queued host callbacks', () => {
  const {window, observers, globals, nodes, timers} = boot();
  const oldApply = window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__;
  const oldObserver = observers[0];
  vm.runInNewContext(source, globals);
  assert.ok(oldObserver.disconnected);
  const apply = window.__ANTIGRAVITY_APPLY_CUSTOM_THEME__;
  window.__ANTIGRAVITY_REMOVE_CUSTOM_THEME__();
  oldObserver.cb();
  observers.at(-1).cb();
  oldApply(); apply();
  assert.equal(nodes.size, 0);
  assert.equal(timers.size, 0);
});
