import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimits, capsFromEnv, clipSeconds, createRate, createTally, speechRoom } from '../src/limits.js';

const DAY_MS = 24 * 60 * 60 * 1000;

test('with no caps set, nothing is ever refused', () => {
  const limits = createLimits(capsFromEnv({}));
  for (let i = 0; i < 1000; i += 1) limits.spend('claude', 'a');
  limits.spend('speech', 'a', 100000);
  assert.ok(limits.allows('claude', 'a'));
  assert.ok(limits.allows('speech', 'a'));
});

test('one visitor reaching their cap does not stop another, but the day cap stops everyone', () => {
  const limits = createLimits({ speech: { day: 0, visitor: 0 }, claude: { day: 5, visitor: 3 } });
  for (let i = 0; i < 3; i += 1) limits.spend('claude', 'a');
  assert.ok(!limits.allows('claude', 'a'));
  assert.ok(limits.allows('claude', 'b'));
  limits.spend('claude', 'b');
  limits.spend('claude', 'b');
  assert.ok(!limits.allows('claude', 'b')); // five in all today
  assert.ok(!limits.allows('claude', 'c'));
  assert.ok(limits.allows('speech', 'a')); // the other service has its own budget
});

test('the budgets start again the next day', () => {
  let time = 10 * DAY_MS + 1000;
  const limits = createLimits(capsFromEnv({ DAILY_SPEECH_MINUTES: '1', VISITOR_SPEECH_MINUTES: '1' }), () => time);
  limits.spend('speech', 'a', 61);
  assert.ok(!limits.allows('speech', 'a'));
  time += DAY_MS;
  assert.ok(limits.allows('speech', 'a'));
});

test('a clip is counted by its real length when it is WAV, and as the longest clip when it is not', () => {
  const wav = Buffer.alloc(44 + 32000 * 4); // 4 seconds at 16 kHz, 16 bits, one channel
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(16000, 24); // samples a second
  wav.writeUInt16LE(2, 32);     // bytes a sample
  wav.writeUInt32LE(32000, 28);
  assert.equal(clipSeconds(wav, 'audio/wav'), 4);
  wav.writeUInt32LE(0xffffffff, 28); // a forged byte rate changes nothing
  assert.equal(clipSeconds(wav, 'audio/wav'), 4);
  wav.writeUInt32LE(4000000000, 24); // a sample rate no recording has
  assert.equal(clipSeconds(wav, 'audio/wav'), 30);
  assert.equal(clipSeconds(Buffer.alloc(5000), 'audio/webm;codecs=opus'), 30);
  assert.equal(clipSeconds(Buffer.alloc(5000), 'audio/wav'), 30); // says WAV but is not
});

test('the speed limit lets a visitor through at a normal pace and stops a burst', () => {
  let time = 0;
  const rate = createRate(3, () => time);
  for (let i = 0; i < 3; i += 1) assert.ok(rate.allows('a'));
  assert.ok(!rate.allows('a')); // a fourth in the same minute
  assert.ok(rate.allows('b'));  // someone else is not held up
  time += 61000;
  assert.ok(rate.allows('a'));  // a minute later the visitor is through again
  assert.ok(createRate(0).allows('a'));
});

test('the hourly usage line has numbers only and starts afresh', () => {
  const tally = createTally();
  assert.equal(tally.take(), '');
  tally.add('claude', '1.2.3.4');
  tally.add('claude', '1.2.3.4');
  tally.add('sarvam', '5.6.7.8');
  tally.add('sarvamSeconds', null, 4.4);
  const line = tally.take();
  assert.match(line, /2 visitors/);
  assert.match(line, /Claude 2 requests/);
  assert.match(line, /Sarvam 1 clips \(4 s\)/);
  assert.ok(!line.includes('1.2.3.4'));
  assert.equal(tally.take(), '');
});

test('an amount fits only when all of it is under both the day cap and the visitor cap', () => {
  const limits = createLimits({ speech: { day: 2, visitor: 1 }, claude: { day: 0, visitor: 0 } });
  assert.ok(limits.fits('speech', 'a', 1));
  limits.spend('speech', 'a', 0.5);
  assert.ok(limits.allows('speech', 'a')); // some of the visitor's second is left
  assert.ok(!limits.fits('speech', 'a', 0.75)); // but not this much
  assert.ok(limits.fits('speech', 'a', 0.5)); // exactly what is left fits
  limits.spend('speech', 'b', 1);
  assert.ok(!limits.fits('speech', 'c', 1)); // 1.5 of the day's 2 are gone
  assert.ok(limits.fits('speech', 'c', 0.5));
  assert.ok(createLimits(capsFromEnv({})).fits('speech', 'a', 100000)); // no caps, no limit
});

test('a turn the server sends to the speech service goes only if all of it fits and the visitor is under the speed limit, and is counted before it goes', () => {
  const limits = createLimits({ speech: { day: 0, visitor: 10 }, claude: { day: 0, visitor: 0 } });
  const charged = [];
  const room = speechRoom({ limits, rate: createRate(3), visitor: 'a', charge: (seconds) => { charged.push(seconds); limits.spend('speech', 'a', seconds); } });
  assert.equal(room(6), true);
  assert.equal(room(5), false); // 6 + 5 would pass the visitor's 10 seconds
  assert.equal(room(4), true);
  assert.deepEqual(charged, [6, 4]);
  const fast = speechRoom({ limits: createLimits(capsFromEnv({})), rate: createRate(2), visitor: 'b', charge: () => {} });
  assert.deepEqual([fast(1), fast(1), fast(1)], [true, true, false]); // the third in a minute is over the speed limit
});

test('the hourly usage line counts warm-ups', () => {
  const tally = createTally();
  tally.add('warm', 'a');
  tally.add('warm', 'b');
  assert.match(tally.take(), /warm-ups 2/);
});
