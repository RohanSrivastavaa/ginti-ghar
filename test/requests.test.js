import test from 'node:test';
import assert from 'node:assert/strict';
import { sendAgain, retryDelay, RETRY_FOR_MS, splitText, fitting, typedNumber, MAX_UTTERANCE } from '../public/voiceprints.js';

test('only a request turned away for a passing reason is sent again', () => {
  for (const status of [429, 502, 503, 504]) assert.equal(sendAgain(status), true, status); // over the speed limit, Claude failed on its side, or busy
  for (const status of [400, 401, 413, 422, 500]) assert.equal(sendAgain(status), false, status); // 413: too large, 422: refused as it stands
});

test('a request is sent again by itself, waiting twice as long each time, for about a minute', () => {
  const waits = [];
  let waited = 0;
  for (let tries = 0; ; tries += 1) {
    const wait = retryDelay(tries, waited, 0.5);
    if (wait === null) break;
    waits.push(wait);
    waited += wait;
  }
  assert.deepEqual(waits, [1500, 3000, 6000, 12000, 20000]); // never more than 20 seconds at a time
  assert.ok(waited <= RETRY_FOR_MS);
  assert.equal(retryDelay(0, 0, 0), 1125); // each a little more or less
  assert.equal(retryDelay(0, 0, 1), 1875);
  assert.equal(retryDelay(9, 59000, 0), null); // past the minute, the words wait for the next thing heard
});

test('a long paste is cut at spaces into lines that each fit in a request', () => {
  const words = Array.from({ length: 1500 }, (_, i) => `word${i}`).join(' '); // about 12,000 characters
  const lines = splitText(words);
  assert.ok(lines.length >= 4);
  assert.ok(lines.every((line) => line.length <= 3000));
  assert.equal(lines.join(' '), words); // nothing lost
  assert.deepEqual(splitText('  ठीक है  '), ['ठीक है']);
  assert.deepEqual(splitText('   '), []);
  assert.deepEqual(splitText('x'.repeat(7000)).map((line) => line.length), [3000, 3000, 1000]); // one word too long for a line
});

test('a request takes as many waiting lines as fit under the server limit, and at least one', () => {
  const piece = 'a'.repeat(1500);
  assert.equal(fitting([piece, piece, piece, piece]), 2);
  assert.equal(fitting(['haan', 'nahin']), 2);
  assert.equal(fitting(['a'.repeat(MAX_UTTERANCE + 10), 'haan']), 1);
  // A whole long paste, with voice labels in front, goes in requests the server takes.
  const said = splitText('शब्द '.repeat(3000)).map((line) => `[family 2: Asha] ${line}`);
  let sent = 0;
  while (sent < said.length) {
    const count = fitting(said.slice(sent));
    assert.ok(said.slice(sent, sent + count).join(' ').length <= MAX_UTTERANCE);
    sent += count;
  }
});

test('an age typed with words around it is kept as its number, and nothing is guessed', () => {
  assert.equal(typedNumber('30 years'), '30');
  assert.equal(typedNumber('३० साल'), '30');
  assert.equal(typedNumber('੩੫ ਸਾਲ'), '35');
  assert.equal(typedNumber(' 07 '), '7');
  assert.equal(typedNumber('thirty'), null);
  assert.equal(typedNumber('30 or 35'), null);
  assert.equal(typedNumber('1200'), null);
  assert.equal(typedNumber(''), null);
});

test('a typed age with a sign, a range, a fraction or other words is refused, not turned into another age', () => {
  for (const text of ['-30', '−30', '30-35', '30–35', '+30', '~30', '30½', '30⅛', '30.5', 'about 30', '30 years old']) assert.equal(typedNumber(text), null, text);
  assert.equal(typedNumber('30 years.'), '30');
});
