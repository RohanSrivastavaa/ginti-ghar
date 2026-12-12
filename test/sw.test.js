import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Runs public/sw.js with a stand-in for the browser's caches, and returns what it did:
// the list it keeps on install, and the caches it removes on activate.
async function runWorker(existing = []) {
  const listeners = {};
  const kept = [];
  const removed = [];
  const caches = {
    open: async () => ({ addAll: async (list) => kept.push(...list), put: async () => {} }),
    keys: async () => existing,
    delete: async (name) => removed.push(name),
  };
  const self = { addEventListener: (type, listener) => { listeners[type] = listener; }, skipWaiting() {}, clients: { claim: async () => {} } };
  const context = { self, caches, location: { origin: 'http://localhost' }, URL };
  vm.runInNewContext(`${read('public/sw.js')}\nself.CACHE = CACHE;`, context);
  for (const type of ['install', 'activate']) {
    const waits = [];
    listeners[type]({ waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  }
  return { kept, removed, name: self.CACHE };
}

// Every module app.js loads, and every module those load, as paths from the site root.
function modules(path = '/app.js', found = new Set()) {
  found.add(path);
  const file = `public${path}`;
  if (!existsSync(new URL(`../${file}`, import.meta.url))) return found; // served from elsewhere, such as /vendor/
  for (const [, from] of read(file).matchAll(/^import\s[^;]*?['"]([^'"]+)['"]/gm)) {
    const next = new URL(from, `http://localhost${path}`).pathname;
    if (!found.has(next)) modules(next, found);
  }
  return found;
}

test('every module the app loads is kept on the phone, so a reload with no connection still opens the app', async () => {
  const { kept } = await runWorker();
  const loaded = modules();
  assert.ok(loaded.has('/voiceprints.js'));
  for (const path of loaded) assert.ok(kept.includes(path), `${path} is not kept`);
});

test('the Hindi and Punjabi screen text is kept on the phone too', async () => {
  const { kept } = await runWorker();
  assert.ok(kept.includes('/lang/hi.json'));
  assert.ok(kept.includes('/lang/pa.json'));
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
  const { removed, name } = await runWorker(['gintighar-v1', 'gintighar-v2']);
  assert.notEqual(name, 'gintighar-v1');
  assert.deepEqual(removed, ['gintighar-v1', 'gintighar-v2'].filter((old) => old !== name));
});
