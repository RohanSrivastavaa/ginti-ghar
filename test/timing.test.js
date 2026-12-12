import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, STAND_INS, appReds, audioFactors, charSeconds, entryCounts, entrySeconds, formAnswers, gintiCounts, gintiSeconds, screensOf, sizeGroup, summarize, typedCounts, typedSeconds, typicalLengths, visitSeconds, wordsSaid } from '../lab/timing.js';

// Round figures, so every sum below can be checked by hand: a tap is 1 second, a moment to
// think 2 seconds, and 12 words a minute is 1 second a character.
const EASY = { typingWpm: 12, tap: 1, mental: 2, speechWpm: 150, overlap: 0, reask: true, heard: 'script' };

// Made-up members of a made-up household.
const member = (name, answers) => ({ name, answers: Object.entries({ name, ...answers }).map(([field, value]) => ({ field, value, unclear: false })) });
const asha = member('Asha Verma', { sex: 'female', age: '34', marital_status: 'currently married', work_status: 'non-worker', religion: 'Hindu' });
const chintu = member('Chintu', { sex: 'male', age: '5', relation: 'son' });

test('a typical answer is the median length of that answer across the answer keys', () => {
  const typical = typicalLengths([[asha], [member('Gopal Das', { religion: 'Sikh' }), member('Meena', { religion: 'Christian' })]]);
  assert.equal(typical.get('name'), 9); // 'Gopal Das', 'Asha Verma', 'Meena': 9, 10 and 5 letters
  assert.equal(typical.get('religion'), 5); // 'Hindu', 'Sikh', 'Christian': 5, 4 and 9 letters
});

test('the full form asks a married woman every question schema.js asks of her, beyond what her script gives', () => {
  const fields = formAnswers(asha, new Map()).map((a) => a.field);
  for (const field of ['nationality', 'aadhaar', 'voter_id', 'driving_licence', 'spouse_name', 'age_at_marriage', 'children_born', 'children_surviving', 'children_last_year', 'non_work_activity', 'seeking_work']) assert.ok(fields.includes(field), field);
  // Not a worker, has not moved, and no schooling said: no questions about work, moving or education level.
  for (const field of ['occupation', 'work_travel', 'migration_reason', 'education_level', 'dob', 'education_stream']) assert.ok(!fields.includes(field), field);
  assert.equal(fields.length, 35);
});

test('a child under seven is not asked about reading and writing, a voter ID or a driving licence', () => {
  const fields = formAnswers(chintu, new Map()).map((a) => a.field);
  for (const field of ['literate', 'digital_literate', 'voter_id', 'driving_licence', 'spouse_name']) assert.ok(!fields.includes(field), field);
  assert.ok(fields.includes('attending'));
});

test('an answer the script gives is typed as said, and one it does not give at its stand-in or its typical length', () => {
  const typical = new Map([['caste', 6], ['mobile', 10]]);
  const chars = Object.fromEntries(formAnswers(asha, typical).map((a) => [a.field, a.chars]));
  assert.equal(chars.name, 'Asha Verma'.length);
  assert.equal(chars.religion, 'Hindu'.length);
  assert.equal(chars.nationality, STAND_INS.nationality.length);
  assert.equal(chars.mobile, 'none'.length); // the stand-in comes before the typical length
  assert.equal(chars.caste, 6);
  assert.equal(chars.father_name, 0); // no stand-in and no typical length
});

test('the said form keeps only the answers the script gives', () => {
  assert.deepEqual(formAnswers(chintu, new Map(), 'said').map((a) => a.field), ['name', 'sex', 'age', 'relation']);
});

test('an answer with two or three options is one tap, one with more is a list, and the rest are typed', () => {
  const counts = entryCounts([
    { field: 'name', chars: 10 },
    { field: 'occupation', chars: 6 },
    { field: 'sex', chars: 6 },
    { field: 'literate', chars: 3 },
    { field: 'marital_status', chars: 17 },
    { field: 'work_travel_mode', chars: 3 },
  ]);
  assert.deepEqual(counts, { fields: 6, texts: 2, chars: 16, taps: 2, lists: 2 });
});

test('each section of a member\'s form that has a question is one screen', () => {
  assert.equal(screensOf([{ field: 'name' }, { field: 'age' }, { field: 'literate' }, { field: 'mobile' }, { field: 'aadhaar' }]), 3);
});

test('a household\'s typed counts add up its members\' forms', () => {
  const one = typedCounts([asha], new Map());
  const two = typedCounts([chintu], new Map());
  const both = typedCounts([asha, chintu], new Map());
  assert.equal(both.members, 2);
  for (const part of ['screens', 'fields', 'texts', 'chars', 'taps', 'lists']) assert.equal(both[part], one[part] + two[part], part);
});

