import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { answerFeatures, risk } from '../public/risk.js';
import { exampleFeatures, fit, predict, sparse } from '../lab/risk.js';

const model = JSON.parse(fs.readFileSync(new URL('../public/risk-weights.json', import.meta.url), 'utf8'));

// The weights as lab/risk.js holds them while training: one list, in name order, with the bias last.
const names = Object.keys(model.weights).sort();
const index = new Map(names.map((n, i) => [n, i]));
const w = Float64Array.from([...names.map((n) => model.weights[n]), model.bias]);

const facts = (person, key, persons = [person], more = {}) => answerFeatures({ person, key, persons, ...more });

test('the scorer gives the made-up answers the same risk lab/risk.js gave them when it wrote the weights', () => {
  assert.ok(model.examples.length >= 5);
  for (const example of model.examples) assert.ok(Math.abs(risk(example.features, model) - example.risk) < 1e-12);
});

test('the app works out the same facts for the made-up answers as the lab did when it wrote the weights', () => {
  assert.deepEqual(exampleFeatures(), model.examples.map((e) => e.features));
});

test('the scorer and the lab model give the same risk for the same facts', () => {
  const rows = [
    ...model.examples.map((e) => e.features),
    {},
    { 'field:occupation': 1, two_works: 1, latin_share: 0.4 },
    { 'field:religion': 1, home_red_share: 0.25, person_red_share: 0.5 },
  ];
  for (const x of rows) assert.ok(Math.abs(risk(x, model) - predict(w, sparse(x, index))) < 1e-12);
});

test('a risk is always between 0 and 1, and a fact the model never learned changes nothing', () => {
  for (const example of model.examples) {
    const r = risk(example.features, model);
    assert.ok(r > 0 && r < 1);
    assert.equal(risk({ ...example.features, 'field:no_such_question': 1 }, model), r);
  }
});

test('working out the facts of an answer changes nothing on the sheet', () => {
  const persons = [
    { id: 'p1', name: 'Kamla Devi', relation: 'head', sex: 'female', age: '61', occupation: 'tailor, also sells pickles', review: ['age'] },
    { id: 'p2', name: 'Raju', relation: 'grandson', sex: 'male', age: '11', attending: 'attending', education_level: 'Class 6' },
  ];
  const before = JSON.stringify(persons);
  facts(persons[0], 'occupation', persons, { heard: '[family] hum silai karte hain', how: { engine: 'scribe', labels: true } });
  facts(persons[1], 'education_level', persons);
  assert.equal(JSON.stringify(persons), before);
});

test('a plain class for someone still at school is marked, and a class with what is being studied in brackets is not', () => {
  const child = { id: 'p1', name: 'Raju', age: '11', attending: 'attending', education_level: 'Class 6' };
  assert.equal(facts(child, 'education_level').edu_plain_studying, 1);
  assert.equal(facts({ ...child, education_level: 'Class 5 (studying in Class 6)' }, 'education_level').edu_plain_studying, undefined);
  assert.equal(facts({ ...child, attending: 'attended before' }, 'education_level').edu_plain_studying, undefined);
  assert.ok(risk(facts(child, 'education_level'), model) > risk(facts({ ...child, education_level: 'Class 5 (studying in Class 6)' }, 'education_level'), model));
});

test('an occupation that names two kinds of work is marked, and one kind of work is not', () => {
  const person = { id: 'p1', name: 'Mohan Lal', age: '45', occupation: 'farmer, also drives a tempo' };
  assert.equal(facts(person, 'occupation').two_works, 1);
  assert.equal(facts({ ...person, occupation: 'farmer' }, 'occupation').two_works, undefined);
});

test('the share of red answers counts the person\'s other answers, not the one being scored', () => {
  const person = { id: 'p1', name: 'Mohan Lal', age: '45', religion: 'Hindu', review: ['age', 'religion'] };
  assert.equal(facts(person, 'religion').person_red_share, 1 / 2);
  assert.equal(facts(person, 'name').person_red_share, 2 / 2);
});

test('the trainer gives a positive weight to a fact that goes with wrong answers and a negative one to a fact that goes with right ones', () => {
  const xs = [];
  const ys = [];
  for (let i = 0; i < 400; i += 1) {
    const risky = i % 4 === 0;
    const safe = i % 4 === 1;
    xs.push([...(risky ? [[0, 1]] : []), ...(safe ? [[1, 1]] : [])]);
    ys.push(risky ? Number(i % 8 === 0) : Number(i % 40 === 2));
  }
  const learned = fit(xs, ys, 2, 1);
  assert.ok(learned[0] > 0);
  assert.ok(learned[1] < 0);
});
