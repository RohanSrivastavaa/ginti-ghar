import test from 'node:test';
import assert from 'node:assert/strict';
import { clipQueue, within, heldStore, finishedClips, withClaude } from '../public/voiceprints.js';

const after = (ms, value, error) => new Promise((done, fail) => setTimeout(() => (error ? fail(error) : done(value)), ms));
const passing = Object.assign(new Error('busy'), { later: true });
const forGood = Object.assign(new Error('will not take it'), { later: false });

// A queue that writes down what became of each clip, in order. As in the app, once a clip has
// been kept on the phone, every clip after it is kept behind it (`holding`).
function queue({ budget = 200, holding = () => false, apply } = {}) {
  const log = [];
  let kept = false;
  const clips = clipQueue({
    budget,
    holdMs: 50,
    holding: (item) => kept || holding(item),
    apply: apply || ((item, words) => log.push(`apply ${item.name}: ${words}`)),
    hold: async (item, error) => {
      kept = true;
      log.push(`hold ${item.name}${error ? ' (failed)' : ''}`);
    },
    drop: (item, error) => log.push(`drop ${item.name}${error.timedOut ? ' (timed out)' : ''}`),
  });
  const settled = async () => { while (clips.size) await after(5); };
  return { clips, log, settled };
}

test('a short clip that comes back first still reaches the sheet after the long one recorded before it', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, () => after(60, 'long answer'));
  clips.add({ name: 'B' }, () => after(5, 'short answer'));
  await settled();
  assert.deepEqual(log, ['apply A: long answer', 'apply B: short answer']);
});

test('when the first clip fails for a passing reason, it and every clip after it wait on the phone, in order', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, () => after(30, null, passing));
  clips.add({ name: 'B' }, () => after(5, 'B came back fine'));
  clips.add({ name: 'C' }, null); // recorded with no connection
  await settled();
  assert.deepEqual(log, ['hold A (failed)', 'hold B', 'hold C']); // B is never applied before A
});

test('a clip that runs past its time is left out, and the clips after it go on', async () => {
  const { clips, log, settled } = queue({ budget: 50 });
  const started = Date.now();
  clips.add({ name: 'A' }, () => new Promise(() => {})); // never answers
  clips.add({ name: 'B' }, () => after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
  assert.ok(Date.now() - started < 150, 'B waited only for the time A was given');
});

test('a clip the speech service will never take is left out, and the rest go on', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, () => after(5, null, forGood));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A', 'apply B: B']);
});

test('a clip that timed out on its own request is left out, not kept to block the ones behind it', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, () => after(5, null, Object.assign(new Error('stalled'), { later: true, timedOut: true })));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
});

test('when the visit changes, the old queue ends and none of its clips land anywhere', async () => {
  const { clips, log } = queue();
  clips.add({ name: 'A' }, () => after(30, 'A'));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  clips.end();
  clips.add({ name: 'C' }, () => after(5, 'C'));
  await after(60);
  assert.deepEqual(log, []);
  assert.equal(clips.size, 0);
});

test('while the phone is keeping clips for later, a new clip waits behind them without being sent', async () => {
  const { clips, log, settled } = queue({ holding: () => true });
  clips.add({ name: 'A' }, () => after(5, 'A'));
  await settled();
  assert.deepEqual(log, ['hold A']);
});

test('work given a time limit fails as timed out once it is past, and passes its answer on before', async () => {
  assert.equal(await within(after(5, 'in time'), 50), 'in time');
  await assert.rejects(within(after(50, 'late'), 5), (error) => error.timedOut === true);
  await assert.rejects(within(after(5, null, forGood), 50), forGood);
});

// Work that never answers by itself, and says when it is stopped.
const stoppable = (stopped) => (signal) => new Promise((done, fail) => signal.addEventListener('abort', () => {
  stopped.push(signal.reason);
  fail(signal.reason);
}));

test('when the visit changes, the work still on its way for its clips is stopped, not just left behind', async () => {
  const { clips, log } = queue();
  const stopped = [];
  clips.add({ name: 'A' }, stoppable(stopped));
  clips.add({ name: 'B' }, stoppable(stopped));
  clips.end();
  await after(10);
  assert.equal(stopped.length, 2);
  assert.ok(stopped.every((reason) => reason.ended));
  assert.deepEqual(log, []);
});

test('a clip past its time has its work stopped, and the clips after it go on', async () => {
  const { clips, log, settled } = queue({ budget: 30 });
  const stopped = [];
  clips.add({ name: 'A' }, stoppable(stopped));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
  assert.equal(stopped.length, 1);
  assert.equal(stopped[0].timedOut, true);
});

test('a clip whose keeping on the phone never finishes is left out, and does not hold up the clips after it', async () => {
  const log = [];
  const clips = clipQueue({
    budget: 200,
    holdMs: 30,
    holding: (item) => item.name === 'A', // A is to be kept on the phone, and its storage never answers
    hold: () => new Promise(() => {}),
    apply: (item, words) => log.push(`apply ${item.name}: ${words}`),
    drop: (item, error) => log.push(`drop ${item.name}${error.timedOut ? ' (timed out)' : ''}`),
  });
  const started = Date.now();
  clips.add({ name: 'A' }, () => after(5, 'A'));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  while (clips.size) await after(5);
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
  assert.ok(Date.now() - started < 150);
});

