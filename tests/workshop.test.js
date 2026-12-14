'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = path.resolve(__dirname, '../engine/workshop.js');
const workshop = fs.existsSync(source) ? require(source) : {};

const settings = {
  themeName: 'WLOP Cosmic', bubbleName: 'Midnight Obsidian', inputStyle: 'glass',
  performanceMode: 'balanced', dimming: 64, glassBlur: 5,
  palette: { primary: '#184055', secondary: '#ddae76' }
};
const item = { id: 'local-a', type: 'video', relFile: 'clip.mp4', title: '海岸', size: 195000 };

test('shared profiles keep validated appearance settings and exclude local media and metadata', () => {
  assert.equal(typeof workshop.exportProfile, 'function');
  const secret = 'C:/Users/Private/clip.mp4';
  const profile = { name: '海岸', videoId: 'local-a', settings: {
    ...settings, liveWp: { ...item, relFile: secret }, customWp: 'data:image/png;base64,abc', userAvatar: secret
  }};
  const serialized = workshop.exportProfile(profile);
  assert.deepEqual(workshop.importProfile(serialized), { name: '海岸', settings });
  assert.ok(!/Private|base64|local-a/.test(serialized));
});

test('shared profiles round-trip the names of the release themes', () => {
  const themes = require('../themes/release-themes.json');
  for (const themeName of Object.keys(themes)) {
    const profile = { name: '配色', settings: { themeName, bubbleName: themeName } };
    assert.deepEqual(workshop.importProfile(workshop.exportProfile(profile)), profile);
  }
});

test('malformed and oversized profiles cannot become settings', () => {
  assert.equal(typeof workshop.importProfile, 'function');
  const good = JSON.parse(workshop.exportProfile({ name: '海岸', settings }));
  for (const changes of [
    { version: 2 }, { name: ' ' }, { settings: {} }, { settings: { performanceMode: 'turbo' } },
    { settings: { dimming: -1 } }, { settings: { themeName: '__proto__' } },
    { settings: { palette: { primary: 'url(file:secret)', secondary: '#abc123' } } }
  ]) assert.throws(() => workshop.importProfile(JSON.stringify({ ...good, ...changes })));
  assert.throws(() => workshop.importProfile(' '.repeat(70000)));
});

test('typography settings round-trip in shared profiles and reject invalid values', () => {
  const typo = { fontFamily: 'songti', fontSize: 16, lineHeight: 1.6, letterSpacing: 0.5, paragraphSpacing: 12, chatWidth: 900 };
  const profile = { name: '排版', settings: { ...settings, ...typo } };
  assert.deepEqual(workshop.importProfile(workshop.exportProfile(profile)), profile);
  const good = JSON.parse(workshop.exportProfile(profile));
  for (const changes of [
    { fontFamily: 'url(file:x)' }, { fontFamily: 'comic' }, { fontSize: 99 }, { fontSize: 13.5 },
    { lineHeight: 5 }, { lineHeight: '1.6' }, { letterSpacing: -1 }, { paragraphSpacing: 40 },
    { chatWidth: 100 }, { chatWidth: 4000 }
  ]) assert.throws(() => workshop.importProfile(JSON.stringify({ ...good, settings: { ...good.settings, ...changes } })));
  const host = { name: '跟随', settings: { fontFamily: 'host', fontSize: 0, lineHeight: 0, letterSpacing: 0, paragraphSpacing: 0, chatWidth: 0 } };
  assert.deepEqual(workshop.importProfile(workshop.exportProfile(host)), host);
});

test('palette extracts both opaque colors and generates a second color for monochrome images', () => {
  assert.equal(typeof workshop.extractPalette, 'function');
  const blue = [24, 64, 85, 255], gold = [221, 174, 118, 255];
  const pixels = Uint8ClampedArray.from([...blue, ...blue, ...gold, 0, 0, 0, 0]);
  assert.deepEqual(workshop.extractPalette(pixels), settings.palette);
  const mono = workshop.extractPalette(Uint8ClampedArray.from(blue));
  assert.match(mono.secondary, /^#[0-9a-f]{6}$/);
  assert.notEqual(mono.secondary, mono.primary);
  assert.throws(() => workshop.extractPalette(new Uint8ClampedArray(4)));
});

function clip(size = 195000) {
  return new File([Buffer.alloc(size, 178)], 'clip.mp4', { type: 'video/mp4' });
}

test('uploaded bytes are identical across bounded chunks with contiguous offsets', async () => {
  assert.equal(typeof workshop.uploadVideo, 'function');
  const file = clip(230000);
  const chunks = [];
  const request = async (url, body) => {
    if (url.endsWith('/start')) {
      assert.deepEqual(body, { name: file.name, type: file.type, size: file.size });
      return { ok: true, uploadId: 'one' };
    }
    assert.equal(body.uploadId, 'one');
    if (url.endsWith('/finish')) return { ok: true, item };
    assert.ok(url.endsWith('/append'));
    assert.equal(body.offset, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    chunks.push(Buffer.from(body.base64, 'base64'));
    return { ok: true };
  };
  assert.deepEqual(await workshop.uploadVideo(file, request), item);
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every(chunk => chunk.length <= 192 * 1024));
  assert.deepEqual(Buffer.concat(chunks), Buffer.from(await file.arrayBuffer()));
});

test('failed or superseded uploads abort the staging file, and oversize files never start', async () => {
  assert.equal(typeof workshop.uploadVideo, 'function');
  for (const superseded of [true, false]) {
    let current = true;
    const called = [];
    const request = async url => {
      const operation = url.split('/').at(-1);
      called.push(operation);
      if (operation === 'start') return { ok: true, uploadId: 'one' };
      if (superseded) current = false;
      return superseded ? { ok: true } : { ok: false, error: 'quota reached' };
    };
    await assert.rejects(workshop.uploadVideo(clip(), request, () => current));
    assert.deepEqual(called, ['start', 'append', 'abort']);
  }
  await assert.rejects(workshop.uploadVideo({ size: 250 * 1024 ** 2 + 1 }, () => assert.fail()), /250/);
});
