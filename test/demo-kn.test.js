import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENUMS, FIELDS, KEYS, applyUpdates, crossChecks, looksWrong, needsReview, numberWasHeard, quoteFound } from '../public/schema.js';
import * as hindi from '../public/demo.js';
import * as kannada from '../public/demo-kn.js';

const { DEMO, demoShown } = kannada;
const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/demo-audio-kn');
const KANNADA_SCRIPT = /[ಀ-೿]/;

const updatesOf = (line) => (line.steps || []).flatMap((step) => step.updates || []);
// The sheet after the first `n` lines, each step applied in turn the way the app plays the demo.
const sheetAfter = (n) => DEMO.slice(0, n).flatMap(updatesOf).reduce((persons, u) => applyUpdates(persons, [u]).persons, []);
// The answers a person's card shows red: the app was unsure, or a number has the wrong count of digits.
const red = (person) => FIELDS.filter((f) => needsReview(person, f.key) || looksWrong(f, person[f.key])).map((f) => f.key);
const named = (persons, name) => persons.find((p) => p.name === name);
const mobile = FIELDS.find((f) => f.key === 'mobile');

test('the Kannada demo exports the same things as the Hindi demo, of the same kinds', () => {
  assert.deepEqual(Object.keys(kannada).sort(), Object.keys(hindi).sort());
  for (const name of Object.keys(hindi)) assert.equal(typeof kannada[name], typeof hindi[name], name);
  assert.deepEqual(Object.keys(kannada.DEMO_HOUSE).sort(), Object.keys(hindi.DEMO_HOUSE).sort());
});

test('every Kannada demo line is built from the same parts as a Hindi demo line', () => {
  const lineParts = new Set(hindi.DEMO.flatMap(Object.keys));
  const stepParts = new Set(hindi.DEMO.flatMap((line) => (line.steps || []).flatMap(Object.keys)));
  for (const line of DEMO) {
    assert.ok(Object.keys(line).every((part) => lineParts.has(part)), line.heard);
    assert.ok(['Enumerator', 'Family'].includes(line.who), line.heard);
    assert.equal(typeof line.name, line.who === 'Family' ? 'string' : 'undefined', line.heard);
    for (const step of line.steps || []) {
      assert.ok(Object.keys(step).every((part) => stepParts.has(part)), step.after);
      assert.ok(Boolean(step.updates) !== Boolean(step.enumerator), `${step.after}: a step gives answers or the enumerator's name`);
    }
  }
});

test('the Kannada demo is a household of three to five people, one enumerator and the family taking turns', () => {
  const people = new Set(DEMO.flatMap(updatesOf).map((u) => u.name).filter(Boolean));
  assert.ok(people.size >= 3 && people.size <= 5, [...people].join(', '));
  assert.equal(DEMO[0].who, 'Enumerator');
  assert.equal(DEMO[0].steps[0].enumerator, 'Deepa Shetty');
  assert.ok(DEMO.some((line) => line.who === 'Family'));
});

test('every Kannada demo line is written in Kannada script, with no Hindi script in it', () => {
  for (const line of DEMO) {
    assert.match(line.heard, KANNADA_SCRIPT, line.heard);
    assert.doesNotMatch(line.heard, /[ऀ-ॿ]/, line.heard);
  }
});

test('every step lands on words said in its line, in the order they are said', () => {
  for (const line of DEMO) {
    let last = 0;
    for (const step of line.steps || []) {
      const at = line.heard.indexOf(step.after);
      assert.ok(at >= 0, `"${step.after}" is not in "${line.heard}"`);
      assert.ok(at + step.after.length >= last, `"${step.after}" comes before the step it follows`);
      assert.ok(quoteFound(step.after, line.heard), `"${step.after}" is not whole words of "${line.heard}"`);
      last = at + step.after.length;
    }
  }
});

test('every recording the Kannada demo plays is there, and no other', () => {
  const wanted = DEMO.map((_, i) => `${String(i + 1).padStart(2, '0')}.mp3`);
  assert.deepEqual(fs.readdirSync(AUDIO).filter((file) => file.endsWith('.mp3')).sort(), wanted);
  for (const file of wanted) assert.ok(fs.statSync(path.join(AUDIO, file)).size > 1000, `${file} is empty`);
});

