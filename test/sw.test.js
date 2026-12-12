import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Stand-ins for the browser's Response, and for a reply from the network whose body arrives
// when `body` settles: a body that never settles is a connection that stalls halfway.
class Response {
  constructor(body, { status, statusText, headers }) {
    Object.assign(this, { body, status, statusText, headers, ok: status >= 200 && status < 300 });
  }
  clone() { return this; }
}
const reply = (body) => ({ ok: true, status: 200, statusText: 'OK', headers: {}, blob: () => body, clone() { return this; } });

// Runs public/sw.js through install and activate, with a stand-in for the browser's caches that
// starts with `before` ({ cache name: { path: contents } }), and for the network (`network` answers
// a path). Returns every cache it leaves, the same way, and the name of the one this version uses.
// `ask(path)` then asks the worker for a page or file, and `timers` holds the timers it set.
async function runWorker(before = {}, network = () => new Promise(() => {})) {
  const pathOf = (request) => (typeof request === 'string' ? request : new URL(request.url).pathname);
  const stored = new Map(Object.entries(before).map(([name, files]) => [name, new Map(Object.entries(files))]));
  const open = async (name) => {
    if (!stored.has(name)) stored.set(name, new Map());
    const files = stored.get(name);
    return {
      addAll: async (list) => list.forEach((path) => files.set(path, `fresh ${path}`)),
      put: async (request, contents) => files.set(pathOf(request), contents),
      keys: async () => [...files.keys()],
      match: async (request) => files.get(pathOf(request)),
    };
  };
  const match = async (request) => [...stored.values()].find((files) => files.has(pathOf(request)))?.get(pathOf(request));
  const caches = { open, match, keys: async () => [...stored.keys()], delete: async (name) => stored.delete(name) };
  const timers = [];
  const setTimeout = (run, ms) => timers.push({ run, ms });
  const fetch = (request) => network(pathOf(request));
  const listeners = {};
  const self = { addEventListener: (type, listener) => { listeners[type] = listener; }, skipWaiting() {}, clients: { claim: async () => {} } };
  vm.runInNewContext(`${read('public/sw.js')}\nself.CACHE = CACHE;`, { self, caches, fetch, setTimeout, Response, location: { origin: 'http://localhost' }, URL });
  for (const type of ['install', 'activate']) {
    const waits = [];
    listeners[type]({ waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  }
  const ask = (path) => {
    let reply;
    listeners.fetch({ request: { url: `http://localhost${path}`, method: 'GET' }, respondWith: (promise) => { reply = promise; } });
    return reply;
  };
  const left = Object.fromEntries([...stored].map(([name, files]) => [name, Object.fromEntries(files)]));
  const copyOf = (path) => stored.get(self.CACHE).get(path); // the copy kept now, after any request
  return { left, name: self.CACHE, kept: Object.keys(left[self.CACHE]), ask, timers, copyOf };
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

test('an app file the network has not sent within about three seconds comes from the copy on the phone', async () => {
  const { ask, timers } = await runWorker(); // the network never answers
  const reply = ask('/app.js');
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms > 0 && timers[0].ms <= 3000, `waits ${timers[0].ms} ms`);
  timers[0].run();
  assert.equal(await reply, 'fresh /app.js');
});

test('an app file whose body is still arriving after about three seconds comes from the copy on the phone', async () => {
  const { ask, timers } = await runWorker({}, async () => reply(new Promise(() => {}))); // headers come, the body never does
  const answer = ask('/app.js');
  assert.equal(timers.length, 1);
  timers[0].run();
  assert.equal(await answer, 'fresh /app.js');
});

test('the start page is raced against the timer whether it is asked for as / or as /index.html', async () => {
  for (const path of ['/', '/index.html']) {
    const { ask, timers } = await runWorker();
    const answer = ask(path);
    assert.equal(timers.length, 1, path);
    timers[0].run();
    assert.equal(await answer, `fresh ${path}`);
  }
});

test('an app file the network sends in full in time comes from the network, and the copy is updated', async () => {
  const { ask, copyOf } = await runWorker({}, async () => reply(Promise.resolve('network /app.js')));
  assert.equal((await ask('/app.js')).body, 'network /app.js');
  await new Promise((resolve) => setImmediate(resolve)); // the copy is updated just after the reply
  assert.equal(copyOf('/app.js').body, 'network /app.js');
});

test('with no connection, a file is never taken from a cache another app made', async () => {
  const { ask } = await runWorker({ 'another-app': { '/lang/ta.json': 'theirs' } }, async () => { throw new TypeError('offline'); });
  assert.equal(await ask('/lang/ta.json'), undefined);
});

test('a file outside the app shell still waits for the network, with no timer', async () => {
  const { ask, timers } = await runWorker({ 'gintighar-v1': { '/lang/ta.json': 'old /lang/ta.json' } });
  ask('/lang/ta.json');
  assert.equal(timers.length, 0);
});
