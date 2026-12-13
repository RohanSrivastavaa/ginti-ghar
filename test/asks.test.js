import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url));
const source = read('public/app.js').toString();
// The lines Try it says, read from app.js the way scripts/voice-asks.mjs reads them.
const ASKS = JSON.parse(JSON.stringify(vm.runInNewContext(source.match(/^const GUIDE_ASKS = (\[[\s\S]*?^\]);/m)[1])));
const HINDI = /[ऀ-ॿ]/;

test('Try it asks several questions and ends with a line that asks nothing', () => {
  assert.ok(ASKS.length >= 6);
  assert.deepEqual(ASKS.map((ask) => Boolean(ask.last)), ASKS.map((_, i) => i === ASKS.length - 1));
});

test('every line Try it says has Hindi words, a short Hindi summary and its own recording', () => {
  for (const ask of ASKS) {
    assert.ok(HINDI.test(ask.words) && HINDI.test(ask.short), ask.file);
    assert.match(ask.file, /^ask-audio\/[\w-]+\.mp3$/);
  }
  assert.equal(new Set(ASKS.map((ask) => ask.file)).size, ASKS.length);
});

test('every recording Try it plays is in public/ask-audio as an mp3, and nothing else is there', () => {
  for (const ask of ASKS) {
    const sound = read(`public/${ask.file}`);
    assert.ok(sound.length > 10000, ask.file);
    // An mp3 starts with an ID3 tag or a frame header.
    assert.ok(sound.subarray(0, 3).toString() === 'ID3' || (sound[0] === 0xff && (sound[1] & 0xe0) === 0xe0), ask.file);
  }
  assert.deepEqual(fs.readdirSync(new URL('../public/ask-audio', import.meta.url)).sort(), ASKS.map((ask) => ask.file.slice('ask-audio/'.length)).sort());
});

test('the recordings the preflight checks are exactly the ones Try it plays', () => {
  // scripts/preflight.mjs takes every quoted ask-audio file in app.js as one to check.
  const named = [...source.matchAll(/'(ask-audio\/[\w-]+\.mp3)'/g)].map((found) => found[1]);
  assert.deepEqual(named, ASKS.map((ask) => ask.file));
});
