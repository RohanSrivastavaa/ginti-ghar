import test from 'node:test';
import assert from 'node:assert/strict';
import { clipCutter, recorderType, TICK_MS } from '../public/voiceprints.js';

// Microphone levels a tick (100 ms) apart, made up for each kind of room.
const times = (n, level) => Array(n).fill(level);
const talk = (seconds, loud, gap) => Array.from({ length: seconds * 10 }, (_, i) => (i % 4 === 3 ? gap : loud[i % loud.length])); // a gap between words every fourth tick
const hum = (seconds, level) => Array.from({ length: seconds * 10 }, (_, i) => level * (1 + 0.12 * Math.sin(i * 1.7))); // steady noise that wavers a little

// Runs the cutter over the levels and gives each clip it ends, with the time in seconds.
function cut(levels, { first = false, deaf = () => false } = {}) {
  const cutter = clipCutter(first, 0);
  const ends = [];
  const heard = [];
  levels.forEach((level, i) => {
    const at = (i + 1) * TICK_MS;
    const step = cutter.hear(level, at, deaf(i));
    heard.push(step.heard);
    if (step.end) ends.push({ at: at / 1000, ...step.end });
  });
  return { ends, heard, cutter };
}

test('in a quiet room a clip ends at the first pause after speech, and a silent one is dropped', () => {
  const { ends } = cut([...times(10, 0.001), ...talk(3, [0.1, 0.12, 0.08], 0.002), ...times(40, 0.001)]);
  assert.deepEqual(ends[0], { at: 4.5, keep: true, faint: false, first: false });
  assert.equal(ends[1].keep, false); // nobody spoke in the next one
});

test('the first clip waits for a longer pause, as it should hold just the introduction', () => {
  const pauses = [...talk(3, [0.1], 0.001), ...times(7, 0.001), ...talk(1, [0.1], 0.001), ...times(12, 0.001)];
  const { ends } = cut(pauses, { first: true });
  assert.equal(ends[0].at, 5.7); // the 0.7-second pause did not end it, the 1-second one did
  assert.equal(ends[0].first, true);
  assert.equal(cut(pauses).ends[0].at, 3.5); // a later clip ends at the shorter pause

});

test('in a loud hall a clip still ends at a pause, not after 25 seconds', () => {
  // The hall's noise is twice what counts as speech in a quiet room.
  const { ends, heard } = cut([...hum(5, 0.04), ...talk(3, [0.2, 0.25, 0.18], 0.04), ...hum(2, 0.04)]);
  const spoken = ends.filter((end) => end.keep && end.at > 5);
  assert.equal(spoken.length, 1);
  assert.ok(spoken[0].at > 8 && spoken[0].at < 9, `ended at ${spoken[0].at} s`);
  // Once the hall has been heard for a few seconds, its noise alone is not taken for speech.
  assert.ok(heard.slice(31, 50).every((kind) => kind === 'quiet'));
});

test('soft talk is sent, marked as hard to hear, instead of being thrown away', () => {
  const { ends, cutter } = cut([...times(30, 0.001), ...talk(3, [0.01, 0.012, 0.009], 0.001), ...times(10, 0.001)]);
  const kept = ends.filter((end) => end.keep);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].faint, true);
  assert.ok(kept[0].at > 6 && kept[0].at < 7, `ended at ${kept[0].at} s`);
  assert.equal(cutter.sofar().keep, false); // after it, a fresh clip with nothing in it
});

test('a while of soft talk brings up the note to hold the phone closer', () => {
  const cutter = clipCutter(false, 0);
  const notes = [...times(30, 0.001), ...times(20, 0.01)].map((level, i) => cutter.hear(level, (i + 1) * TICK_MS).faint);
  assert.equal(notes[30 + 13], false);
  assert.equal(notes[30 + 15], true);
});

test('what the microphone hears while the phone itself speaks is silence, and does not teach it the room', () => {
  // A hall, then 4 seconds while the phone speaks, then the hall again.
  const levels = [...hum(4, 0.04), ...hum(4, 0.04), ...hum(2, 0.04)];
  const { heard } = cut(levels, { deaf: (i) => i >= 40 && i < 80 });
  assert.ok(heard.slice(40, 80).every((kind) => kind === 'quiet'));
  assert.ok(heard.slice(80).every((kind) => kind === 'quiet')); // the hall is still known as the hall
});

test('the clip being recorded can be read at any time, for when the mic is stopped', () => {
  const cutter = clipCutter(false, 0);
  [0.1, 0.1, 0.002].forEach((level, i) => cutter.hear(level, (i + 1) * TICK_MS));
  assert.deepEqual(cutter.sofar(), { keep: true, faint: false, first: false });
  cutter.restart(400);
  assert.equal(cutter.sofar().keep, false);
});

test('a recording is made as Opus in WebM where the browser can, else as MP4', () => {
  assert.equal(recorderType(() => true), 'audio/webm;codecs=opus');
  assert.equal(recorderType((type) => type === 'audio/mp4'), 'audio/mp4'); // Safari on an iPhone
  assert.equal(recorderType(() => false), ''); // the browser's own choice
});