test('every answer in the Kannada demo is short plain English that its field allows', () => {
  for (const u of DEMO.flatMap(updatesOf)) {
    for (const key of Object.keys(u).filter((k) => !['id', 'unsure'].includes(k))) {
      assert.ok(KEYS.includes(key), `${key} is not a field`);
      const value = u[key];
      assert.match(value, /^[\x20-\x7E]+$/, `${key}: ${value}`);
      if (ENUMS[key]) assert.ok(ENUMS[key].includes(value), `${key}: ${value}`);
    }
    if (u.age) assert.match(u.age, /^\d{1,3}$/);
    if (u.bank_accounts) assert.match(u.bank_accounts, /^\d+$/);
    if (u.mobile) assert.match(u.mobile, /^\d+$/);
    for (const key of u.unsure || []) assert.ok(key in u, `${key} is marked unsure but not given`);
  }
});

test('every update in the Kannada demo is for someone on the sheet, or names someone new', () => {
  let persons = [];
  for (const u of DEMO.flatMap(updatesOf)) {
    if (u.id === null) assert.ok(u.name, 'a new person comes with a name');
    else assert.ok(persons.some((p) => p.id === u.id), `${u.id} is not on the sheet yet`);
    persons = applyUpdates(persons, [u]).persons;
  }
});

// The recordings say the digits in Kannada words, but `heard` keeps them as digits, the way
// speech to text writes them. That transcript is all this checks.
test('the mobile number in the transcript, written in digits, passes the app\'s own number checks', () => {
  const said = DEMO.filter((line) => updatesOf(line).some((u) => u.mobile));
  assert.equal(said.length, 2);
  const [first, again] = said.map((line) => ({ heard: line.heard, value: updatesOf(line).find((u) => u.mobile).mobile }));
  // The first time a digit is missed: what was heard has it, but nine digits cannot be a mobile number.
  assert.ok(numberWasHeard(first.value, first.heard));
  assert.ok(looksWrong(mobile, first.value));
  // Said again, it is all there.
  assert.equal(again.value, '9876543210');
  assert.ok(numberWasHeard(again.value, again.heard));
  assert.ok(!looksWrong(mobile, again.value));
});

test('a corrected age is red until the head of the house says it himself', () => {
  assert.equal(named(sheetAfter(3), 'Shivakumar').age, '61');
  const corrected = named(sheetAfter(4), 'Shivakumar');
  assert.equal(DEMO[3].name, 'Lakshmamma');
  assert.equal(corrected.age, '62');
  assert.ok(red(corrected).includes('age'));
  const confirmed = named(sheetAfter(5), 'Shivakumar');
  assert.equal(confirmed.age, '62');
  assert.ok(!red(confirmed).includes('age'));
});

test('a misheard mobile number is red until it is said again', () => {
  assert.ok(red(named(sheetAfter(18), 'Prashanth')).includes('mobile'));
  const fixed = named(sheetAfter(20), 'Prashanth');
  assert.equal(fixed.mobile, '9876543210');
  assert.ok(!red(fixed).includes('mobile'));
});

test('playing the whole Kannada demo leaves red only the answers that need checking', () => {
  const persons = sheetAfter(DEMO.length);
  assert.deepEqual(persons.map((p) => p.name), ['Shivakumar', 'Lakshmamma', 'Prashanth', 'Kavya']);
  assert.deepEqual(Object.fromEntries(persons.map((p) => [p.name, red(p)])), {
    Shivakumar: [],
    Lakshmamma: ['digital_literate'], // "a little, only WhatsApp"
    Prashanth: ['mother_name'], // "their son", said beside his father
    Kavya: ['bank_accounts'], // her father thinks she has one
  });
});

test('the Kannada family\'s answers agree with each other, so none turns red for a clash', () => {
  assert.deepEqual(crossChecks(sheetAfter(DEMO.length), new Date('2026-12-13')), []);
});

test('a Kannada screen shows the demo\'s buttons and every fixed answer it gives in Kannada', () => {
  const kn = JSON.parse(fs.readFileSync(new URL('../public/lang/kn.json', import.meta.url)));
  for (const key of ['demo1', 'demoPause', 'demoResume']) assert.match(kn[key] || '', KANNADA_SCRIPT, key);
  for (const u of DEMO.flatMap(updatesOf)) {
    for (const [key, value] of Object.entries(u)) if (ENUMS[key]) assert.match(kn[`o.${value}`] || '', KANNADA_SCRIPT, `o.${value}`);
  }
});

test('a Kannada screen shows the family\'s names and free answers in Kannada script', () => {
  for (const line of DEMO.filter((l) => l.who === 'Family')) assert.match(demoShown(line).name, KANNADA_SCRIPT, line.name);
  for (const u of DEMO.flatMap(updatesOf)) {
    for (const [key, value] of Object.entries(u)) {
      if (['id', 'unsure'].includes(key) || ENUMS[key] || /^\d+$/.test(value)) continue;
      assert.match(demoShown(u)[key] || '', KANNADA_SCRIPT, `${key}: ${value}`);
    }
  }
});
