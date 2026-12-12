import test from 'node:test';
import assert from 'node:assert/strict';
import { clipCutter, recorderType, vadMode, TICK_MS } from '../public/voiceprints.js';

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

test('a hall louder than speech in a quiet room is heard as speech, as with the fixed levels, and nothing in it is dropped', () => {
  // The hall's noise is twice LOUD; speech runs from 6 to 9 s. A steady sound that loud can be a
  // steady voice, so it is never learned as the room. Chrome's own noise control brings a steady
  // hum down to about 0.005 before the app hears it (measured), where the room is learned.
  const ticks = [...hum(6, 0.04), ...talk(3, [0.2, 0.25, 0.18], 0.04), ...hum(30, 0.04)];
  const room = cut(ticks);
  assert.deepEqual(room.ends, cut(ticks, { fixed: true }).ends);
  assert.equal(room.ends[0].at, 25);
  assert.ok(room.rooms.every((level) => level === null));
  assert.equal(room.dropped, 0);
});

test('in babble with bursts louder than speech in a quiet room, clips end as with the fixed levels, and nobody speaking is dropped', () => {
  // Speech runs from 8 to 11 s, over the babble.
  const over = babble(3).map(({ level }, i) => (i % 4 === 3 ? { level, voice: true } : { level: [0.2, 0.25, 0.18][i % 3], voice: true }));
  const ticks = [...babble(8), ...over, ...babble(20)];
  const room = cut(ticks);
  assert.deepEqual(room.ends, cut(ticks, { fixed: true }).ends);
  assert.equal(room.dropped, 0);
});

