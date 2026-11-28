import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, applyUpdates, missingFor, looksWrong, needsReview, askList, readback, encodeShare, decodeShare, progress, toCsv } from '../public/schema.js';
import { DEMO } from '../public/demo.js';

const keys = (person) => missingFor(person).map((f) => f.key);
const play = (persons, lines) => lines.reduce((list, line) => applyUpdates(list, line.updates).persons, persons);

test('a new person gets an id and only the fields that were said', () => {
  const { persons, changed } = applyUpdates([], [{ id: null, name: 'Ramesh', age: '52', religion: null }]);
  assert.equal(persons.length, 1);
  assert.equal(persons[0].id, 'p1');
  assert.equal(persons[0].religion, undefined);
  assert.deepEqual(changed.p1, ['name', 'age']);
});

test('null fields never erase what is already on the sheet', () => {
  const start = [{ id: 'p1', name: 'Ramesh', age: '52' }];
  const { persons } = applyUpdates(start, [{ id: 'p1', name: null, age: null, religion: 'Hindu' }]);
  assert.equal(persons[0].age, '52');
  assert.equal(persons[0].religion, 'Hindu');
});

test('an update without an id joins the person with the same name', () => {
  const start = [{ id: 'p1', name: 'Sunita Devi' }];
  const { persons } = applyUpdates(start, [{ id: null, name: 'sunita devi', age: '47' }]);
  assert.equal(persons.length, 1);
  assert.equal(persons[0].age, '47');
});

test('a person the family says does not live here is removed', () => {
  const start = [{ id: 'p1', name: 'Ramesh' }, { id: 'p2', name: 'Guddu' }];
  const { persons } = applyUpdates(start, [], ['p2']);
  assert.deepEqual(persons.map((p) => p.id), ['p1']);
});

test('marriage questions are asked only of people who have married', () => {
  assert.ok(!keys({ marital_status: 'never married' }).includes('spouse_name'));
  assert.ok(keys({ marital_status: 'widowed' }).includes('spouse_name'));
  assert.ok(keys({ marital_status: 'widowed' }).includes('age_at_marriage'));
});

test('education level is skipped for someone who never studied', () => {
  assert.ok(!keys({ literate: 'no', attending: 'never attended' }).includes('education_level'));
  assert.ok(keys({ literate: 'yes' }).includes('education_level'));
});

test('literacy is not asked of a child under seven', () => {
  assert.ok(!keys({ age: '4' }).includes('literate'));
  assert.ok(keys({ age: '9' }).includes('literate'));
});

test('what nobody has answered is listed once for the whole family', () => {
  const persons = [
    { id: 'p1', name: 'Ramesh', religion: 'Hindu' },
    { id: 'p2', name: 'Sunita', religion: 'Hindu', nationality: 'Indian' },
  ];
  const { everyone, people } = askList(persons);
  const shared = everyone.map((f) => f.key);
  assert.ok(shared.includes('caste'));
  assert.ok(!shared.includes('religion'));
  assert.ok(!shared.includes('nationality'));
  const ramesh = people.find((g) => g.person.id === 'p1').fields.map((f) => f.key);
  assert.ok(ramesh.includes('nationality'));
  assert.ok(!ramesh.includes('caste'));
});

test('the demo conversation leaves gaps, and the follow-up questions close them', () => {
  const afterTalk = play([], DEMO.talk);
  assert.equal(afterTalk.length, 5);
  const gaps = askList(afterTalk);
  assert.deepEqual(gaps.everyone.map((f) => f.key), [
    'nationality', 'sc_st', 'disability', 'digital_literate', 'birthplace', 'permanent_address',
    'covid_vaccine', 'bank_accounts', 'mobile', 'aadhaar', 'passport',
  ]);
  assert.ok(gaps.people.length > 0);

  const afterFollowUp = play(afterTalk, DEMO.followUp);
  const { done, total } = progress(afterFollowUp);
  assert.equal(done, total);
  assert.deepEqual(askList(afterFollowUp), { everyone: [], people: [] });
});

test('the read-back skips what is not known yet', () => {
  const text = readback([{ id: 'p1', name: 'Ramesh Kumar', age: '52', relation: 'head' }, { id: 'p2', name: 'Sunita Devi' }]);
  assert.match(text, /कुल 2 लोग/);
  assert.match(text, /Ramesh Kumar, 52 साल, head/);
  assert.doesNotMatch(text, /undefined/);
});

