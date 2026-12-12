import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { answerFeatures, risk, markRisky, riskyOf, reasonOf, usable } from '../public/risk.js';
import { applyUpdates, clashOf, confirmValue, decodeShare, encodeShare, markClashes, needsReview, reviewKeys, scoredRiskOf, setReview } from '../public/schema.js';
import { showcaseVisit } from '../public/showcase.js';
import { extractChanges } from '../src/extract.js';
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

const source = { turns: [{ who: 'Family', text: 'made-up words' }] };
const pupil = () => [{ id: 'p1', name: 'Raju', relation: 'son', age: '11', attending: 'attending', education_level: 'Class 6', religion: 'Hindu' }];
const score = (persons, options = {}) => markRisky(persons, {
  model, how: { engine: 'scribe', labels: false }, sourceOf: () => source, ...options,
});
const update = (persons, fields) => applyUpdates(persons, [{ id: 'p1', ...fields }]).persons;

test('missing and malformed weights leave the sheet untouched', () => {
  const persons = pupil();
  assert.ok(usable(model));
  for (const weights of [null, {}, { ...model, bias: '0' }, { ...model, threshold: '0.5' },
    { ...model, threshold: 1 }, { ...model, weights: [] }, { ...model, weights: { bad: '1' } }]) {
    assert.equal(usable(weights), false);
    const result = score(persons, { model: weights });
    assert.equal(result.persons, persons);
    assert.deepEqual(result.scored, []);
  }
});

test('the learned warning turns a green answer red and travels with the answers to check in a share link', async () => {
  const input = pupil();
  input[0].approved = true;
  const { persons } = score(input);
  const [person] = persons;
  assert.ok(needsReview(person, 'education_level'));
  assert.equal(person.review, undefined);
  assert.deepEqual(riskyOf(person, 'education_level'), { value: 'Class 6', fact: 'edu_plain_studying' });
  assert.equal(person.approved, undefined);
  assert.equal(input[0].approved, true);
  assert.equal(input[0].risky, undefined);
  assert.ok(!needsReview(person, 'religion'));
  assert.deepEqual(reviewKeys(person), ['education_level']);
  const [shared] = await decodeShare(await encodeShare(persons));
  assert.deepEqual(shared.review, ['education_level']);
  assert.equal(shared.risky, undefined);
});

test('an unsure repeat survives the learned warning going away', () => {
  let { persons } = score(pupil());
  persons = update(persons, { education_level: 'Class 6', unsure: ['education_level'] });
  assert.deepEqual(persons[0].review, ['education_level']);
  assert.ok(riskyOf(persons[0], 'education_level'));
  persons = score(update(persons, { attending: 'attended before' })).persons;
  assert.equal(riskyOf(persons[0], 'education_level'), null);
  assert.ok(needsReview(persons[0], 'education_level'));
  assert.deepEqual(persons[0].review, ['education_level']);
});

test('a sure repeat can clear baseline doubt while the learned warning still holds', () => {
  let { persons } = score(pupil());
  persons = update(persons, { education_level: 'Class 6', unsure: ['education_level'] });
  persons = score(update(persons, { education_level: 'Class 6' })).persons;
  assert.equal(persons[0].review, undefined);
  assert.ok(needsReview(persons[0], 'education_level'));
});

test('an unsure repeat restores baseline review on a confirmed value while its model warning stays off', () => {
  let { persons } = score(pupil());
  persons = update(persons, { education_level: 'Class 6', unsure: ['education_level'] });
  confirmValue(persons[0], 'education_level');
  assert.equal(riskyOf(persons[0], 'education_level'), null);
  assert.equal(scoredRiskOf(persons[0], 'education_level').fact, 'edu_plain_studying');
  for (const unsure of [['education_level'], [], ['education_level']]) {
    persons = score(update(persons, { education_level: 'Class 6', unsure })).persons;
    assert.equal(needsReview(persons[0], 'education_level'), Boolean(unsure.length));
    assert.equal(riskyOf(persons[0], 'education_level'), null);
  }
  persons = update(persons, { education_level: 'Class 7' });
  persons = score(update(persons, { education_level: 'Class 6' })).persons;
  assert.ok(riskyOf(persons[0], 'education_level'));
  assert.equal(persons[0].confirmed, undefined);
});