test('a soft speaker is sent, marked as hard to hear, instead of being thrown away, and not cut while they talk', () => {
  // Soft talk from 3 to 7 s, with a short gap between words: one clip, ending at the first real pause.
  const { kept, dropped } = cut([...quiet(3), ...talk(4, [0.01, 0.012, 0.009], 0.001), ...quiet(2)]);
  assert.deepEqual(kept, [{ at: 7.5, keep: true, faint: true, first: false }]);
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
  // While the phone speaks, the mic hears a level the room would otherwise be learned from.
  const { rooms } = cut([...quiet(6, 0.002), ...quiet(4, 0.004), ...quiet(2, 0.002)], { deaf: (i) => i >= 60 && i < 100 });
  assert.ok(rooms[59] > 0);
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

// The review's two sequences, levels a tick apart.
test('a room that sounded like speech is never learned as the room, so speech at that level is never dropped', () => {
  // Seven seconds at 0.04, then 38 seconds of speech alternating 0.033 and 0.045.
  const ticks = [...quiet(7, 0.04), ...Array.from({ length: 380 }, (_, i) => ({ level: i % 2 ? 0.045 : 0.033, voice: true }))];
  const cutter = clipCutter(false, 0);
  const heard = ticks.map(({ level }, i) => cutter.hear(level, (i + 1) * TICK_MS));
  assert.ok(heard.slice(70).every((step) => step.heard === 'speech' && step.talking), 'every tick of the speech counts as speech');
  assert.equal(cutter.room(), null); // nothing louder than LOUD ever teaches it the room
  const { ends, dropped } = cut(ticks);
  assert.equal(dropped, 0);
  assert.ok(ends.every((end, i) => end.at - (i ? ends[i - 1].at : 0) <= 25), 'no clip is longer than the speech service takes');
});

test('a soft speaker talking on without a break is kept in one clip, not cut every few seconds', () => {
  // A continuous 0.012 in a quiet room: soft talk, under LOUD, from 3 to 11 s.
  const ticks = [...quiet(3), ...Array.from({ length: 80 }, () => ({ level: 0.012, voice: true })), ...quiet(3)];
  const { kept, dropped, rooms } = cut(ticks);
  assert.deepEqual(kept, [{ at: 11.5, keep: true, faint: true, first: false }]);
  assert.equal(dropped, 0);
  assert.ok(rooms.at(-1) <= 0.001, `room ${rooms.at(-1)}`); // soft talk never teaches it the room either
  // Soft talk counts as someone speaking, so Try it waits for it before its next question.
  const cutter = clipCutter(false, 0);
  const steps = ticks.map(({ level }, i) => cutter.hear(level, (i + 1) * TICK_MS));
  assert.ok(steps.slice(30, 110).every((step) => step.talking));
  assert.ok(steps.slice(115).every((step) => !step.talking));
});

test('however long someone talks, no clip is longer than the speech service takes', () => {
  for (const level of [0.1, 0.012]) {
    const { ends, dropped } = cut([...Array.from({ length: 600 }, () => ({ level, voice: true })), ...quiet(1)]);
    assert.deepEqual(ends.filter((end) => end.keep).map((end) => end.at), [25, 50, 60.5], `at ${level}`);
    assert.equal(dropped, 0);
  }
});

test('in a room whose noise rises and falls, no sound louder than speech in a quiet room is ever dropped', () => {
  // Made-up levels from a fixed seed: quiet stretches, soft murmur, loud bursts and talk, in any order.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let run = 0; run < 20; run += 1) {
    const ticks = [];
    while (ticks.length < 600) {
      const span = 1 + Math.floor(random() * 80);
      const base = [0.001, 0.004, 0.008, 0.015, 0.03, 0.04, 0.08][Math.floor(random() * 7)];
      const spread = random() < 0.5 ? 0.3 : 1; // some stretches are steady, some rise and fall
      for (let i = 0; i < span; i += 1) {
        const level = base * (1 + spread * (random() - 0.5));
        ticks.push({ level, voice: level > 0.02 });
      }
    }
    assert.equal(cut(ticks).dropped, 0, `run ${run}`);
  }
});

test('with the safety switch on, every reading counts as one tick, as before, however late the timer runs', () => {
  // Three seconds of speech, then quiet readings; the first quiet one arrives 600 ms late.
  const cutter = clipCutter(false, 0, { fixed: true });
  let at = 0;
  for (let i = 0; i < 30; i += 1) cutter.hear(0.1, (at += TICK_MS));
  const quietAt = [600, 100, 100, 100, 100].map((late) => cutter.hear(0.001, (at += late)).end);
  assert.deepEqual(quietAt.map(Boolean), [false, false, false, false, true]); // the fifth quiet reading is half a second, as on main
  // Its clips still last no more than 25 seconds by the clock, however few readings came.
  const slow = clipCutter(false, 0, { fixed: true });
  const ends = Array.from({ length: 30 }, (_, i) => slow.hear(0.1, (i + 1) * 1000).end);
  assert.equal(ends.findIndex(Boolean), 24); // at 25 s
});

test('fixed levels are the default; ?vad=room turns room mode on and is remembered, and ?vad=fixed turns it off', () => {
  assert.deepEqual(vadMode(null, null), { room: false, remember: null });
  assert.deepEqual(vadMode('room', null), { room: true, remember: 'room' });
  assert.deepEqual(vadMode(null, 'room'), { room: true, remember: 'room' }); // a reload keeps it
  assert.deepEqual(vadMode('fixed', 'room'), { room: false, remember: null });
  assert.deepEqual(vadMode(null, 'fixed'), { room: false, remember: null }); // what an earlier copy kept for "fixed" is simply the default now
  assert.deepEqual(vadMode('loud', null), { room: false, remember: null });
});

// The review's two further sequences.
test('soft talk carrying straight on from loud speech counts as speech, so the clip is not cut in the middle of it', () => {
  // A 0.055 phrase from 1 to 4 s, then a 0.012 tail straight after it until 7 s.
  const ticks = [...quiet(1), ...Array.from({ length: 30 }, () => ({ level: 0.055, voice: true })), ...Array.from({ length: 30 }, () => ({ level: 0.012, voice: true })), ...quiet(3)];
  const { kept, dropped } = cut(ticks);
  assert.deepEqual(kept.map((end) => end.at), [7.5]);
  assert.equal(dropped, 0);
});

test('in a room just under the soft level, someone talking only a little above it is still kept', () => {
  // The room at 0.0045 for 5 s, then a sustained 0.007 for 4 s, then the room again.
  const ticks = [...quiet(5, 0.0045), ...Array.from({ length: 40 }, () => ({ level: 0.007, voice: true })), ...quiet(3, 0.0045)];
  const { kept, dropped } = cut(ticks);
  assert.equal(dropped, 0);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].faint, true);
});

test('a recording is made as Opus in WebM where the browser can, else as MP4', () => {
  assert.equal(recorderType(() => true), 'audio/webm;codecs=opus');
  assert.equal(recorderType((type) => type === 'audio/mp4'), 'audio/mp4'); // Safari on an iPhone
  assert.equal(recorderType(() => false), ''); // the browser's own choice
});
