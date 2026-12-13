import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { linkFamily, applyUpdates, confirmValue, surnameFor, needsReview, reviewKeys, keepApprovals, markClashes, clashOf, toCsv, encodeShare, decodeShare } from '../public/schema.js';

const family = () => [
  { id: 'p1', name: 'Ramesh Kumar Verma', relation: 'head', sex: 'male' },
  { id: 'p2', name: 'Sunita', relation: 'wife', sex: 'female' },
  { id: 'p3', name: 'Kiran', relation: 'son', sex: 'male' },
  { id: 'p4', name: 'Meena', relation: 'daughter', sex: 'female' },
];
const named = (persons, id) => persons.find((p) => p.id === id);

test('members who gave only a first name are shown with the head’s surname, and the stored name stays as heard', () => {
  const persons = linkFamily(family());
  for (const id of ['p2', 'p3', 'p4']) assert.equal(surnameFor(named(persons, id)), 'Verma');
  assert.deepEqual(persons.map((p) => p.name), ['Ramesh Kumar Verma', 'Sunita', 'Kiran', 'Meena']);
  assert.equal(surnameFor(named(persons, 'p1')), null);
  assert.equal(named(persons, 'p3').mother_name, 'Sunita'); // links copy the name as heard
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

test('a name said with a surname, a son-in-law, a grandson, an unknown relation and a married sister get nothing', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head' },
    { id: 'p2', name: 'Sunita Sharma', relation: 'wife' },
    { id: 'p3', name: 'Arun', relation: 'son-in-law' },
    { id: 'p4', name: 'Pinky' },
    { id: 'p5', name: 'Geeta', relation: 'sister', marital_status: 'currently married' },
    { id: 'p6', name: '(second child of Ramesh)', relation: 'son' },
    { id: 'p7', name: 'Arjun', relation: 'grandson' },
  ]);
  assert.ok(persons.every((p) => surnameFor(p) === null));
});

test('a head with a one-word name, or a last word that ends first names, gives no surname', () => {
  for (const head of ['Ramesh', 'Harish Chandra', 'Ramesh Kumar', 'हरीश चंद्र']) {
    const persons = linkFamily([{ id: 'p1', name: head, relation: 'head' }, { id: 'p2', name: 'Vikas', relation: 'son' }]);
    assert.equal(surnameFor(persons[1]), null, head);
  }
});

test('nothing is suggested when the head’s name, the member’s name or the relation is in doubt', () => {
  for (const [id, key] of [['p1', 'name'], ['p2', 'name'], ['p2', 'relation']]) {
    const persons = linkFamily(family().map((p) => (p.id === id ? { ...p, review: [key] } : p)));
    assert.equal(surnameFor(named(persons, 'p2')), null, `${id} ${key}`);
  }
});

test('a parent or spouse with another surname means no suggestion: a grandson with Rao parents gets nothing', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head', sex: 'male' },
    { id: 'p2', name: 'Arjun', relation: 'son', father_name: 'Suresh Rao', mother_name: 'Lata Rao' },
    { id: 'p3', name: 'Pooja', relation: 'daughter-in-law', father_name: 'Mohan Sharma' },
    { id: 'p4', name: 'Vijay', relation: 'grandson', father_name: 'Suresh Rao', mother_name: 'Lata Rao' },
    { id: 'p5', name: 'Kiran', relation: 'son', father_name: 'Ramesh Verma', mother_name: 'not stated' },
  ]);
  assert.deepEqual(persons.map((p) => surnameFor(p)), [null, null, null, null, 'Verma']);
});

test('the parent-age red mark still fires for a member with a suggested surname', () => {
  const persons = markClashes(linkFamily([
    { id: 'p1', name: 'Ramesh Kumar Verma', relation: 'head', sex: 'male', age: '50' },
    { id: 'p2', name: 'Sunita', relation: 'wife', sex: 'female', age: '40' },
    { id: 'p3', name: 'Kiran', relation: 'son', sex: 'male', age: '35' },
  ]));
  const kiran = named(persons, 'p3');
  assert.equal(surnameFor(kiran), 'Verma');
  assert.equal(clashOf(kiran, 'age').rule, 'parentGap');
  assert.equal(clashOf(kiran, 'age').args.parent, 'Sunita');
});

