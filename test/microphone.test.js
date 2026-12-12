import test from 'node:test';
import assert from 'node:assert/strict';
import { clipCutter, recorderType, TICK_MS } from '../public/voiceprints.js';

// Made-up microphone levels, a tick (100 ms) apart, with whether each tick is someone speaking.
const quiet = (seconds, level = 0.001) => Array.from({ length: seconds * 10 }, () => ({ level, voice: false }));
// Steady noise that wavers a little, as a fan or a hall's murmur does.
const hum = (seconds, level) => Array.from({ length: seconds * 10 }, (_, i) => ({ level: level * (1 + 0.12 * Math.sin(i * 1.7)), voice: false }));
// Talk with a short gap between words every fourth tick, the gap at the room's own level.
const talk = (seconds, loud, gap) => Array.from({ length: seconds * 10 }, (_, i) => (i % 4 === 2 ? { level: gap, voice: true } : { level: loud[i % loud.length], voice: true }));
// Many people talking at once, steady but uneven, with a laugh or a clatter now and then.
const babble = (seconds) => Array.from({ length: seconds * 10 }, (_, i) => ({ level: i % 25 < 3 ? 0.15 : 0.025 + 0.02 * ((i * 7919) % 97) / 97, voice: false }));
const SPEECH = [0.12, 0.2, 0.15, 0.07, 0.05, 0.16, 0.22, 0.09, 0.06, 0.18]; // a voice rising and falling, never silent

// Runs the cutter over the ticks. Gives each clip it ends, with the time in seconds, the clip
// still being recorded at the end, and whether any tick of speech fell outside a kept clip.
function cut(ticks, { first = false, fixed = false, deaf = () => false } = {}) {
  const cutter = clipCutter(first, 0, { fixed });
  const ends = [];
  const rooms = [];
  let clipTicks = [];
  let dropped = 0;
  ticks.forEach(({ level, voice }, i) => {
    const at = (i + 1) * TICK_MS;
    const step = cutter.hear(level, at, deaf(i));
    clipTicks.push(voice);
    rooms.push(cutter.room());
    if (step.end) {
      ends.push({ at: at / 1000, ...step.end });
      if (!step.end.keep) dropped += clipTicks.filter(Boolean).length;
      clipTicks = [];
    }
  });
  if (!cutter.sofar().keep) dropped += clipTicks.filter(Boolean).length;
  return { ends, kept: ends.filter((end) => end.keep), dropped, rooms, cutter };
}

test('in a quiet room a clip ends at the first pause after speech, and a silent one is dropped', () => {
  const { ends, kept, dropped } = cut([...quiet(1), ...talk(3, [0.1, 0.12, 0.08], 0.002), ...quiet(4)]);
  assert.deepEqual(kept, [{ at: 4.5, keep: true, faint: false, first: false }]);
  assert.equal(ends.at(-1).keep, false); // nobody spoke in the next one
  assert.equal(dropped, 0);
});

test('in a loud steady hall a clip still ends at a pause after speech, not after 25 seconds', () => {
  // The hall's noise is twice what counts as speech in a quiet room. Speech runs from 6 to 9 s.
  const { kept, dropped, rooms } = cut([...hum(6, 0.04), ...talk(3, [0.2, 0.25, 0.18], 0.04), ...hum(4, 0.04)]);
  const spoken = kept.filter((end) => end.at > 6);
  assert.deepEqual(spoken.map((end) => end.at), [9.5]);
  assert.equal(kept.filter((end) => end.at > 5.5 && end.at <= 6).length, 0); // once learned, the hall alone is not sent
  assert.ok(rooms.at(-1) > 0 && rooms.at(-1) <= 0.025, `room ${rooms.at(-1)}`);
  assert.equal(dropped, 0);
});

test('in babble with bursts, someone speaking is kept whole and their clip ends soon after they stop', () => {
  // Speech runs from 8 to 11 s, over the babble.
  const over = babble(3).map(({ level }, i) => (i % 4 === 3 ? { level, voice: true } : { level: [0.2, 0.25, 0.18][i % 3], voice: true }));
  const { kept, dropped } = cut([...babble(8), ...over, ...babble(6)]);
  const spoken = kept.filter((end) => end.at > 8);
  assert.ok(spoken[0].at > 11 && spoken[0].at <= 13, `ended at ${spoken[0].at} s`);
  assert.equal(dropped, 0);
});

test('a soft speaker is sent, in shorter clips marked as hard to hear, instead of being thrown away', () => {
  const { kept, dropped } = cut([...quiet(3), ...talk(4, [0.01, 0.012, 0.009], 0.001), ...quiet(2)]);
  assert.deepEqual(kept, [{ at: 5, keep: true, faint: true, first: false }, { at: 7.5, keep: true, faint: true, first: false }]);
  assert.equal(dropped, 0);
});

