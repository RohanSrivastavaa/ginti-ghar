import test from 'node:test';
import assert from 'node:assert/strict';
import { linkFamily, applyUpdates, confirmValue, surnameAdded, needsReview, reviewKeys, keepApprovals, markClashes } from '../public/schema.js';

const family = () => [
  { id: 'p1', name: 'Ramesh Kumar Verma', relation: 'head', sex: 'male' },
  { id: 'p2', name: 'Sunita', relation: 'wife', sex: 'female' },
  { id: 'p3', name: 'Kiran', relation: 'son', sex: 'male' },
  { id: 'p4', name: 'Meena', relation: 'daughter', sex: 'female' },
];
const named = (persons, id) => persons.find((p) => p.id === id);

test('members who gave only a first name take the head’s surname, marked as a suggestion', () => {
  const persons = linkFamily(family());
  assert.equal(named(persons, 'p2').name, 'Sunita Verma');
  assert.equal(named(persons, 'p3').name, 'Kiran Verma');
  assert.equal(named(persons, 'p4').name, 'Meena Verma');
  for (const id of ['p2', 'p3', 'p4']) assert.ok(surnameAdded(named(persons, id), 'name'));
  assert.ok(!surnameAdded(named(persons, 'p1'), 'name'));
  assert.equal(named(persons, 'p1').spouse_name, 'Sunita Verma'); // the family links carry the whole name
});

test('a surname suggestion is never red and does not hold back an approval', () => {
  const before = linkFamily(family()).map((p) => ({ ...p, approved: true }));
  const persons = keepApprovals(before, markClashes(linkFamily(before)));
  for (const p of persons) {
    assert.ok(!needsReview(p, 'name'));
    assert.ok(!reviewKeys(p).includes('name'));
    assert.equal(p.approved, true);
  }
});

test('a name said with a surname, a son-in-law and an unknown relation are left alone', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head' },
    { id: 'p2', name: 'Sunita Sharma', relation: 'wife' },
    { id: 'p3', name: 'Arun', relation: 'son-in-law' },
    { id: 'p4', name: 'Pinky' },
    { id: 'p5', name: 'Geeta', relation: 'sister', marital_status: 'currently married' },
    { id: 'p6', name: '(second child of Ramesh)', relation: 'son' },
  ]);
  assert.deepEqual(persons.map((p) => p.name), ['Ramesh Verma', 'Sunita Sharma', 'Arun', 'Pinky', 'Geeta', '(second child of Ramesh)']);
  assert.ok(persons.every((p) => !surnameAdded(p, 'name')));
});

test('a head with a one-word name gives no surname', () => {
  const persons = linkFamily([{ id: 'p1', name: 'Ramesh', relation: 'head' }, { id: 'p2', name: 'Sunita', relation: 'wife' }]);
  assert.equal(persons[1].name, 'Sunita');
  assert.ok(!surnameAdded(persons[1], 'name'));
});

test('a head whose last word usually ends a first name gives no surname', () => {
  for (const head of ['Harish Chandra', 'Ramesh Kumar', 'हरीश चंद्र']) {
    const persons = linkFamily([{ id: 'p1', name: head, relation: 'head' }, { id: 'p2', name: 'Vikas', relation: 'son' }]);
    assert.equal(persons[1].name, 'Vikas', head);
  }
});

test('Devanagari names take the surname, and so does the name shown on screen', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'रमेश कुमार वर्मा', relation: 'head' },
    { id: 'p2', name: 'सुनीता', relation: 'wife' },
  ]);
  assert.equal(persons[1].name, 'सुनीता वर्मा');
  const shown = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head', shown: { hi: { name: 'रमेश वर्मा' } } },
    { id: 'p2', name: 'Sunita', relation: 'wife', shown: { hi: { name: 'सुनीता' } } },
  ]);
  assert.equal(shown[1].name, 'Sunita Verma');
  assert.equal(shown[1].shown.hi.name, 'सुनीता वर्मा');
});

test('a changed head’s surname moves only the names it filled', () => {
  let persons = linkFamily([...family(), { id: 'p5', name: 'Pooja Sharma', relation: 'daughter-in-law' }]);
  persons = linkFamily(applyUpdates(persons, [{ id: 'p1', name: 'Ramesh Kumar Yadav' }]).persons);
  assert.equal(named(persons, 'p2').name, 'Sunita Yadav');
  assert.equal(named(persons, 'p5').name, 'Pooja Sharma');
  persons = linkFamily(applyUpdates(persons, [{ id: 'p1', name: 'Ramesh' }]).persons);
  assert.equal(named(persons, 'p2').name, 'Sunita'); // no surname to take, so the name as heard
  assert.ok(!surnameAdded(named(persons, 'p2'), 'name'));
});

test('a surname the family says later replaces the suggestion', () => {
  let persons = linkFamily(family());
  persons = linkFamily(applyUpdates(persons, [{ id: 'p2', name: 'Sunita Sharma' }]).persons);
  assert.equal(named(persons, 'p2').name, 'Sunita Sharma');
  assert.ok(!surnameAdded(named(persons, 'p2'), 'name'));
});

test('a name the enumerator edits or keeps is plain and stays as it is', () => {
  let persons = linkFamily(family());
  // Typed by hand without the surname, as setAnswer does it.
  const sunita = named(persons, 'p2');
  sunita.name = 'Sunita';
  confirmValue(sunita, 'name');
  // Kept as filled, with the OK button.
  confirmValue(named(persons, 'p3'), 'name');
  persons = linkFamily(persons);
  persons = linkFamily(applyUpdates(persons, [{ id: 'p1', name: 'Ramesh Kumar Yadav' }]).persons);
  assert.equal(named(persons, 'p2').name, 'Sunita');
  assert.equal(named(persons, 'p3').name, 'Kiran Verma');
  assert.ok(!surnameAdded(named(persons, 'p2'), 'name'));
  assert.ok(!surnameAdded(named(persons, 'p3'), 'name'));
  assert.equal(named(persons, 'p4').name, 'Meena Yadav');
});
