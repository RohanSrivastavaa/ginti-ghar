import test from 'node:test';
import assert from 'node:assert/strict';
import { toCsv } from '../public/schema.js';
import { parseCsv, readSheet, readKey, score, report } from '../lab/realscore.js';

// Every sheet here goes through the app's own export, so the scorer reads exactly what the owner downloads.
const exported = (persons) => toCsv([{ house: '12', building: '3', block: '7', status: 'entered', persons }]);
const run = (persons, people) => score(readSheet(exported(persons)), readKey({ people }));
const row = (result, field) => result.rows.find((r) => r.field === field);

test('a right answer the app did not mark to check is right and green', () => {
  const result = run([{ name: 'Sunil Yadav', age: '41' }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]);
  assert.equal(row(result, 'age').outcome, 'right green');
});

test('a right answer the app marked to check is right but red', () => {
  const result = run([{ name: 'Sunil Yadav', age: '41', review: ['age'] }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]);
  assert.equal(row(result, 'age').outcome, 'right red');
});

test('a wrong answer the app marked to check is caught', () => {
  const result = run([{ name: 'Sunil Yadav', age: '14', review: ['age'] }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]);
  assert.equal(row(result, 'age').outcome, 'wrong red');
});

test('a wrong answer the app did not mark to check is a silent error', () => {
  const result = run([{ name: 'Sunil Yadav', age: '14' }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]);
  assert.equal(row(result, 'age').outcome, 'wrong green');
});

test('an answer the app left blank is counted as empty', () => {
  const result = run([{ name: 'Sunil Yadav' }], [{ name: 'Sunil Yadav', answers: { religion: 'Hindu' } }]);
  assert.equal(row(result, 'religion').outcome, 'empty');
  assert.equal(row(result, 'religion').got, null);
});

test('an Aadhaar number is compared by its last four digits, the only ones the export keeps', () => {
  const persons = [{ name: 'Sunil Yadav', aadhaar: '2345 6789 4821' }];
  assert.equal(row(run(persons, [{ name: 'Sunil Yadav', answers: { aadhaar: '234567894821' } }]), 'aadhaar').outcome, 'right green');
  assert.equal(row(run(persons, [{ name: 'Sunil Yadav', answers: { aadhaar: '4821' } }]), 'aadhaar').outcome, 'right green');
  assert.equal(row(run(persons, [{ name: 'Sunil Yadav', answers: { aadhaar: '2345 6789 4812' } }]), 'aadhaar').outcome, 'wrong green');
  assert.equal(row(run(persons, [{ name: 'Sunil Yadav', answers: { aadhaar: 'none' } }]), 'aadhaar').outcome, 'wrong green');
});

test('an answer matching any spelling the key accepts is right, and any other spelling is wrong', () => {
  const people = [{ name: 'Sunil Yadav', answers: { education_level: ['Class 10', '10th pass'] } }];
  assert.equal(row(run([{ name: 'Sunil Yadav', education_level: '10th Pass' }], people), 'education_level').outcome, 'right green');
  assert.equal(row(run([{ name: 'Sunil Yadav', education_level: 'matric' }], people), 'education_level').outcome, 'wrong green');
});

test('people are matched by name ignoring case and extra spaces', () => {
  const result = run([{ name: 'Sunil  Yadav', age: '41' }], [{ name: ' sunil yadav ', answers: { age: '41' } }]);
  assert.equal(row(result, 'age').outcome, 'right green');
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unkeyed, []);
});

test('answers the app filled that the key does not have are counted as extras, but not the name', () => {
  const result = run([{ name: 'Sunil Yadav', age: '41', religion: 'Hindu', caste: 'Yadav' }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]);
  assert.deepEqual(result.rows.filter((r) => r.outcome === 'extra').map((r) => r.field), ['religion', 'caste']);
});

test('a number with the wrong count of digits counts as marked, as the screen shows it red', () => {
  const result = run([{ name: 'Sunil Yadav', mobile: '98765012' }], [{ name: 'Sunil Yadav', answers: { mobile: '9876501234' } }]);
  assert.equal(row(result, 'mobile').outcome, 'wrong red');
});

test('the apostrophe the export puts before a formula-like cell is not part of the answer', () => {
  const result = run([{ name: 'Sunil Yadav', mobile: '+91 98765 01234' }], [{ name: 'Sunil Yadav', answers: { mobile: '+91 98765 01234' } }]);
  assert.equal(row(result, 'mobile').got, '+91 98765 01234');
  assert.equal(row(result, 'mobile').outcome, 'right red'); // twelve digits is not a mobile number, so the screen showed it red
});

test('a person in the key who is not on the sheet has every answer empty', () => {
  const result = run([{ name: 'Sunil Yadav' }], [{ name: 'Ankit Yadav', answers: { age: '14', sex: 'male' } }]);
  assert.deepEqual(result.rows.map((r) => r.outcome), ['empty', 'empty']);
  assert.deepEqual(result.missing, ['Ankit Yadav']);
  assert.deepEqual(result.unkeyed, ['Sunil Yadav']);
});

test('two people on the sheet with the same name stop the scoring instead of a guess', () => {
  assert.throws(() => run([{ name: 'Sunil Yadav' }, { name: 'sunil yadav' }], [{ name: 'Sunil Yadav', answers: { age: '41' } }]), /2 people on the sheet are named/);
});

test('a key with a field the sheet does not have, or an empty answer, is refused', () => {
  assert.throws(() => readKey({ people: [{ name: 'Sunil Yadav', answers: { agee: '41' } }] }), /"agee" is not a field/);
  assert.throws(() => readKey({ people: [{ name: 'Sunil Yadav', answers: { age: '' } }] }), /is empty/);
});

test('a file that is not the app\'s export is refused', () => {
  assert.throws(() => readSheet('Name,Age\r\nSunil Yadav,41'), /not the app's export/);
});

test('the export saved again from a spreadsheet, with bare cells and plain line ends, reads the same', () => {
  const csv = exported([{ name: 'Sunil Yadav', age: '41', review: ['age'] }]);
  const resaved = parseCsv(csv).map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',')).join('\n');
  assert.deepEqual(readSheet(resaved), readSheet(csv));
});

test('the report gives the headline numbers and every mismatch, with Aadhaar shown by its last four digits', () => {
  const persons = [{ name: 'Sunil Yadav', age: '14', sex: 'male', religion: 'Hindu', aadhaar: '2345 6789 4821', review: ['religion'] }];
  const people = [{ name: 'Sunil Yadav', answers: { age: '41', sex: 'male', religion: 'Hindu', aadhaar: '2345 6789 4812', mobile: '9876501234' } }];
  const text = report(run(persons, people));
  assert.match(text, /Answers in the key: 5\n/);
  assert.match(text, /Filled by the app: 4 \(80\.0%\)/);
  assert.match(text, /Right: 2 of 4 filled \(50\.0%\)/);
  assert.match(text, /Silent errors: 2 of 3 answers not marked to check \(66\.7%\)/);
  assert.match(text, /Sunil Yadav, Age: the app had "14", the key says "41"\. Not marked: a silent error\./);
  assert.match(text, /Sunil Yadav, Aadhaar number: the app had "XXXX XXXX 4821", the key says "XXXX XXXX 4812"\./);
  assert.match(text, /Left empty:\n {2}Sunil Yadav: Mobile number/);
  assert.doesNotMatch(text, /6789/);
});