test('faint babble left after speech by the noise control of a phone does not keep the clip open', () => {
  // Measured in Chrome: after speech over babble, its noise control and gain leave 0.003 to 0.017.
  const left = Array.from({ length: 50 }, (_, i) => ({ level: 0.003 + 0.014 * ((i * 37) % 11) / 10, voice: false }));
  const { kept, dropped } = cut([...quiet(1), ...talk(3, [0.1, 0.12, 0.08], 0.002), ...left]);
  assert.equal(kept[0].at, 4.5);
  assert.equal(dropped, 0);
});

test('six seconds of continuous speech are never cut in the middle, however steady they are', () => {
  const cases = {
    'rising and falling, from the start': [...talk(6, SPEECH, SPEECH[4]).map(({ level }) => ({ level, voice: true })), ...quiet(2)],
    'at one level, after a quiet room': [...quiet(2), ...Array.from({ length: 60 }, () => ({ level: 0.1, voice: true })), ...quiet(2)],
    'at one level, from the start': [...Array.from({ length: 60 }, () => ({ level: 0.1, voice: true })), ...quiet(2)],
  };
  for (const [name, ticks] of Object.entries(cases)) {
    const { kept, dropped } = cut(ticks);
    const speechEnds = (ticks.findLastIndex((tick) => tick.voice) + 1) / 10;
    assert.equal(kept.length, 1, name);
    assert.equal(kept[0].at, speechEnds + 0.5, name); // the first pause after it
    assert.equal(dropped, 0, name);
  }
});

test('speech that starts in the first half second is kept, and the introduction ends at its longer pause', () => {
  const { kept, dropped } = cut([...quiet(0.2), ...talk(3, [0.1, 0.15], 0.002), ...quiet(3)], { first: true });
  assert.deepEqual(kept, [{ at: 4.2, keep: true, faint: false, first: true }]);
  assert.equal(dropped, 0);
  // Soft talk that starts at once, before the room is known, is kept too.
  const soft = cut([...talk(2, [0.01, 0.012], 0.001), ...quiet(2)]);
  assert.equal(soft.dropped, 0);
  assert.equal(soft.kept[0].faint, true);
});

test('after a long pause the next speech gets its own clip, and the room stays as it was', () => {
  const { kept, dropped, rooms } = cut([...quiet(1), ...talk(2, [0.1], 0.002), ...quiet(15), ...talk(2, [0.1], 0.002), ...quiet(2)]);
  assert.deepEqual(kept.map((end) => end.at), [3.5, 20.5]);
  assert.ok(rooms.at(-1) <= 0.002);
  assert.equal(dropped, 0);
});

test('the room is learned slowly, and never so high that normal speech stops counting', () => {
  // A quiet room, then a fan that grows louder and louder.
  const growing = Array.from({ length: 300 }, (_, i) => ({ level: 0.002 * 1.012 ** i, voice: false }));
  const { rooms } = cut([...quiet(3, 0.002), ...growing, ...talk(2, [0.1], 0.05)]);
  for (let i = 50; i < rooms.length; i += 1) {
    if (rooms[i - 50] !== null && rooms[i] !== null) assert.ok(rooms[i] <= rooms[i - 50] * 1.5 + 1e-9, `rose faster than 1.5 times in 5 s at tick ${i}`);
  }
  assert.ok(Math.max(...rooms.filter(Boolean)) <= 0.025);
  // The speech at the end still counts.
  const { dropped } = cut([...quiet(3, 0.002), ...growing, ...talk(2, [0.1], 0.05), ...hum(2, 0.05)]);
  assert.equal(dropped, 0);
});

test('what the microphone hears while the phone itself speaks is silence, and does not teach it the room', () => {
  const { rooms } = cut([...hum(6, 0.04), ...hum(4, 0.04), ...hum(2, 0.04)], { deaf: (i) => i >= 60 && i < 100 });
  assert.equal(rooms[100], rooms[59]);
});

test('with the safety switch on, it works exactly as before: fixed levels, and no clip for soft talk alone', () => {
  const hall = cut([...hum(6, 0.04), ...talk(3, [0.2, 0.25, 0.18], 0.04), ...hum(30, 0.04)], { fixed: true });
  assert.equal(hall.ends[0].at, 25); // never a pause in a loud hall
  assert.equal(hall.rooms.every((room) => room === null), true);
  const soft = cut([...quiet(3), ...talk(4, [0.01, 0.012, 0.009], 0.001), ...quiet(2)], { fixed: true });
  assert.equal(soft.kept.length, 0);
  const room = cut([...quiet(1), ...talk(3, [0.1, 0.12, 0.08], 0.002), ...quiet(4)], { fixed: true });
  assert.deepEqual(room.kept, [{ at: 4.5, keep: true, faint: false, first: false }]);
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
