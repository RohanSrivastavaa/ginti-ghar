import test from 'node:test';
import assert from 'node:assert/strict';
import { labelTurns } from '../src/voices.js';

// What Sarvam sends back: one entry per stretch of one voice, with its times.
const entry = (speaker_id, start_time_seconds, end_time_seconds, transcript) => ({ speaker_id, start_time_seconds, end_time_seconds, transcript });
const INTRO = 6;
const GAP = 2;

test('the voice that speaks the introduction is the enumerator, and the introduction is left out', () => {
  const turns = labelTurns([
    entry('1', 0, 6, 'Main praganak hoon, mera naam Asha Singh hai.'),
    entry('0', 8.2, 10, 'Haan haan, baithiye.'),
    entry('1', 10.5, 12, 'Ghar ke mukhiya kaun hain?'),
    entry('0', 12.5, 15, 'Main hoon, Ramesh Kumar.'),
  ], INTRO, GAP);
  assert.deepEqual(turns, [
    { who: 'family', text: 'Haan haan, baithiye.' },
    { who: 'enumerator', text: 'Ghar ke mukhiya kaun hain?' },
    { who: 'family', text: 'Main hoon, Ramesh Kumar.' },
  ]);
});

test('further family voices are numbered in the order they are heard', () => {
  const turns = labelTurns([
    entry('0', 0, 6, 'Introduction.'),
    entry('2', 8.5, 10, 'Main Sunita.'),
    entry('1', 10.5, 12, 'Main Ramesh.'),
    entry('2', 12.5, 14, 'Athvi pass.'),
  ], INTRO, GAP);
  assert.deepEqual(turns.map((turn) => turn.who), ['family', 'family 2', 'family']);
});

test('a clip where the introduction was not heard is refused, so the app can fall back', () => {
  assert.throws(() => labelTurns([entry('0', 8.5, 12, 'Main Ramesh.')], INTRO, GAP));
  assert.throws(() => labelTurns([], INTRO, GAP));
});