test('a step that fails by itself leaves its clip out and never stops the queue', async () => {
  const { clips, log, settled } = queue({
    apply: (item, words) => {
      if (item.name === 'A') throw new Error('the sheet could not take it');
      log.push(`apply ${item.name}: ${words}`);
    },
  });
  clips.add({ name: 'A' }, () => after(5, 'A'));
  clips.add({ name: 'B' }, () => after(5, 'B'));
  await settled();
  clips.add({ name: 'C' }, () => after(5, 'C')); // a queue that had a failure still takes new clips
  await settled();
  assert.deepEqual(log, ['apply B: B', 'apply C: C']);
});

test('work given a time limit is stopped when the time is up', async () => {
  const stop = new AbortController();
  await assert.rejects(within(new Promise(() => {}), 5, stop), (error) => error.timedOut === true);
  assert.equal(stop.signal.aborted, true);
  const kept = new AbortController();
  await within(after(1, 'in time'), 50, kept);
  assert.equal(kept.signal.aborted, false);
});

test('a clip kept on the phone is done only once every line of it has been read into the sheet', () => {
  // Clip 7 was long enough to go to Claude in two stretches; clip 8 is still waiting.
  const first = [{ text: 'a', held: 7 }];
  const second = [{ text: 'b', held: 7 }, { text: 'c' }];
  const waiting = [...second, { text: 'd', held: 8 }];
  assert.deepEqual(finishedClips(first, waiting), []);
  assert.deepEqual(finishedClips(second, [{ text: 'd', held: 8 }]), [7]);
  assert.deepEqual(finishedClips([{ text: 'typed' }], []), []); // words typed by hand were never kept on the phone
});

test('a clip that is done is never sent again, even when deleting it from the phone failed', async () => {
  let stored = [{ key: 1, home: 'h1' }, { key: 2, home: 'h1' }];
  let failing = true;
  const removed = [];
  const store = heldStore({
    read: async () => stored,
    remove: async (keys) => {
      removed.push(keys);
      if (failing) throw new Error('storage would not delete it');
      stored = stored.filter((clip) => !keys.includes(clip.key));
    },
  });
  assert.deepEqual((await store.waiting()).map((clip) => clip.key), [1, 2]);
  await store.finish([1]);
  assert.deepEqual(stored.map((clip) => clip.key), [1, 2]); // still on the phone
  assert.deepEqual((await store.waiting()).map((clip) => clip.key), [2]); // but never sent again
  failing = false;
  await store.waiting(); // and deleted again the next time the clips are read
  await after(1);
  assert.deepEqual(stored.map((clip) => clip.key), [2]);
  assert.deepEqual(removed, [[1], [1], [1]]);
});

test('a clip whose keeping on the phone ran past its time is never written after the clips that follow it', async () => {
  const written = [];
  // Keeping A on the phone is slow to start (its sound is slow to read back); B's is quick. Each
  // write first checks it is still wanted, as the app's does (holdClip).
  const store = (item, error, signal) => new Promise((done, fail) => setTimeout(() => {
    if (signal.aborted) return fail(signal.reason);
    written.push(item.name);
    done();
  }, item.name === 'A' ? 60 : 1));
  const clips = clipQueue({ budget: 200, holdMs: 20, holding: () => true, hold: store, apply: () => {}, drop: () => {} });
  clips.add({ name: 'A' }, null);
  clips.add({ name: 'B' }, null);
  await after(100);
  assert.deepEqual(written, ['B']); // A was left out, and never lands behind B
});

test('a waiting clip read back stays on the phone until Claude has read it, even once its lines have left the queue', () => {
  // fill() takes the lines out of `waiting` the moment it sends them, long before Claude answers.
  assert.equal(withClaude({ key: 7, done: false, waiting: [], filling: true }), true);
  assert.equal(withClaude({ key: 7, done: false, waiting: [], filling: false }), true);
  // Its lines wait behind another stretch still with Claude: they go next.
  assert.equal(withClaude({ key: 7, done: false, waiting: [{ held: 7 }], filling: true }), true);
  // Claude read it (fill finished it): it may be deleted, and was.
  assert.equal(withClaude({ key: 7, done: true, waiting: [], filling: false }), false);
  // Claude failed for a passing reason, and its lines are back, waiting: it is taken back out and kept.
  assert.equal(withClaude({ key: 7, done: false, waiting: [{ held: 7 }], filling: false }), false);
});

test('the clips on the phone say which are done', async () => {
  const store = heldStore({ read: async () => [{ key: 3 }], remove: async () => {} });
  assert.equal(store.done(3), false);
  await store.finish([3]);
  assert.equal(store.done(3), true);
});
