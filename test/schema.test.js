import test from 'node:test';
import assert from 'node:assert/strict';
import { tidyHomes, FIELDS, applyUpdates, keepApprovals, quoteFound, missingFor, looksWrong, needsReview, askList, readback, encodeShare, decodeShare, progress, toCsv, digitsHeard, numberWasHeard } from '../public/schema.js';
import { DEMO } from './scripted-visit.js';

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

test('an answer cleared by hand is filled again only from words that were heard, however the person is found', () => {
  const start = [{ id: 'p2', name: 'Sunita Devi', relation: 'wife', cleared: ['spouse_name'] }];
  const unheard = { spouse_name: 'Ramesh Kumar', checks: { spouse_name: { quoted: false } } };
  // Claude may give no id, and the update joins her by her name: the guard still holds.
  for (const update of [{ id: null, name: 'Sunita Devi', ...unheard }, { id: 'p2', ...unheard }]) {
    const { persons, changed } = applyUpdates(start, [update]);
    assert.equal(persons[0].spouse_name, undefined);
    assert.deepEqual(persons[0].cleared, ['spouse_name']);
    assert.equal(changed.p2, undefined);
  }
  // Words found in what was heard fill it, and from then on it is an answer like any other.
  const { persons, changed } = applyUpdates(start, [{ id: null, name: 'Sunita Devi', spouse_name: 'Ramesh Kumar', checks: { spouse_name: { quoted: true } } }]);
  assert.equal(persons[0].spouse_name, 'Ramesh Kumar');
  assert.equal(persons[0].cleared, undefined);
  assert.deepEqual(changed.p2, ['spouse_name']);
  assert.deepEqual(start[0].cleared, ['spouse_name']); // the sheet it was given is left as it was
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
  const persons = [{ id: 'p1', name: 'Ramesh', age: '52', shown: { hi: { name: 'रमेश' } } }, { id: 'p2', name: 'सुनीता', caste: 'not stated', aadhaar: '123456789012' }];
  const back = await decodeShare(await encodeShare(persons));
  // Only the last four digits of an Aadhaar number leave the phone.
  assert.deepEqual(back, [persons[0], { ...persons[1], aadhaar: 'XXXX XXXX 9012' }]);
  assert.ok(!looksWrong(FIELDS.find((f) => f.key === 'aadhaar'), back[1].aadhaar));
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

test('an answer can also be kept as the screen language writes it, until the answer changes', () => {
  const one = applyUpdates([{ id: 'p1', name: 'Ramesh' }], [{ id: 'p1', occupation: 'farmer', sex: 'male', lang: 'hi', shown: { occupation: 'किसान' } }]).persons[0];
  assert.deepEqual(one.shown, { hi: { occupation: 'किसान' } });
  assert.equal(one.occupation, 'farmer'); // what is stored stays in English
  const next = applyUpdates([one], [{ id: 'p1', occupation: 'teacher' }]).persons[0];
  assert.equal(next.shown, undefined);
});

test('saved households export as a spreadsheet with a row per person', () => {
  const csv = toCsv([
    { house: '12', building: '7', block: '101', status: 'pending', persons: [{ name: 'Ramesh "Raju" Kumar', age: '45' }, { name: '=SUM(A1)', aadhaar: '123456789012' }] },
    { house: '13', building: '', block: '101', status: 'entered', persons: [{ name: 'Sunita' }] },
  ]);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 4); // the headings, then three people
  assert.ok(lines[0].startsWith('"House no.","Building no.","Block","Status","Q1 Name"'));
  assert.equal(lines[0].split('","').length, 4 + FIELDS.length + 3); // then whether the family agreed, who is approved, and the answers to check
  assert.ok(lines[1].startsWith('"12","7","101","pending","Ramesh ""Raju"" Kumar"'));
  assert.ok(lines[2].includes(`"'=SUM(A1)"`)); // not left to run as a formula
  assert.ok(lines[2].includes('"XXXX XXXX 9012"') && !csv.includes('123456789012')); // an Aadhaar number is masked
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

test('the digits said in a stretch of talk are read from digits and from number words', () => {
  assert.equal(digitsHeard('mobile 9876543210, Aadhaar 12345678901.'), '987654321012345678901');
  assert.equal(digitsHeard('नाइन आठ सात छह पाँच चार तीन दो एक शून्य'), '9876543210');
  assert.equal(digitsHeard('nine eight double seven, triple zero, one two'), '987700012');
  assert.equal(digitsHeard('ninety eight seventy six fifty, forty three twenty one'), '9876504321');
  assert.equal(digitsHeard('९८७६ ५४३२१०'), '9876543210');
  assert.equal(digitsHeard('[family 2: Manoj] मेरा नंबर 98765 43210 है'), '9876543210'); // the 2 in the label was not said
  assert.equal(digitsHeard('घर में और कौन रहता है?'), '');
});

test('a number on the sheet must be findable in what was heard', () => {
  const heard = '[enumerator] मोबाइल नंबर बताइए। [family 1] 98765 43210, और आधार 1234 5678 9012.';
  assert.ok(numberWasHeard('9876543210', heard));
  assert.ok(numberWasHeard('123456789012', heard));
  assert.ok(!numberWasHeard('9876543211', heard)); // one digit nobody said
  assert.ok(!numberWasHeard('9876543210', 'मेरा मोबाइल नंबर लिख लीजिए')); // nothing was said at all
  assert.ok(numberWasHeard('ABC1234567', 'voter card A B C 1234567')); // only the digits are checked
  assert.ok(numberWasHeard('none', heard) && numberWasHeard('not stated', heard) && numberWasHeard('', heard));
  // a number that starts at the end of one stretch and finishes in the next
  assert.ok(numberWasHeard('9876543210', 'मेरा नंबर 98765' + ' ' + '[family 1] 43210 है'));
});

test('saved households keep one demo run and one copy of each household, newest first', () => {
  const sunita = [{ id: 'p1', name: 'Sunita', age: '42' }];
  const homes = [
    { id: 'a', house: '12', building: '4', block: '7', persons: [{ id: 'p1', name: 'Jagdish Prasad' }] },
    { id: 'b', house: '', building: '', block: '', persons: sunita },
    { id: 'c', house: '12', building: '4', block: '7', persons: [{ id: 'p1', name: 'Jagdish Prasad' }, { id: 'p2', name: 'Kamla Devi' }] },
    { id: 'd', house: '', building: '', block: '', persons: sunita.map((p) => ({ ...p })) },
    { id: 'e', house: '3', building: '', block: '', persons: sunita },
    { id: 'f', house: '', building: '', block: '', persons: [] },
  ];
  const isDemo = (home) => home.house === '12' && home.persons.every((p) => ['Jagdish Prasad', 'Kamla Devi'].includes(p.name));
  const kept = tidyHomes(homes, isDemo);
  assert.deepEqual(kept.map((h) => h.id), ['a', 'b', 'e']);
  assert.equal(kept[0].demo, true);
});

test('family links fill only empty answers and follow a corrected name', async () => {
  const { linkFamily } = await import('../public/schema.js');
  let persons = [
    { id: 'p1', name: 'Ramesh', relation: 'head', sex: 'male' },
    { id: 'p2', name: 'Sunita', relation: 'wife', sex: 'female' },
    { id: 'p3', name: 'Ankit', relation: 'son', sex: 'male', father_name: 'Ramesh Kumar' },
  ];
  persons = linkFamily(persons);
  assert.equal(persons[1].spouse_name, 'Ramesh');
  assert.equal(persons[0].spouse_name, 'Sunita');
  assert.equal(persons[0].marital_status, 'currently married');
  assert.ok(!needsReview(persons[1], 'spouse_name'));
  assert.equal(persons[2].father_name, 'Ramesh Kumar'); // heard, so kept
  assert.equal(persons[2].mother_name, 'Sunita');
  assert.ok(needsReview(persons[2], 'mother_name'));
  persons = applyUpdates(persons, [{ id: 'p1', name: 'Ramesh Yadav' }]).persons;
  persons = linkFamily(persons);
  assert.equal(persons[1].spouse_name, 'Ramesh Yadav');
  persons = applyUpdates(persons, [{ id: 'p2', spouse_name: 'Ramesh Y.' }]).persons;
  persons = linkFamily(persons);
  assert.equal(persons[1].spouse_name, 'Ramesh Y.'); // said out loud wins
  assert.equal(linkFamily([{ id: 'p1', name: 'A', relation: 'son' }])[0].father_name, undefined); // no head, no links
});

test('the words behind an answer must be in what was heard, whole words in order', () => {
  const heard = '[enumerator] आपकी उम्र? [family 2: Manoj] मैं जगदीश प्रसाद, घर का मुखिया, 68 साल का हूँ। 10वीं पास।';
  assert.ok(quoteFound('68 साल का हूँ', heard));
  assert.ok(quoteFound('घर का मुखिया ... 10वीं पास', heard)); // two pieces from different places
  assert.ok(quoteFound('आपकी उम्र? मैं जगदीश प्रसाद', heard)); // a question and its answer, across the voice label
  assert.ok(quoteFound('GHAR KA MUKHIYA.', 'main ghar ka mukhiya hoon')); // capitals and punctuation do not matter
  assert.ok(!quoteFound('70 साल का हूँ', heard)); // not what was said
  assert.ok(!quoteFound('8 साल का हूँ', heard)); // part of a word is not the word
  assert.ok(!quoteFound('', heard) && !quoteFound('...', heard)); // no words at all
});

test('an answer keeps the family\'s words for it, under the person it landed on', () => {
  const { quotes } = applyUpdates([], [{ id: null, name: 'Ramesh', age: '52', quotes: { name: 'मैं रमेश', age: '52 साल' } }]);
  assert.deepEqual(quotes, { p1: { name: 'मैं रमेश', age: '52 साल' } });
});

test('an approval lasts until that member\'s answers or red marks change', () => {
  const before = [{ id: 'p1', name: 'Ramesh', age: '52', approved: true }, { id: 'p2', name: 'Sunita', approved: true }];
  const { persons } = applyUpdates(before, [{ id: 'p1', age: '54' }]);
  const after = keepApprovals(before, persons);
  assert.equal(after[0].approved, undefined); // his age changed
  assert.equal(after[1].approved, true); // nothing about her changed
  const doubted = keepApprovals(before, applyUpdates(before, [{ id: 'p2', name: 'Sunita', unsure: ['name'] }]).persons);
  assert.equal(doubted[1].approved, undefined); // the same answer, now in doubt
});

test('the spreadsheet says whether the family agreed to the recording and who is approved', () => {
  const lines = toCsv([{ house: '1', building: '', block: '', status: 'pending', consent: { given: true, at: '2026-12-11T05:00:00.000Z' }, persons: [{ name: 'Ramesh', approved: true }, { name: 'Sunita' }] }]).split('\r\n');
  assert.ok(lines[0].endsWith('"Agreed to recording","Approved","To check"'));
  assert.ok(lines[1].endsWith('"yes, 2026-12-11T05:00:00.000Z","yes",""'));
  assert.ok(lines[2].endsWith('"yes, 2026-12-11T05:00:00.000Z","no",""'));
});