test('typing an age of 130 by hand turns it red with or without weights', () => {
  for (const weights of [model, null]) {
    const persons = pupil();
    persons[0].age = '130';
    confirmValue(persons[0], 'age');
    const checked = score(markClashes(persons), { model: weights, sourceOf: () => ({ byHand: true }) }).persons[0];
    assert.ok(needsReview(checked, 'age'));
    assert.equal(clashOf(checked, 'age').rule, 'ageHigh');
  }
});

test('a confirmed answer turns red when a new consistency warning appears', () => {
  let persons = [{ id: 'p1', name: 'Mohan Lal', age: '50', years_here: '40' }];
  confirmValue(persons[0], 'years_here');
  persons = markClashes(update(persons, { age: '30' }));
  assert.ok(needsReview(persons[0], 'years_here'));
  assert.equal(clashOf(persons[0], 'years_here').rule, 'livedLonger');
});

test('an unsure repeat on a clash-marked answer clears when the clash goes away', () => {
  let persons = markClashes([{ id: 'p1', name: 'Mohan Lal', age: '30', years_here: '40' }]);
  assert.equal(clashOf(persons[0], 'years_here').rule, 'livedLonger');
  persons = markClashes(update(persons, { years_here: '40', unsure: ['years_here'] }));
  assert.ok(needsReview(persons[0], 'years_here'));
  persons = markClashes(update(persons, { age: '50' }));
  assert.equal(needsReview(persons[0], 'years_here'), false);
});

test('Claude receives baseline doubt and the answers, with model results and confirmations omitted', async (t) => {
  const reply = { stop_reason: 'end_turn', parsed_output: { enumerator_name: null, turns: [], speakers: [], updates: [], remove_ids: [] } };
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => reply);
  const { persons } = score(pupil());
  setReview(persons[0], 'age', true);
  confirmValue(persons[0], 'religion');
  await extractChanges({ persons, context: '', utterance: 'made-up words' });
  const [sent] = JSON.parse(parse.mock.calls[0].arguments[0].messages[0].content).household;
  assert.deepEqual(sent.review, ['age']);
  assert.equal(sent.education_level, 'Class 6');
  assert.equal(sent.religion, 'Hindu');
  assert.equal(sent.risky, undefined);
  assert.equal(sent.confirmed, undefined);
});

test('working can distinguish a low score from a field the model never scored', () => {
  const input = pupil();
  setReview(input[0], 'age', true);
  const { persons } = score(input, { sourceOf: (_, key) => {
    if (key === 'name') return { byHand: true };
    if (key !== 'relation') return source;
  } });
  const [person] = persons;
  assert.notEqual(scoredRiskOf(person, 'education_level').fact, null);
  assert.equal(scoredRiskOf(person, 'religion').fact, null);
  for (const key of ['name', 'age', 'relation']) assert.equal(scoredRiskOf(person, key), undefined);
  const sample = showcaseVisit().persons;
  assert.ok(sample.every((p) => Object.keys(p).every((key) => !scoredRiskOf(p, key))));
});

test('the scorer reuses unchanged inputs and refreshes scores affected by a value, the sheet or the transcript', () => {
  const input = [...pupil(), { id: 'p2', name: 'Mohan Lal', age: '45', religion: 'Hindu' }];
  let { persons } = score(input, { heard: '[Family] hello' });
  assert.deepEqual(score(persons, { heard: '[Enumerator] more words' }).scored, []);
  persons = update(persons, { religion: 'Sikh' });
  let result = score(persons, { heard: 'more words' });
  assert.deepEqual(result.scored, [{ id: 'p1', key: 'religion' }]);
  result = score(update(result.persons, { attending: 'attended before' }), { heard: 'more words' });
  assert.deepEqual(result.scored, [{ id: 'p1', key: 'attending' }, { id: 'p1', key: 'education_level' }]);
  setReview(result.persons[1], 'age', true);
  const red = score(result.persons, { heard: 'more words' });
  assert.equal(red.scored.length, Object.keys(input[0]).length + Object.keys(input[1]).length - 2);
  assert.equal(score(red.persons, { heard: 'नहीं, नहीं' }).scored.length, red.scored.length);
});

test('the reason given is the fact with a sentence that adds most to the risk', () => {
  assert.equal(reasonOf({ 'field:occupation': 1, two_works: 1, long_value: 1 }, model), 'two_works');
  assert.equal(reasonOf({ 'field:occupation': 1 }, model), 'other');
});