test('two Sunitas are not merged: a new Sunita Verma is a new member', () => {
  let persons = linkFamily(family());
  persons = linkFamily(applyUpdates(persons, [{ id: null, name: 'Sunita Verma', relation: 'sister' }]).persons);
  assert.equal(persons.length, 5);
  assert.equal(named(persons, 'p2').name, 'Sunita');
  assert.equal(named(persons, 'p5').name, 'Sunita Verma');
});

test('a full name heard later wins, and stays when the head’s name is corrected', () => {
  let persons = linkFamily(family());
  persons = linkFamily(applyUpdates(persons, [{ id: 'p2', name: 'Sunita Verma' }, { id: 'p3', name: 'Kiran Sharma' }]).persons);
  assert.equal(surnameFor(named(persons, 'p2')), null);
  persons = linkFamily(applyUpdates(persons, [{ id: 'p1', name: 'Ramesh Kumar Yadav' }]).persons);
  assert.equal(named(persons, 'p2').name, 'Sunita Verma');
  assert.equal(named(persons, 'p3').name, 'Kiran Sharma');
  assert.equal(surnameFor(named(persons, 'p4')), null); // her mother now has another surname than the head
});

test('a suggestion follows a corrected head’s name', () => {
  let persons = linkFamily(family());
  persons = linkFamily(applyUpdates(persons, [{ id: 'p1', name: 'Ramesh Kumar Yadav' }]).persons);
  assert.equal(surnameFor(named(persons, 'p2')), 'Yadav');
  assert.equal(named(persons, 'p2').name, 'Sunita');
});

test('a name the enumerator edits or saves is plain from then on', () => {
  let persons = linkFamily(family());
  // Typed by hand without the surname, and saved unchanged, as setAnswer does it.
  for (const [id, typed] of [['p2', 'Sunita'], ['p3', 'Kiran']]) {
    const p = named(persons, id);
    p.name = typed;
    confirmValue(p, 'name');
  }
  persons = linkFamily(persons);
  assert.equal(surnameFor(named(persons, 'p2')), null);
  assert.equal(surnameFor(named(persons, 'p3')), null);
  assert.equal(surnameFor(named(persons, 'p4')), 'Verma');
});

test('a suggestion shows in the screen’s own script beside a name written there', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head', shown: { hi: { name: 'रमेश वर्मा' } } },
    { id: 'p2', name: 'Sunita', relation: 'wife', shown: { hi: { name: 'सुनीता' } } },
    { id: 'p3', name: 'सुनीता', relation: 'daughter' },
  ]);
  assert.equal(surnameFor(persons[1], 'hi'), 'वर्मा');
  assert.equal(surnameFor(persons[1], 'en'), 'Verma');
  assert.equal(surnameFor(persons[2]), null); // a name in another script than the head's
});

test('the export writes the full name and lists the surname to check, and a share code carries it', async () => {
  const persons = linkFamily(family());
  const csv = toCsv([{ house: '14', building: '3', block: '2', status: 'pending', persons }]);
  const sunita = csv.split('\r\n').find((row) => row.includes('"wife"'));
  assert.ok(sunita.includes('"Sunita Verma"'));
  assert.ok(sunita.includes('Name: surname suggested from the head'));
  const shared = await decodeShare(await encodeShare(persons));
  assert.equal(shared[1].name, 'Sunita');
  assert.equal(surnameFor(shared[1]), 'Verma');
  assert.equal(surnameFor(shared[0]), null);
});

test('nothing is suggested when the head’s relation is in doubt', () => {
  const persons = linkFamily(family().map((p) => (p.id === 'p1' ? { ...p, review: ['relation'] } : p)));
  assert.equal(surnameFor(named(persons, 'p2')), null);
});