test('typing a form takes a tap and a thought per member and answer, a tap per screen, and the time of each character', () => {
  assert.equal(charSeconds(SETTINGS.central), 60 / (36.2 * 5));
  const counts = { members: 1, screens: 2, fields: 3, texts: 1, chars: 5, taps: 1, lists: 1 };
  // member 3, screens 2, answers 3 × 3, a save tap 1, characters 5, a tap on an option 1, a look and a tap on a list 3
  assert.equal(typedSeconds(counts, EASY), 3 + 2 + 9 + 1 + 5 + 1 + 3);
  assert.equal(entrySeconds({ fields: 1, texts: 1, chars: 4, taps: 0, lists: 0 }, EASY), 3 + 1 + 4);
});

test('red answers, answers left to type, people added and people missed are counted from a score file', () => {
  const rows = [
    { member: 'Asha Verma', field: 'name', want: 'Asha Verma', outcome: 'right green', personFound: true },
    { member: 'Asha Verma', field: 'age', want: '34', outcome: 'right red', personFound: true },
    { member: 'Asha Verma', field: 'religion', want: 'Hindu', outcome: 'wrong red', personFound: true },
    { member: 'Asha Verma', field: 'caste', want: null, outcome: 'extra red' },
    { member: 'Asha Verma', field: 'occupation', want: null, outcome: 'extra green' },
    { member: 'Asha Verma', field: 'sex', want: 'female', outcome: 'empty', personFound: true },
    { member: 'Asha Verma', field: 'mother_tongue', want: 'Hindi', outcome: 'wrong green', personFound: true },
    { member: 'Chintu', field: 'name', want: 'Chintu', outcome: 'empty', personFound: false },
    { member: 'Chintu', field: 'age', want: '5', outcome: 'empty', personFound: false },
    { member: null, field: 'person', want: null, got: 'Pinky', outcome: 'extra person' },
  ];
  assert.deepEqual(gintiCounts(rows), {
    red: 3,
    toType: { fields: 4, texts: 3, chars: 'Hindu'.length + 'Chintu'.length + '5'.length, taps: 1, lists: 0 },
    extraPersons: 1,
    missedMembers: 1,
    missedChars: 'Chintu'.length,
  });
});

test('app reds include family links, consistency clashes, and wrong-length numbers on matched members only', () => {
  const sheet = {
    persons: [
      { id: 'p1', name: 'Asha Verma', relation: 'head', sex: 'female', age: '34', mobile: '98765', review: ['age'] },
      { id: 'p2', name: 'Chintu', relation: 'son', sex: 'male', age: '28' }, // parentGap clash on age + 2 linked parent reds
      { id: 'p3', name: 'Pinky', relation: 'daughter', age: '2', review: ['age', 'name'] }, // extra person: excluded
    ],
  };
  // Asha: age (review) + mobile (wrong length 5) = 2; Chintu: age (parentGap) + father_name (none) + mother_name (linked Asha Verma) = 2; Pinky excluded.
  assert.equal(appReds(sheet.persons, ['Pinky']), 4);
  const rows = [
    { member: 'Asha Verma', field: 'age', want: '34', outcome: 'right red', personFound: true },
    { member: null, field: 'person', want: null, got: 'Pinky', outcome: 'extra person' },
  ];
  assert.equal(gintiCounts(rows, sheet).red, 4);
});

test('Ginti\'s own work is approvals, checking and typing stretched to the form, extra people removed, and missed members typed in the talk box', () => {
  const t = { members: 2, screens: 3 };
  const g = { red: 1, toType: { fields: 1, texts: 1, chars: 4, taps: 0, lists: 0 }, extraPersons: 1, missedMembers: 1, missedChars: 6 };
  // approvals 2 × 2 taps + 3 screens × (1 + 2) = 13; a red answer 4; typing one answer 8 and asking it again 5;
  // removing a person 4; adding a missed member via #typeBox (4×1 + 2 + 6 = 12).
  assert.equal(gintiSeconds(t, g, EASY, { scale: 2, askSeconds: 5 }), 13 + 2 * (4 + 8 + 5) + 4 + 12);
  assert.equal(gintiSeconds(t, g, { ...EASY, reask: false }, { scale: 2, askSeconds: 5 }), 13 + 2 * (4 + 8) + 4 + 12);
  assert.equal(gintiSeconds(t, g, EASY, { scale: 2, askSeconds: 5, factors: { red: 2, toType: 1, people: 3 }, redSeconds: 10 }), 13 + 2 * (2 * 10 + 8 + 5) + 3 * (4 + 12));
});

// A made-up household whose form takes 1,000 seconds to type at EASY: 1,000 characters and nothing else.
const home = {
  words: 150,
  saidFields: 10,
  formFields: 20,
  typed: { members: 0, screens: 0, fields: 0, texts: 0, chars: 1000, taps: 0, lists: 0 },
  ginti: { script: { red: 0, toType: { fields: 0, texts: 0, chars: 0, taps: 0, lists: 0 }, extraPersons: 0, missedMembers: 0 }, 'scribe-home': { red: 0, toType: { fields: 0, texts: 0, chars: 0, taps: 0, lists: 0 }, extraPersons: 0, missedMembers: 0 } },
};