test('the share link round-trips the sheet, including Hindi text', async () => {
  const persons = [{ id: 'p1', name: 'रमेश', age: '52' }, { id: 'p2', name: 'Sunita', caste: 'not stated', aadhaar: '123456789012' }];
  assert.deepEqual(await decodeShare(await encodeShare(persons)), persons);
});

test('work, moving and children questions are asked only of the people they apply to', () => {
  assert.ok(keys({ work_status: 'main worker' }).includes('occupation'));
  assert.ok(!keys({ work_status: 'main worker' }).includes('seeking_work'));
  assert.ok(keys({ work_status: 'non-worker' }).includes('non_work_activity'));
  // The gazette asks questions 23 and 24 of marginal and semi-marginal workers too.
  assert.ok(keys({ work_status: 'marginal worker' }).includes('non_work_activity'));
  assert.ok(keys({ work_status: 'semi-marginal worker' }).includes('seeking_work'));
  assert.ok(!keys({ work_status: 'main worker' }).includes('non_work_activity'));
  assert.ok(!keys({ work_status: 'non-worker' }).includes('occupation'));
  assert.ok(!keys({ last_residence: 'always lived here' }).includes('migration_reason'));
  assert.ok(keys({ last_residence: 'Bansdih, Ballia' }).includes('migration_reason'));
  assert.ok(keys({ sex: 'female', marital_status: 'widowed' }).includes('children_born'));
  assert.ok(!keys({ sex: 'female', marital_status: 'widowed' }).includes('children_last_year'));
  assert.ok(!keys({ sex: 'male', marital_status: 'currently married' }).includes('children_born'));
  assert.ok(!keys({ age: '17' }).includes('voter_id'));
  assert.ok(keys({ age: '17' }).includes('aadhaar'));
});

test('a mobile or Aadhaar number with the wrong count of digits is flagged', () => {
  const field = (key) => FIELDS.find((f) => f.key === key);
  assert.ok(looksWrong(field('aadhaar'), '1234 5678 901'));
  assert.ok(!looksWrong(field('aadhaar'), '1234 5678 9012'));
  assert.ok(looksWrong(field('mobile'), '98765'));
  assert.ok(!looksWrong(field('mobile'), 'none'));
  assert.ok(!looksWrong(field('voter_id'), 'ABC1234567'));
});

test('saved households export as a spreadsheet with a row per person', () => {
  const csv = toCsv([
    { house: '12', building: '7', block: '101', status: 'pending', persons: [{ name: 'Ramesh "Raju" Kumar', age: '45' }, { name: '=SUM(A1)', aadhaar: '123456789012' }] },
    { house: '13', building: '', block: '101', status: 'entered', persons: [{ name: 'Sunita' }] },
  ]);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 4); // the headings, then three people
  assert.ok(lines[0].startsWith('"House no.","Building no.","Block","Status","Q1 Name"'));
  assert.equal(lines[0].split('","').length, 4 + FIELDS.length + 1); // the last column lists the answers to check
  assert.ok(lines[1].startsWith('"12","7","101","pending","Ramesh ""Raju"" Kumar"'));
  assert.ok(lines[2].includes(`"'=SUM(A1)"`)); // not left to run as a formula
  assert.ok(lines[3].startsWith('"13","","101","entered","Sunita"'));
});

test('an answer the app is unsure of is marked until it is said again plainly', async () => {
  let { persons, changed } = applyUpdates([], [{ id: null, name: 'Shanti Devi', age: '70', unsure: ['age'] }]);
  assert.ok(needsReview(persons[0], 'age'));
  assert.ok(!needsReview(persons[0], 'name'));
  assert.match(toCsv([{ house: '1', building: '', block: '', status: 'pending', persons }]).split('\r\n')[1], /"Age"$/); // named in the last column
  assert.ok(needsReview((await decodeShare(await encodeShare(persons)))[0], 'age')); // and it travels with a shared sheet

  ({ persons, changed } = applyUpdates(persons, [{ id: 'p1', age: '70', unsure: ['age'] }]));
  assert.deepEqual(changed, {}); // the same doubtful answer again changes nothing

  ({ persons, changed } = applyUpdates(persons, [{ id: 'p1', age: '70', unsure: [] }]));
  assert.ok(!needsReview(persons[0], 'age'));
  assert.equal(persons[0].review, undefined);
  assert.deepEqual(changed.p1, ['age']); // confirmed, so it shows as just heard
});

test('the demo visit marks one answer for checking and later clears it', () => {
  const afterTalk = play([], DEMO.talk);
  assert.deepEqual(afterTalk.flatMap((p) => p.review || []), ['age']);
  assert.equal(play(afterTalk, DEMO.followUp).some((p) => p.review), false);
});
