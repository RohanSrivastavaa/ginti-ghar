import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Runs public/sw.js through install and activate, with a stand-in for the browser's caches that
// starts with `before` ({ cache name: { path: contents } }). Returns every cache it leaves, the
// same way, and the name of the one this version uses.
async function runWorker(before = {}) {
  const stored = new Map(Object.entries(before).map(([name, files]) => [name, new Map(Object.entries(files))]));
  const open = async (name) => {
    if (!stored.has(name)) stored.set(name, new Map());
    const files = stored.get(name);
    return {
      addAll: async (list) => list.forEach((path) => files.set(path, `fresh ${path}`)),
      put: async (path, contents) => files.set(path, contents),
      keys: async () => [...files.keys()],
      match: async (path) => files.get(path),
    };
  };
  const caches = { open, keys: async () => [...stored.keys()], delete: async (name) => stored.delete(name) };
  const listeners = {};
  const self = { addEventListener: (type, listener) => { listeners[type] = listener; }, skipWaiting() {}, clients: { claim: async () => {} } };
  vm.runInNewContext(`${read('public/sw.js')}\nself.CACHE = CACHE;`, { self, caches, location: { origin: 'http://localhost' }, URL });
  for (const type of ['install', 'activate']) {
    const waits = [];
    listeners[type]({ waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  }
  const left = Object.fromEntries([...stored].map(([name, files]) => [name, Object.fromEntries(files)]));
  return { left, name: self.CACHE, kept: Object.keys(left[self.CACHE]) };
}

// Every module app.js loads, and every module those load, as paths from the site root. One loaded
// later with import() counts too, as it fails the same way with no connection.
function modules(path = '/app.js', found = new Set()) {
  found.add(path);
  const file = `public${path}`;
  if (!existsSync(new URL(`../${file}`, import.meta.url))) return found; // served from elsewhere, such as /vendor/
  const code = read(file);
  for (const [, from] of [...code.matchAll(/^import\s[^;]*?['"]([^'"]+)['"]/gm), ...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)]) {
    const next = new URL(from, `http://localhost${path}`).pathname;
    if (!found.has(next)) modules(next, found);
  }
  return found;
}

test('every module the app loads is kept on the phone, so a reload with no connection still opens the app', async () => {
  const { kept } = await runWorker();
  const loaded = modules();
  assert.ok(loaded.has('/voiceprints.js'));
  assert.ok(loaded.has('/schedule.js'));
  for (const path of loaded) assert.ok(kept.includes(path), `${path} is not kept`);
});

test('the Hindi and Punjabi screen text is kept on the phone too', async () => {
  const { kept } = await runWorker();
  assert.ok(kept.includes('/lang/hi.json'));
  assert.ok(kept.includes('/lang/pa.json'));
});

test('the start page is kept under both of its addresses, / and /index.html', async () => {
  const { kept } = await runWorker();
  assert.ok(kept.includes('/'));
  assert.ok(kept.includes('/index.html'));
});

test('every file kept on the phone is one this server serves, since one missing file stops the whole copy', async () => {
  const { kept } = await runWorker();
  const server = read('server.js');
  for (const path of kept) {
    const served = path === '/' || existsSync(new URL(`../public${path}`, import.meta.url)) || server.includes(`app.get('${path}'`);
    assert.ok(served, `${path} is not served`);
  }
});

test('a new version removes the copies older versions kept, so an old script is never found first', async () => {
  const { left, name } = await runWorker({ 'gintighar-v1': { '/app.js': 'old /app.js' } });
  assert.notEqual(name, 'gintighar-v1');
  assert.deepEqual(Object.keys(left), [name]);
  assert.equal(left[name]['/app.js'], 'fresh /app.js');
});

test('a file an older version kept while the app was used, such as another screen language, is carried over', async () => {
  const { left, name } = await runWorker({ 'gintighar-v1': { '/app.js': 'old /app.js', '/lang/ta.json': 'old /lang/ta.json', '/demo-audio/1.mp3': 'old /demo-audio/1.mp3' } });
  assert.equal(left[name]['/lang/ta.json'], 'old /lang/ta.json');
  assert.equal(left[name]['/demo-audio/1.mp3'], 'old /demo-audio/1.mp3');
  assert.equal(left[name]['/app.js'], 'fresh /app.js');
});

test('a cache this app did not make is left alone', async () => {
  const { left } = await runWorker({ 'another-app': { '/index.html': 'theirs' } });
  assert.deepEqual(left['another-app'], { '/index.html': 'theirs' });
});