test('the conversation is stretched from the script\'s answers to the whole form at the same talk per answer', () => {
  // 150 words at 150 words a minute is 60 seconds for 10 answers, so 120 seconds for 20.
  assert.equal(visitSeconds(home, EASY).talk, 120);
});

test('typing done while the family talks is counted once, and never more of it than the talk lasts', () => {
  assert.equal(visitSeconds(home, { ...EASY, overlap: 0 }).typed, 120 + 1000);
  assert.equal(visitSeconds(home, { ...EASY, overlap: 0.05 }).typed, 120 + 1000 - 50);
  assert.equal(visitSeconds(home, { ...EASY, overlap: 0.5 }).typed, 1000); // 500 would be hidden, but the talk lasts only 120
  assert.equal(visitSeconds(home, EASY).ginti, 120); // nothing to check: only the talk
});

test('unobserved field rate and review time per red answer scale only the Ginti checking and typing work', () => {
  const withReds = {
    ...home,
    ginti: { script: { red: 2, toType: { fields: 0, texts: 0, chars: 0, taps: 0, lists: 0 }, extraPersons: 0, missedMembers: 0, missedChars: 0 } },
  };
  // formFields/saidFields = 20/10 = 2. At unobservedRate 0.5, scale = 1.5; at 10 s/red, check = 1.5 × 2 × 10 = 30 s.
  assert.equal(visitSeconds(withReds, EASY, {}, { unobservedRate: 0.5, redSeconds: 10 }).ginti, 120 + 30);
  assert.equal(visitSeconds(withReds, EASY, {}, { unobservedRate: 2, redSeconds: 10 }).ginti, 120 + 3 * 20);
});

test('the audio factor is the checking audio left over the checking the script left, on households scored both ways', () => {
  const g = (red, fields, extraPersons) => ({ red, toType: { fields }, extraPersons, missedMembers: 0 });
  const homes = [
    { ginti: { script: g(2, 4, 1), 'scribe-home': g(3, 6, 2) } },
    { ginti: { script: g(2, 2, 0), 'scribe-home': g(5, 3, 0) } },
    { ginti: { script: g(10, 10, 10) } }, // not heard as audio, so left out
  ];
  assert.deepEqual(audioFactors(homes, 'scribe-home'), { red: 8 / 4, toType: 9 / 6, people: 2 / 1 });
});

test('households are grouped by size with five or more together, and the share saved is over all the typing in a group', () => {
  assert.deepEqual([1, 2, 4, 5, 7].map(sizeGroup), ['1', '2', '4', '5+', '5+']);
  const sized = (members, chars) => ({ ...home, typed: { ...home.typed, members, chars } });
  const groups = summarize([sized(5, 1000), sized(6, 2000), sized(2, 1000)], EASY);
  assert.equal(groups.get('1').households, 0);
  assert.equal(groups.get('1').saved, null);
  const big = groups.get('5+');
  assert.equal(big.households, 2);
  // Typing: 5 + 1,000 + 6 + 2,000 seconds of adding members and characters, plus 120 seconds of talk each.
  // Ginti: the talk, and two taps to open and approve each member.
  const typed = (120 + 5 * 3 + 1000) + (120 + 6 * 3 + 2000);
  const ginti = (120 + 5 * 2) + (120 + 6 * 2);
  assert.ok(Math.abs(big.typed - typed / 2 / 60) < 1e-9);
  assert.ok(Math.abs(big.ginti - ginti / 2 / 60) < 1e-9);
  assert.ok(Math.abs(big.share - (1 - ginti / typed)) < 1e-12);
  assert.equal(groups.get('all').households, 3);
});

test('a TV talking in the room is not counted as words said', () => {
  assert.equal(wordsSaid([{ speaker: 'enumerator', text: 'घर में  कितने लोग?' }, { speaker: 'TV', text: 'ब्रेकिंग न्यूज़' }, { speaker: 'Asha', text: 'चार' }]), 5);
});

test('every setting gives every figure, and each end takes it the way that favours its side', () => {
  const { forTyping, central, forGinti } = SETTINGS;
  for (const s of [forTyping, forGinti]) assert.deepEqual(Object.keys(s), Object.keys(central));
  // Faster typing, quicker taps and thoughts, more typing hidden under the talk and slower talk all favour typing.
  for (const [figure, typingWins] of [['typingWpm', 1], ['tap', -1], ['mental', -1], ['overlap', 1], ['speechWpm', -1]]) {
    assert.ok(typingWins * (forTyping[figure] - central[figure]) >= 0, figure);
    assert.ok(typingWins * (central[figure] - forGinti[figure]) >= 0, figure);
  }
});
