import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { FIELDS, numberHider, crossChecks, clashOf, needsReview, looksWrong, aadhaarLooksWrong, hasMarker, quoteFound } from '../public/schema.js';
import { checkReply } from '../src/extract.js';

// Every call to the network is recorded, and fails, from before the showcase is loaded.
const calls = [];
globalThis.fetch = async (...args) => {
  calls.push(args);
  throw new Error('no network in this test');
};
const { SHOWCASE, checkStretch, showcaseVisit } = await import('../public/showcase.js');

const TODAY = new Date('2026-12-13');
const visit = showcaseVisit(TODAY);
const person = (name) => visit.persons.find((p) => p.name === name);
const red = (p) => FIELDS.filter((f) => needsReview(p, f.key) || looksWrong(f, p[f.key])).map((f) => f.key);

test('loading and building the showcase makes no network call', () => {
  showcaseVisit(TODAY);
  assert.deepEqual(calls, []);
});

test('each stretch is checked exactly as the server checks a live reply', () => {
  let read = '';
  for (const stretch of SHOWCASE) {
    const mine = checkStretch(stretch, read);
    const numbers = numberHider();
    numbers.hide(read);
    numbers.hide(mine.utterance);
    const reply = { enumerator_name: null, turns: [], speakers: [], updates: stretch.reply, remove_ids: [] };
    assert.deepEqual(mine.updates, checkReply(reply, { numbers, context: read, utterance: mine.utterance, show: '' }).updates);
    read += ` ${mine.utterance}`;
  }
});

test('Claude was sure of every answer, so each red mark comes from a check in code', () => {
  for (const stretch of SHOWCASE) for (const { set } of stretch.reply) for (const answer of set) assert.equal(answer.sure, true, answer.field);
});

test('an answer shows the family’s exact words, in the line of the person who said them', () => {
  const source = visit.sources[person('Geeta Devi').id].name;
  assert.equal(source.quote, 'ನಾನು ಗೀತಾ ದೇವಿ');
  const said = source.turns.find((turn) => quoteFound(source.quote, turn.text));
  assert.equal(said.name, 'Geeta Devi');
});

test('a member who answers in Kannada keeps her words in Kannada script, and her answers are plain values', () => {
  const geeta = person('Geeta Devi');
  const kannada = /^[ಀ-೿\s,\d]+$/; // Kannada letters, and the digits of her Aadhaar number
  for (const key of ['name', 'relation', 'age', 'work_status', 'mother_tongue', 'aadhaar']) {
    assert.match(visit.sources[geeta.id][key].quote, kannada, key);
    assert.equal(visit.sources[geeta.id][key].checks.quoted, true, key);
  }
  assert.deepEqual([geeta.relation, geeta.age, geeta.work_status, geeta.mother_tongue], ['wife', '45', 'non-worker', 'Kannada']);
});

test('a son less than 12 years younger than his mother is red, with the reason', () => {
  const vikas = person('Vikas');
  assert.ok(crossChecks(visit.persons, TODAY).some((f) => f.id === vikas.id && f.key === 'age' && f.rule === 'parentGap'));
  assert.ok(needsReview(vikas, 'age'));
  assert.equal(clashOf(vikas, 'age').rule, 'parentGap');
  assert.deepEqual(clashOf(vikas, 'age').args, { parent: 'Geeta Devi', parentAge: '45', age: '35', gap: '12' });
  assert.equal(visit.sources[vikas.id].age.checks.quoted, true); // the age was heard as written; only the comparison fails
});

test('an Aadhaar number with a bad check digit is red and kept exactly as heard', () => {
  const geeta = person('Geeta Devi');
  assert.equal(geeta.aadhaar, '234567890123');
  assert.ok(aadhaarLooksWrong(geeta.aadhaar));
  assert.ok(needsReview(geeta, 'aadhaar'));
  assert.deepEqual(visit.sources[geeta.id].aadhaar.checks, { sure: true, quoted: true, heard: true, length: true, checkDigit: false });
});

test('the long numbers were hidden from Claude, and every check on the mobile number passed', () => {
  const harish = person('Harish Chandra');
  const source = visit.sources[harish.id].mobile;
  assert.equal(harish.mobile, '1234567890');
  assert.ok(source.sent.includes('<number 1: 10 digits>') && source.sent.includes('<number 2: 12 digits>'));
  assert.ok(!/\d{4}/.test(source.sent), 'no long run of digits reached Claude');
  assert.ok(hasMarker(source.sent));
  assert.deepEqual(source.checks, { sure: true, quoted: true, heard: true, length: true });
  assert.equal(source.quote, 'मेरा मोबाइल 12345 67890'); // the words as they were said
});

test('the head is approved with no red answer, and the son has a red answer and is not approved', () => {
  const harish = person('Harish Chandra');
  assert.equal(harish.approved, true);
  assert.deepEqual(red(harish), []);
  const vikas = person('Vikas');
  assert.ok(!vikas.approved);
  assert.deepEqual(red(vikas), ['age']);
});

// firstRed in public/app.js, run on its own: the answer a refused approval opens.
const appSrc = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const firstRed = vm.runInNewContext(appSrc.match(/^const firstRed = (.*);$/m)[1], { FIELDS, needsReview, looksWrong });

test('a refused approval of the son opens his red age, and the approved head has no red answer to open', () => {
  assert.equal(firstRed(person('Vikas')).key, 'age');
  assert.equal(firstRed(person('Harish Chandra')), undefined);
});

test('a refused approval opens the red answer the card shows first, whichever check made each one red', () => {
  const member = { id: 'p9', name: 'Asha Rani', mobile: '98765', age: '30', review: ['age'] };
  assert.equal(firstRed(member).key, 'age'); // age comes before mobile on the card
  delete member.review;
  assert.equal(firstRed(member).key, 'mobile'); // five digits, not ten
});

test('the showcase opens on the conversation it was built from', () => {
  assert.deepEqual(visit.lines.map((line) => line.text), SHOWCASE.flatMap((stretch) => stretch.turns.map((turn) => turn.text)));
  assert.equal(visit.persons.length, 3);
});
