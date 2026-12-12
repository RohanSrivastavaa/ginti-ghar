import test from 'node:test';
import assert from 'node:assert/strict';
import { clipQueue, within } from '../public/voiceprints.js';

const after = (ms, value, error) => new Promise((done, fail) => setTimeout(() => (error ? fail(error) : done(value)), ms));
const passing = Object.assign(new Error('busy'), { later: true });
const forGood = Object.assign(new Error('will not take it'), { later: false });

// A queue that writes down what became of each clip, in order. As in the app, once a clip has
// been kept on the phone, every clip after it is kept behind it (`holding`).
function queue({ budget = 200, holding = () => false } = {}) {
  const log = [];
  let kept = false;
  const clips = clipQueue({
    budget,
    holding: (item) => kept || holding(item),
    apply: (item, words) => log.push(`apply ${item.name}: ${words}`),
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
  clips.add({ name: 'A' }, after(60, 'long answer'));
  clips.add({ name: 'B' }, after(5, 'short answer'));
  await settled();
  assert.deepEqual(log, ['apply A: long answer', 'apply B: short answer']);
});

test('when the first clip fails for a passing reason, it and every clip after it wait on the phone, in order', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, after(30, null, passing));
  clips.add({ name: 'B' }, after(5, 'B came back fine'));
  clips.add({ name: 'C' }, null); // recorded with no connection
  await settled();
  assert.deepEqual(log, ['hold A (failed)', 'hold B', 'hold C']); // B is never applied before A
});

test('a clip that runs past its time is left out, and the clips after it go on', async () => {
  const { clips, log, settled } = queue({ budget: 50 });
  const started = Date.now();
  clips.add({ name: 'A' }, new Promise(() => {})); // never answers
  clips.add({ name: 'B' }, after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
  assert.ok(Date.now() - started < 150, 'B waited only for the time A was given');
});

test('a clip the speech service will never take is left out, and the rest go on', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, after(5, null, forGood));
  clips.add({ name: 'B' }, after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A', 'apply B: B']);
});

test('a clip that timed out on its own request is left out, not kept to block the ones behind it', async () => {
  const { clips, log, settled } = queue();
  clips.add({ name: 'A' }, after(5, null, Object.assign(new Error('stalled'), { later: true, timedOut: true })));
  clips.add({ name: 'B' }, after(5, 'B'));
  await settled();
  assert.deepEqual(log, ['drop A (timed out)', 'apply B: B']);
});

test('when the visit changes, the old queue ends and none of its clips land anywhere', async () => {
  const { clips, log } = queue();
  clips.add({ name: 'A' }, after(30, 'A'));
  clips.add({ name: 'B' }, after(5, 'B'));
  clips.end();
  clips.add({ name: 'C' }, after(5, 'C'));
  await after(60);
  assert.deepEqual(log, []);
  assert.equal(clips.size, 0);
});

test('while the phone is keeping clips for later, a new clip waits behind them without being sent', async () => {
  const { clips, log, settled } = queue({ holding: () => true });
  clips.add({ name: 'A' }, after(5, 'A'));
  await settled();
  assert.deepEqual(log, ['hold A']);
});

test('work given a time limit fails as timed out once it is past, and passes its answer on before', async () => {
  assert.equal(await within(after(5, 'in time'), 50), 'in time');
  await assert.rejects(within(after(50, 'late'), 5), (error) => error.timedOut === true);
  await assert.rejects(within(after(5, null, forGood), 50), forGood);
});