test('a first name and a surname in two different scripts are never put together', () => {
  const pair = (head, member) => surnameFor(linkFamily([{ id: 'p1', name: head, relation: 'head' }, { id: 'p2', name: member, relation: 'son' }])[1]);
  assert.equal(pair('Ramesh Verma', 'ಕಿರಣ್'), null); // Kannada and Latin
  assert.equal(pair('रमेश वर्मा', 'ਕਿਰਨ'), null); // Gurmukhi and Devanagari
  assert.equal(pair('ਰਮੇਸ਼ ਵਰਮਾ', 'Kiran'), null); // Latin and Gurmukhi
  assert.equal(pair('ਰਮੇਸ਼ ਵਰਮਾ', 'ਕਿਰਨ'), 'ਵਰਮਾ');
  assert.equal(pair('ರಮೇಶ್ ವರ್ಮಾ', 'ಕಿರಣ್'), 'ವರ್ಮಾ');
});

// Two small pieces of public/app.js, run on their own as test/showcase.test.js does.
const appSrc = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const piece = (name, context) => vm.runInNewContext(appSrc.match(new RegExp(`^const ${name} = (.*);$`, 'm'))[1], context);

test('Save keeps a name heard again while the card was open, unless something was typed', () => {
  const prefillOf = piece('prefillOf', { surnameFor: piece('surnameFor', { sheet: { surnameFor } }) });
  const answerState = piece('answerState', { prefillOf, needsReview });
  const keepsTyped = piece('keepsTyped', { answerState });
  const persons = linkFamily(family());
  const sunita = named(persons, 'p2');
  const open = { key: 'name', prefill: prefillOf(sunita, 'name'), seen: answerState(sunita, 'name') }; // as openAnswer keeps it
  assert.equal(open.prefill, 'Sunita Verma');
  const after = (updates) => named(linkFamily(applyUpdates(persons, updates).persons), 'p2');
  assert.equal(keepsTyped(sunita, open, 'Sunita Verma'), true); // nothing heard: Save keeps the suggestion
  assert.equal(keepsTyped(after([{ id: 'p2', name: 'Sunita Sharma' }]), open, 'Sunita Verma'), false); // heard while open: the heard name stays
  assert.equal(keepsTyped(after([{ id: 'p2', name: 'Sunita Sharma' }]), open, 'Sunita Devi'), true); // typed: what was typed is saved
  // The head corrected while the card was open: the box no longer matches what the chip shows.
  assert.equal(keepsTyped(after([{ id: 'p1', name: 'Ramesh Kumar Yadav' }]), open, 'Sunita Verma'), false);
  // The same full name heard while the card was open, but unsure: its red mark is not saved away unseen.
  const unsure = after([{ id: 'p2', name: 'Sunita Verma', unsure: ['name'] }]);
  assert.ok(needsReview(unsure, 'name'));
  assert.equal(keepsTyped(unsure, open, 'Sunita Verma'), false);
});

test('a name shown in the screen’s own script never takes a surname from another script', () => {
  const persons = linkFamily([
    { id: 'p1', name: 'Ramesh Verma', relation: 'head', shown: { hi: { name: 'Ramesh Verma' } } },
    { id: 'p2', name: 'Sunita', relation: 'wife', shown: { hi: { name: 'सुनीता' } } },
  ]);
  assert.equal(surnameFor(persons[1], 'hi'), null);
  assert.equal(surnameFor(persons[1], 'en'), 'Verma');
});

test('the app starts with an older schema.js that has no surnameFor', () => {
  const imported = appSrc.match(/^import \{([^}]*)\} from '\.\/schema\.js';$/m)[1];
  assert.ok(!/\bsurnameFor\b/.test(imported)); // a missing named import would stop the module from loading
  assert.equal(piece('surnameFor', { sheet: {} })({ name: 'Sunita' }), null);
  assert.equal(piece('surnameFor', { sheet: { surnameFor } })(named(linkFamily(family()), 'p2')), 'Verma');
  assert.doesNotMatch(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /\$\{PREFIX\}v7`/); // the kept copy is replaced as one
});
