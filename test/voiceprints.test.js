import test from 'node:test';
import assert from 'node:assert/strict';
import { recognise, labelOf, voiceOf, nameVoices, alike, joinTurns, mainVoice } from '../public/voiceprints.js';

// Stand-in voiceprints: each person points along their own direction, with a little wobble.
const print = (person, wobble = 0) => {
  const v = [0.02, 0.02, 0.02, 0.02];
  v[person] = 1;
  v[(person + 1) % 4] += wobble;
  return v;
};

test('the same voice again is the same person, and a different voice is a new one', () => {
  const known = [];
  assert.equal(recognise(known, { seconds: 4, print: print(0) }), 0);
  assert.equal(recognise(known, { seconds: 3, print: print(1) }), 1);
  assert.equal(recognise(known, { seconds: 5, print: print(0, 0.3) }), 0);
  assert.equal(known.length, 2);
  assert.equal(known[0].seconds, 9); // both samples of the first voice were learned from
});

test('a short reply can join a voice it is close to, but never starts a new person', () => {
  const known = [];
  recognise(known, { seconds: 4, print: print(0) });
  assert.equal(recognise(known, { seconds: 0.5, print: print(0, 0.9) }), 0); // "haan", in a known voice
  assert.equal(known[0].seconds, 4); // too short to learn from
  assert.equal(recognise(known, { seconds: 0.5, print: print(2) }), -1); // "haan", in a voice not met yet
  assert.equal(known.length, 1);
  assert.equal(recognise(known, { seconds: 2, print: null }), -1); // nothing could be said about this one
});

test('how alike two voiceprints are does not depend on how long they are', () => {
  assert.ok(Math.abs(alike(print(0), print(0).map((x) => x * 7)) - 1) < 1e-9);
  assert.ok(alike(print(0), print(1)) < 0.2);
});

test('family voices keep their number for the visit, and carry a name once known', () => {
  const known = [
    { print: print(0), seconds: 5, role: 'enumerator' },
    { print: print(1), seconds: 5 },
    { print: print(2), seconds: 5, name: 'Manoj' },
  ];
  assert.equal(labelOf(known, 0), 'enumerator');
  assert.equal(labelOf(known, 1), 'family 1');
  assert.equal(labelOf(known, 2), 'family 2: Manoj');
  assert.equal(labelOf(known, -1), 'family'); // a voice there was too little of to tell
  assert.equal(voiceOf(known, 'family 2'), known[2]);
  assert.equal(voiceOf(known, '[family 2: Manoj]'), known[2]);
  assert.equal(voiceOf(known, 'enumerator'), known[0]);
  assert.equal(voiceOf(known, 'family'), undefined);
  assert.equal(voiceOf(known, null), undefined);
});

test('a voice is tied to its person, so its label follows a corrected name', () => {
  const known = [{ print: print(0), seconds: 5, role: 'enumerator' }, { print: print(1), seconds: 5 }, { print: print(2), seconds: 5 }];
  nameVoices(known, [{ voice: 'family 1', name: 'chintu' }, { voice: 'enumerator', name: 'Chintu' }], [{ id: 'p5', name: 'Chintu' }]);
  assert.equal(labelOf(known, 1), 'family 1: Chintu');
  assert.equal(labelOf(known, 0), 'enumerator');
  nameVoices(known, [], [{ id: 'p5', name: 'Aarav' }]); // his mother gives his real name
  assert.equal(labelOf(known, 1), 'family 1: Aarav');
  nameVoices(known, [{ voice: 'family 2', name: 'Someone not on the sheet' }], [{ id: 'p5', name: 'Aarav' }]);
  assert.equal(labelOf(known, 2), 'family 2: Someone not on the sheet');
});

test('turns by one voice that follow one another are sent as one, and other voices apart', () => {
  const turns = [{ start: 0, end: 2 }, { start: 2.2, end: 4 }, { start: 4.5, end: 6 }, { start: 6.2, end: 7 }];
  assert.deepEqual(joinTurns(turns, [0, 0, 1, 0]), [{ start: 0, end: 4, voice: 0 }, { start: 4.5, end: 6, voice: 1 }, { start: 6.2, end: 7, voice: 0 }]);
});

test('a short turn found inside a phone number said slowly does not cut the number short', () => {
  // The turns the cutter gave for a made-up 10-digit number said one digit at a time in a quiet
  // room: the whole number, and inside it the first digit again. Only the digit used to be sent.
  const turns = [{ start: 0.49, end: 6.6 }, { start: 0.5, end: 0.84 }];
  assert.deepEqual(joinTurns(turns, [0, 0]), [{ start: 0.49, end: 6.6, voice: 0 }]);
  // Heard as another voice, its sound is still inside the number, so it is not sent twice.
  assert.deepEqual(joinTurns(turns, [0, -1]), [{ start: 0.49, end: 6.6, voice: 0 }]);
});

test('the enumerator is the voice heard longest where the introduction was said', () => {
  const lines = [{ speaker: 1, seconds: 1.2 }, { speaker: 0, seconds: 4 }, { speaker: 1, seconds: 1.5 }, { speaker: -1, seconds: 9 }, { seconds: 9 }];
  assert.equal(mainVoice(lines), 0);
  assert.equal(mainVoice([{ speaker: 2, seconds: 1 }, { speaker: 3, seconds: 0.5 }, { speaker: 3, seconds: 0.8 }]), 3); // added up over its lines
  assert.equal(mainVoice([{ text: 'typed, so no voice' }]), -1);
  assert.equal(mainVoice([]), -1);
});
