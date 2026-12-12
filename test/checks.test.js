import test from 'node:test';
import assert from 'node:assert/strict';
import { crossChecks, markClashes, clashOf, needsReview, setReview, keepApprovals, applyUpdates } from '../public/schema.js';
import { EN } from '../public/i18n.js';

const TODAY = new Date('2026-12-13');
const rules = (persons) => crossChecks(persons, TODAY).map((f) => `${f.id}.${f.key}:${f.rule}`).sort();
const FAMILY = [
  { id: 'p1', name: 'Ramesh', relation: 'head', sex: 'male', age: '45', marital_status: 'currently married', age_at_marriage: '24', spouse_name: 'Sunita', education_level: 'Class 10', literate: 'yes', work_status: 'main worker', years_here: '45', aadhaar: '234567890124', voter_id: 'ABC1234567', driving_licence: 'yes' },
  { id: 'p2', name: 'Sunita', relation: 'wife', sex: 'female', age: '40', marital_status: 'currently married', age_at_marriage: '19', spouse_name: 'Ramesh', children_born: '1 son, 1 daughter', children_surviving: '1 son, 1 daughter', children_last_year: 'none', years_here: '21 years', aadhaar: '345678901235' },
  { id: 'p3', name: 'Kiran', relation: 'son', sex: 'male', age: '15', marital_status: 'never married', father_name: 'Ramesh', mother_name: 'Sunita', education_level: 'Class 9 (studying in Class 10)', work_status: 'non-worker' },
];
const withChange = (id, change) => FAMILY.map((p) => (p.id === id ? { ...p, ...change } : p));

test('a family whose answers agree raises nothing', () => {
  assert.deepEqual(rules(FAMILY), []);
});

test('an empty or vague answer never sets a rule off', () => {
  assert.deepEqual(rules([{ id: 'p1', name: 'Asha', age: 'around 70', age_at_marriage: '18', children_born: 'several', children_surviving: '2 sons', years_here: 'a long time' }]), []);
  assert.deepEqual(rules([{ id: 'p1', name: '(wife of the head)', relation: 'wife' }]), []);
});

test('each rule names the answer to look at again', () => {
  const cases = [
    [withChange('p1', { age: '900' }), 'p1.age:ageHigh'],
    [withChange('p2', { age_at_marriage: '45' }), 'p2.age_at_marriage:marriedLater'],
    [withChange('p3', { age: '8', education_level: '', marital_status: 'currently married' }), 'p3.marital_status:marriedChild'],
    [withChange('p2', { marital_status: 'never married' }), 'p2.marital_status:spouseButSingle'],
    [withChange('p2', { sex: 'male' }), 'p2.sex:sexRelation'],
    [withChange('p3', { age: '38' }), 'p3.age:parentGap'],
    [withChange('p2', { children_surviving: '3' }), 'p2.children_surviving:moreLiving'],
    [withChange('p2', { children_last_year: '3 sons' }), 'p2.children_last_year:moreLastYear'],
    [withChange('p2', { years_here: 'since 1975' }), 'p2.years_here:livedLonger'],
    [withChange('p1', { dob: '12 March 1990' }), 'p1.dob:birthYear'],
    [withChange('p3', { age: '9' }), 'p3.education_level:classTooHigh'],
    [withChange('p3', { education_level: 'Graduate' }), 'p3.education_level:degreeYoung'],
    [withChange('p1', { literate: 'no' }), 'p1.literate:schooledNotLiterate'],
    [withChange('p3', { age: '3', education_level: '', work_status: 'main worker' }), 'p3.work_status:workerChild'],
    [withChange('p3', { voter_id: 'XYZ7654321' }), 'p3.voter_id:voterYoung'],
    [withChange('p3', { driving_licence: 'yes' }), 'p3.driving_licence:licenceYoung'],
  ];
  for (const [persons, expected] of cases) assert.ok(rules(persons).includes(expected), `${expected} in ${rules(persons)}`);
});

test('what is being studied is not counted as passed', () => {
  assert.deepEqual(rules([{ id: 'p1', name: 'Pooja', age: '18', literate: 'yes', education_level: 'Class 12 (studying B.Sc 1st year)' }]), []);
  assert.deepEqual(rules([{ id: 'p1', name: 'Golu', age: '6', education_level: 'none (studying in Class 1)' }]), []);
});

test('two heads, and one document on two people, are marked on both', () => {
  assert.deepEqual(rules(withChange('p2', { relation: 'head' })).filter((r) => r.includes('twoHeads')), ['p1.relation:twoHeads', 'p2.relation:twoHeads']);
  assert.deepEqual(rules(withChange('p2', { aadhaar: '2345 6789 0124' })).filter((r) => r.includes('sameDocument')), ['p1.aadhaar:sameDocument', 'p2.aadhaar:sameDocument']);
  // A mobile number shared by the family is normal, and "none" is not a document.
  assert.deepEqual(rules(FAMILY.map((p) => ({ ...p, mobile: '9876543210', passport: 'none' }))), []);
});

test('every rule has a sentence, with the blanks the rule fills', () => {
  const persons = [
    { id: 'a', name: 'A', relation: 'head', sex: 'female', age: '130', marital_status: 'never married', spouse_name: 'B', age_at_marriage: '140', children_born: '1', children_surviving: '2', children_last_year: '2', years_here: '150', dob: '1990', aadhaar: '234567890124' },
    { id: 'b', name: 'B', relation: 'head', sex: 'male', age: '4', marital_status: 'currently married', mother_name: 'A', work_status: 'main worker', voter_id: 'ABC1234567', driving_licence: 'yes', education_level: 'Class 8', literate: 'no', aadhaar: '234567890124' },
    { id: 'c', name: 'C', relation: 'son', sex: 'female', age: '12', education_level: 'Graduate' },
    { id: 'd', name: 'D', relation: 'daughter', sex: 'female', age: '125', mother_name: 'A' },
  ];
  const found = crossChecks(persons, TODAY);
  const seen = new Set(found.map((f) => f.rule));
  const sentences = Object.keys(EN).filter((key) => key.startsWith('c.')).map((key) => key.slice(2));
  assert.deepEqual([...seen].sort(), sentences.sort(), 'this household sets off every rule there is a sentence for');
  for (const f of found) {
    const blanks = (EN[`c.${f.rule}`].match(/\{\w+\}/g) || []).map((b) => b.slice(1, -1)).sort();
    assert.deepEqual(Object.keys(f.args).sort(), blanks, f.rule);
  }
});

test('a finding turns the answer red, and it clears when the answers agree again', () => {
  let persons = markClashes(withChange('p2', { age_at_marriage: '45' }), TODAY);
  const sunita = () => persons.find((p) => p.id === 'p2');
  assert.ok(needsReview(sunita(), 'age_at_marriage'));
  assert.equal(clashOf(sunita(), 'age_at_marriage').rule, 'marriedLater');
  assert.deepEqual(clashOf(sunita(), 'age_at_marriage').args, { at: '45', age: '40' });
  // The family corrects the other answer: her age was misheard.
  persons = markClashes(persons.map((p) => (p.id === 'p2' ? { ...p, age: '50' } : p)), TODAY);
  assert.equal(needsReview(sunita(), 'age_at_marriage'), false);
  assert.equal(sunita().clash, undefined);
});

test('an answer the enumerator has checked is not marked again while nothing changes', () => {
  let persons = markClashes(withChange('p3', { driving_licence: 'yes' }), TODAY);
  setReview(persons.find((p) => p.id === 'p3'), 'driving_licence', false); // "It is correct"
  persons = markClashes(persons, TODAY);
  persons = markClashes(persons, TODAY);
  assert.equal(needsReview(persons.find((p) => p.id === 'p3'), 'driving_licence'), false);
  assert.equal(clashOf(persons.find((p) => p.id === 'p3'), 'driving_licence'), null);
  // A new age is a new finding.
  persons = markClashes(persons.map((p) => (p.id === 'p3' ? { ...p, age: '14' } : p)), TODAY);
  assert.ok(needsReview(persons.find((p) => p.id === 'p3'), 'driving_licence'));
});

test('a red mark the app put there for its own doubt is not cleared by a rule', () => {
  const doubted = withChange('p2', { age_at_marriage: '45', review: ['age_at_marriage'] });
  let persons = markClashes(doubted, TODAY);
  persons = markClashes(persons.map((p) => (p.id === 'p2' ? { ...p, age: '50' } : p)), TODAY);
  assert.ok(needsReview(persons.find((p) => p.id === 'p2'), 'age_at_marriage'), 'still red: the app was unsure of it anyway');
});

test('when the family says the red answer again, differently, its own doubt stands', () => {
  let persons = markClashes(withChange('p2', { age_at_marriage: '45' }), TODAY);
  // New talk gives another age at marriage, and Claude is unsure of it.
  persons = markClashes(applyUpdates(persons, [{ id: 'p2', age_at_marriage: '18', unsure: ['age_at_marriage'] }]).persons, TODAY);
  const sunita = persons.find((p) => p.id === 'p2');
  assert.ok(needsReview(sunita, 'age_at_marriage'));
  assert.equal(clashOf(sunita, 'age_at_marriage'), null, 'red for doubt now, not for a clash');
});

test('a new red mark on an approved member takes the approval away', () => {
  const before = markClashes(FAMILY.map((p) => ({ ...p, approved: true })), TODAY);
  const after = keepApprovals(before, markClashes(before.map((p) => (p.id === 'p1' ? { ...p, age: '20' } : p)), TODAY));
  // Ramesh at 20 is younger than his age at marriage, and only 5 years older than his son.
  assert.equal(after.find((p) => p.id === 'p1').approved, undefined);
  assert.equal(after.find((p) => p.id === 'p3').approved, undefined);
  assert.equal(after.find((p) => p.id === 'p2').approved, true);
});

test('what the server\'s checks found travels with the answer to the person it belongs to', () => {
  const { persons, checks } = applyUpdates(FAMILY, [
    { id: 'p2', mobile: '9876543210', checks: { mobile: { sure: true, quoted: true, heard: true, length: true } } },
    { id: null, name: 'Meena', age: '70', checks: { name: { sure: true, quoted: true }, age: { sure: false, quoted: true } } },
  ]);
  const meena = persons.find((p) => p.name === 'Meena');
  assert.deepEqual(checks.p2, { mobile: { sure: true, quoted: true, heard: true, length: true } });
  assert.deepEqual(checks[meena.id].age, { sure: false, quoted: true });
});
