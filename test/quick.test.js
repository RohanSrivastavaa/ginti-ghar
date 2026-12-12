import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ENUMS, needsReview, quoteFound } from '../public/schema.js';
import { splitText } from '../public/voiceprints.js';
import { quickAnswers, roman, addQuickPreview, streamPreview, settlePreview, rollbackHeld, applyPreview } from '../public/quick.js';
import { scoreVisit } from '../lab/quickscore.js';

function ask(line, before = [], persons = []) {
  const result = quickAnswers({ line, before, persons });
  for (const u of result.updates) {
    assert.deepEqual(u.unsure, []);
    for (const [field, quote] of Object.entries(u.quotes)) {
      assert.ok(quoteFound(quote, line.text), `quote "${quote}" must be found in "${line.text}"`);
      if (ENUMS[field]) assert.ok(ENUMS[field].includes(u[field]), `${field}="${u[field]}" must be a valid option`);
    }
  }
  return result;
}

test('roman writes Devanagari and Kannada names in plain Roman letters', () => {
  assert.equal(roman('रमेश कुमार'), 'Ramesh Kumar');
  assert.equal(roman('कमला देवी'), 'Kamla Devi');
  assert.equal(roman('हरप्रीत'), 'Harprit');
  assert.equal(roman('ಶಿವಕುಮಾರ್'), 'Shivakumar');
  assert.equal(roman('ಪ್ರಶಾಂತ್'), 'Prashanth');
  assert.equal(roman('ಲಕ್ಷ್ಮಮ್ಮ'), 'Lakshmamma');
});

test('a person introducing themselves fills their name across Hindi, English and Kannada', () => {
  const cases = [
    [{ voice: 'family', text: 'मैं जगदीश प्रसाद, 68 साल का हूँ।' }, 'Jagdish Prasad', []],
    [{ voice: 'family 2', text: 'मेरा नाम सुनीता देवी है।' }, 'Sunita Devi', []],
    [{ voice: 'family', text: 'हम ही हैं, रमेश प्रसाद।' }, 'Ramesh Prasad', []],
    [{ voice: 'family', text: 'main Ramesh, 30 saal' }, 'Ramesh', []],
    [{ voice: 'family', text: 'main Ramesh hoon' }, 'Ramesh', [{ voice: 'enumerator', text: 'aapka naam kya hai?' }]],
    [{ voice: 'family 2', text: 'mera naam Asha hai' }, 'Asha', []],
    [{ voice: 'family', text: 'My name is Rohan Mehta.' }, 'Rohan Mehta', []],
    [{ voice: 'family 2', text: "I'm Kavita, 29 years old." }, 'Kavita', []],
    [{ voice: 'family', text: 'ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ.' }, 'Shivakumar', []],
    [{ voice: 'family 2', text: 'ನನ್ನ ಹೆಸರು ದೀಪಾ ಶೆಟ್ಟಿ.' }, 'Dipa Shetti', []],
  ];
  for (const [line, want, before] of cases) {
    const { updates } = ask(line, before);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].name, want);
  }
});

test('capitalised English adjectives and single-word non-introductions are not read as names', () => {
  assert.deepEqual(ask({ voice: 'family', text: 'I am Fine.' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: "I'm Retired, thank you." }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'I am Married.' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'I am Happy, sir.' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'I am Currently working.' }).updates, []);
});

test('ambiguous first names and third-person pronouns never write to the wrong person', () => {
  const sheet = [
    { id: 'p1', name: 'Ramesh Kumar', relation: 'head', sex: 'male' },
    { id: 'p2', name: 'Ramesh Singh', relation: 'brother', sex: 'male' },
  ];
  // First-name-only mention abstains when full names exist on the sheet.
  assert.deepEqual(ask({ voice: 'family 2', text: 'मेरा नाम रमेश है।' }, [], sheet).updates, []);
  // Different full name creates a new person rather than merging by first name.
  const third = ask({ voice: 'family 3', text: 'मेरा नाम रमेश यादव है।' }, [], sheet);
  assert.equal(third.updates[0].id, null);
  assert.equal(third.updates[0].name, 'Ramesh Yadav');

  // Voice label belonging to one person does not absorb a different person opening with their own name.
  const sw = ask(
    { voice: 'family 2: Ramesh Kumar', text: 'सीता। मैं 25 साल की हूँ।' },
    [],
    [{ id: 'p1', name: 'Ramesh Kumar', relation: 'head' }],
  );
  assert.deepEqual(sw.updates, []);

  // Third-person pronominal age ("इसकी उम्र 14 है") abstains rather than guessing the person.
  const pron = ask({ voice: 'family', text: 'मेरी बेटी पूजा है। इसकी उम्र 14 है।' });
  assert.equal(pron.updates[0].age, undefined);
});

test('the head is marked only when the speaker states it or answers who the head is', () => {
  const saysSo = ask({ voice: 'family', text: 'ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ.' });
  assert.equal(saysSo.updates[0].relation, 'head');
  assert.equal(saysSo.updates[0].name, 'Shivakumar');

  const asked = [{ voice: 'enumerator', text: 'घर के मुखिया कौन हैं?' }];
  const answers = ask({ voice: 'family', text: 'मैं राजेश वर्मा, पैंतालीस साल।' }, asked);
  assert.equal(answers.updates[0].relation, 'head');

  // A second speaker after the head is already known is never marked as head.
  const second = ask(
    { voice: 'family 2', text: 'मैं सुनीता, इनकी पत्नी, 41 की हूँ।' },
    [...asked, { voice: 'family', text: 'मैं राजेश वर्मा।' }],
    [{ id: 'p1', name: 'Rajesh Verma', relation: 'head' }],
  );
  assert.equal(second.updates[0].relation, undefined);
  assert.equal(second.updates[0].sex, 'female');
  assert.equal(second.updates[0].marital_status, 'currently married');

  // Calling out a child's name when asked who the head is does not make the child head.
  const shout = ask({ voice: 'family', text: 'पिंकी, TV धीमा कर ज़रा।' }, asked);
  assert.deepEqual(shout.updates, []);
});

test('relation words fill sex, marital status and relation, abstaining on separation or correction', () => {
  const sheet = [{ id: 'p1', name: 'Jagdish Prasad', relation: 'head', sex: 'male' }];

  const wife = ask({ voice: 'family', person: 'p1', text: 'यह मेरी पत्नी है, कमला देवी, 63 की।' }, [], sheet);
  assert.equal(wife.updates[0].name, 'Kamla Devi');
  assert.equal(wife.updates[0].sex, 'female');
  assert.equal(wife.updates[0].relation, 'wife');
  assert.equal(wife.updates[0].marital_status, 'currently married');
  assert.equal(wife.updates[0].age, '63');
  assert.equal(wife.updates.find((u) => u.id === 'p1').marital_status, 'currently married');

  // Separation/divorce or correction words abstain on marital_status.
  const divorced = ask({ voice: 'family', person: 'p1', text: 'मेरी पत्नी राधा, अब तलाक हो गया।' }, [], sheet);
  assert.equal(divorced.updates[0]?.marital_status, undefined);
  assert.equal(divorced.updates.find((u) => u.id === 'p1')?.marital_status, undefined);

  const correctedRel = ask({ voice: 'family', person: 'p1', text: 'Sorry, मेरी पत्नी नहीं, मेरी बहन सीमा है।' }, [], sheet);
  assert.deepEqual(correctedRel.updates, []);

  // When the wife says "my daughter", the relation to the head is still daughter.
  const sheetWithWife = [...sheet, { id: 'p2', name: 'Lakshmamma', relation: 'wife', sex: 'female' }];
  const daughter = ask({ voice: 'family 2', person: 'p2', text: 'ನಮ್ಮ ಮಗಳು ಕಾವ್ಯ, 20 ವರ್ಷ.' }, [], sheetWithWife);
  assert.equal(daughter.updates[0].name, 'Kavya');
  assert.equal(daughter.updates[0].sex, 'female');
  assert.equal(daughter.updates[0].relation, 'daughter');
  assert.equal(daughter.updates[0].age, '20');

  // "<Name>, <owner> <relation>, <age>" fills the spouse without breaking the speaker's own age.
  const pair = ask({ voice: 'family', text: 'मैं राजेश पटेल, 45 साल, ये मीना, मेरी wife, 41 की।' });
  assert.equal(pair.updates.find((u) => u.name === 'Rajesh Patel').age, '45');
  const mina = pair.updates.find((u) => u.name === 'Mina');
  assert.equal(mina.sex, 'female');
  assert.equal(mina.marital_status, 'currently married');
  assert.equal(mina.age, '41');
});

test('ages require an age word or case and abstain on corrections, approximate or digit runs', () => {
  const sheet = [{ id: 'p1', name: 'Rakesh', relation: 'son' }];

  const self = ask({ voice: 'family 2', person: 'p1', text: 'I am 26 years old.' }, [], sheet);
  assert.equal(self.updates[0].age, '26');

  const saal = ask({ voice: 'family 2', person: 'p1', text: 'मैं 30 saal का हूँ।' }, [], sheet);
  assert.equal(saal.updates[0].age, '30');

  // Bare numbers without an age word/case, approximate ages, family counts, and corrections abstain.
  assert.deepEqual(ask({ voice: 'family', text: 'मेरी बेटी पूजा, 23।' }).updates.filter((u) => u.age), []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'मेरी उम्र लगभग पचास होगी।' }, [], sheet).updates, []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'हम चार हैं।' }, [], sheet).updates, []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'Sorry, I mean 28 years old.' }, [], sheet).updates, []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: '61 ಅಲ್ಲ, 62 ವರ್ಷ.' }, [], sheet).updates, []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'मैं बता दूँ, नौ, आठ, सात, शून्य, शून्य।' }, [], sheet).updates, []);
});

test('how a Hindi speaker refers to themselves with main gives their sex', () => {
  const sheet = [{ id: 'p1', name: 'Sunita' }, { id: 'p2', name: 'Ramesh' }];
  const female = ask({ voice: 'family', person: 'p1', text: 'मैं घर संभालती हूँ।' }, [], sheet);
  assert.equal(female.updates[0].sex, 'female');

  const male = ask({ voice: 'family 2', person: 'p2', text: 'मैं सैंतालीस का हूँ।' }, [], sheet);
  assert.equal(male.updates[0].sex, 'male');
  assert.equal(male.updates[0].age, '47');

  // "hum" can be plural or gender-neutral in dialects, so it does not guess sex.
  const hum = ask({ voice: 'family', person: 'p1', text: 'हम घर संभालती हैं।' }, [], sheet);
  assert.deepEqual(hum.updates, []);
});

test('bare yes and no answers in the next turn fill one clearly named field', () => {
  const sheet = [
    { id: 'p1', name: 'Shivakumar', relation: 'head' },
    { id: 'p2', name: 'Kavya Sharma', relation: 'daughter' },
  ];

  const litYes = ask(
    { voice: 'family 2', person: 'p2', text: 'हाँ जी।' },
    [{ voice: 'enumerator', text: 'Kavya Sharma, क्या आप पढ़ी-लिखी हैं?' }],
    sheet,
  );
  assert.equal(litYes.updates[0].id, 'p2');
  assert.equal(litYes.updates[0].literate, 'yes');

  const digNo = ask(
    { voice: 'family', person: 'p1', text: 'ಇಲ್ಲ ಮೇಡಂ.' },
    [{ voice: 'enumerator', text: 'ಶಿವಕುಮಾರ್, ನೀವು ಮೊಬೈಲ್ ಫೋನ್ ಅಥವಾ ಇಂಟರ್ನೆಟ್ ಬಳಸಲು ಸಾಧ್ಯವೇ?' }],
    sheet,
  );
  assert.equal(digNo.updates[0].id, 'p1');
  assert.equal(digNo.updates[0].digital_literate, 'no');

  const dlYes = ask(
    { voice: 'family', person: 'p1', text: 'Yes.' },
    [{ voice: 'enumerator', text: 'Do you have a driving licence?' }],
    sheet,
  );
  assert.equal(dlYes.updates[0].id, 'p1');
  assert.equal(dlYes.updates[0].driving_licence, 'yes');

  // Business licence, non-bare replies, mislabelled questions, and non-adjacent turns abstain.
  assert.deepEqual(ask(
    { voice: 'family', person: 'p1', text: 'Yes.' },
    [{ voice: 'enumerator', text: 'Do you have a business licence?' }],
    sheet,
  ).updates, []);

  assert.deepEqual(ask(
    { voice: 'family', person: 'p1', text: 'Yes, I have one.' },
    [{ voice: 'enumerator', text: 'Do you have a driving licence?' }],
    sheet,
  ).updates, []);

  assert.deepEqual(ask(
    { voice: 'family', person: 'p1', text: 'Yes.' },
    [{ voice: 'family 2', text: 'Do you have a driving licence?' }],
    sheet,
  ).updates, []);

  assert.deepEqual(ask(
    { voice: 'family', person: 'p1', text: 'हाँ।' },
    [{ voice: 'enumerator', text: 'आप पढ़ी-लिखी हैं?' }, { voice: 'family 2', text: 'कहिए?' }],
    sheet,
  ).updates, []);
});

test('enumerator speech, mislabelled questions, visitors, deceased members, verbs and places are ignored', () => {
  assert.deepEqual(ask({ voice: 'enumerator', text: 'मेरा नाम पूजा शर्मा है।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'आपका पूरा नाम क्या है?' }).updates, []);
  assert.deepEqual(ask({ voice: '', text: 'क्या आपका नाम रमेश है?' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हम बक्सर, बिहार से।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हम गाजीपुर से।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'मेरी बेटी पढ़ती है।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'मैं पाणी लाऊँ।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हमारा भाई है, मंगल। परसों चला जाएगा।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हमार बेटा रहे, रामजी। बीमारी में चल गए।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'बड़ा बेटा है, राहुल। वो सूरत में है, काम करता है।' }).updates, []);
});

test('identity-aware scoring counts a value written to the wrong person as wrong', () => {
  const key = [
    { name: 'Ramesh Kumar', answers: [{ field: 'name', value: 'Ramesh Kumar' }, { field: 'relation', value: 'head' }, { field: 'sex', value: 'male' }, { field: 'age', value: '54' }] },
    { name: 'Rakesh Kumar', answers: [{ field: 'name', value: 'Rakesh Kumar' }, { field: 'relation', value: 'son' }, { field: 'sex', value: 'male' }, { field: 'age', value: '24' }] },
  ];
  // Rakesh's age (24) written onto Ramesh Kumar is scored wrong, and Rakesh is not confused with Ramesh.
  const scored = scoreVisit(key, {
    persons: [{ id: 'p1', name: 'Ramesh Kumar', relation: 'head', sex: 'male', age: '24' }],
    given: [{ id: 'p1', field: 'age', value: '24', rule: 'age: after name', quote: '24', turn: 0, text: '' }],
  });
  assert.equal(scored.answers[0].outcome, 'wrong');

  const unconfused = scoreVisit(key, {
    persons: [{ id: 'p1', name: 'Rakesh', relation: 'son', sex: 'male' }],
    given: [{ id: 'p1', field: 'name', value: 'Rakesh', rule: 'own name', quote: 'Rakesh', turn: 0, text: '' }],
  });
  // Rakesh (son) is paired to Rakesh Kumar, never to Ramesh Kumar.
  assert.equal(unconfused.answers[0].member, 'Rakesh Kumar');
});

test('existing answers on the sheet are never overwritten', () => {
  const sheet = [{ id: 'p1', name: 'Ramesh Prasad', age: '54', sex: 'male' }];
  const res = ask({ voice: 'family', person: 'p1', text: 'मैं रमेश प्रसाद, 45 साल का हूँ।' }, [], sheet);
  assert.deepEqual(res.updates, []);
});

test('provisional quick preview respects clears and hand edits, keeps faint unsure, and yields to Claude', () => {
  const persons = [{ id: 'p1', name: 'Ramesh Sharma', cleared: ['age'] }];
  const sources = { p1: { sex: { byHand: true } } };
  const l1 = { voice: 'family 2', visit: true, text: 'Mera naam Sunita Sharma hai.' };
  const l2 = { voice: 'family 2', visit: true, text: 'Main 28 saal ki hoon.' };
  const l3 = { voice: 'family', text: 'Ramesh Sharma 35 saal ke hain.' };

  let preview = addQuickPreview({ preview: null, line: l1, before: [], persons, sources });
  preview = addQuickPreview({ preview, line: l2, before: [l1], persons, sources });
  // Cleared age on Ramesh Sharma is ignored even if quick answers try to fill it.
  preview = addQuickPreview({ preview, line: l3, before: [l1, l2], persons, sources });

  // Partial Claude stream replaces Sunita's name first while quick's age (28) remains provisionally.
  const partial = streamPreview(preview, [{ id: 'p2', name: 'Sunita Sharma', quotes: {} }]);
  const half = applyPreview(persons, partial, sources);
  const sunitaHalf = half.persons.find((p) => p.id === 'p2');
  assert.equal(sunitaHalf.name, 'Sunita Sharma');
  assert.equal(sunitaHalf.age, '28');
  assert.deepEqual(half.quickChanged.p2, ['age']);
  assert.deepEqual(half.changed.p2, ['name', 'age']);

  // Once Claude streams Sunita's age (29), it replaces quick's age (28) too.
  preview = streamPreview(preview, [{ id: 'p2', name: 'Sunita Sharma', age: '29', quotes: {} }]);
  const during = applyPreview(persons, preview, sources);
  const sunita = during.persons.find((p) => p.id === 'p2');
  assert.equal(sunita.age, '29');
  assert.equal(during.quickChanged.p2, undefined);
  assert.deepEqual(during.changed.p2, ['name', 'age']);
  // Ramesh Sharma still has age cleared and is not touched by quick updates.
  const ramesh = during.persons.find((p) => p.id === 'p1');
  assert.equal(ramesh.age, undefined);

  // Also if an enumerator edits or clears a field after the quick answer arrived, applyPreview skips it.
  preview = addQuickPreview({ preview: null, line: l1, before: [], persons: [], sources: {} });
  const afterClear = applyPreview([{ id: 'p1', name: 'Sunita Sharma', cleared: ['name'] }], preview, { p1: { name: { byHand: true } } });
  assert.equal(afterClear.persons[0].name, 'Sunita Sharma');
  assert.equal(afterClear.quickChanged.p1, undefined);

  // Faint lines mark quick provisional answers unsure to check.
  const faintLine = { voice: 'family', text: 'Mera naam Kavya Verma hai.', faint: true };
  const faintPreview = addQuickPreview({ preview: null, line: faintLine, before: [], persons: [], sources: {} });
  const faintApplied = applyPreview([], faintPreview, {});
  assert.ok(needsReview(faintApplied.persons[0], 'name'));

  // Settling after l1 lands keeps only still-waiting l2 (or keeps all when Claude is off).
  const full = addQuickPreview({ preview: addQuickPreview({ preview: null, line: l1, before: [] }), line: l2, before: [l1] });
  const streamed = streamPreview(full, [{ id: 'p1', name: 'Sunita Sharma' }]);
  const queued = settlePreview(streamed, { waiting: [l2], llm: true });
  assert.equal(queued.length, 1);
  assert.equal(queued[0].age, '28');
  assert.equal(settlePreview(streamed, { waiting: [], llm: true }), null);
  assert.equal(settlePreview(full, { waiting: [], llm: false }).length, 2);
});

test('fillHeld rollback drops only the failed clip lines and rebuilds preview so retries take revised values', () => {
  const c1 = { id: 1, voice: 'family 2', visit: true, text: 'Mera naam Kavya Verma hai.' };
  const c2 = { id: 2, voice: 'family 2', visit: true, text: 'Main 35 saal ki hoon.' };
  const typed = { id: 3, voice: 'family', visit: false, text: 'Mera naam Mohan Lal hai.' };

  let preview = addQuickPreview({ preview: null, line: c1, before: [] });
  preview = addQuickPreview({ preview, line: c2, before: [c1] });
  preview = addQuickPreview({ preview, line: typed, before: [c1, c2] });

  const rolled = rollbackHeld({
    lines: [c1, c2, typed],
    waiting: [c1, c2, typed],
    preview,
    replayed: [c1, c2],
    persons: [],
    sources: {},
    llm: true,
  });

  // Unrelated typed line and its quick card survive; replayed clip lines and stale 35 age are gone.
  assert.deepEqual(rolled.lines, [typed]);
  assert.deepEqual(rolled.waiting, [typed]);
  const keptSheet = applyPreview([], rolled.preview, {});
  assert.equal(keptSheet.persons.length, 1);
  assert.equal(keptSheet.persons[0].name, 'Mohan Lal');

  // Retrying the clip with a revised transcription (36 instead of 35) is not blocked by stale state.
  const retry1 = { id: 4, voice: 'family 2', visit: true, text: 'Mera naam Kavya Verma hai.' };
  const retry2 = { id: 5, voice: 'family 2', visit: true, text: 'Main 36 saal ki hoon.' };
  let retried = addQuickPreview({ preview: rolled.preview, line: retry1, before: [typed] });
  retried = addQuickPreview({ preview: retried, line: retry2, before: [typed, retry1] });
  const retriedSheet = applyPreview([], retried, {});
  const kavya = retriedSheet.persons.find((p) => p.name === 'Kavya Verma');
  assert.equal(kavya.age, '36');
});

test('generic and clip-local family labels do not write ages onto the previous speaker', () => {
  const generic1 = { voice: 'family', visit: false, text: 'Mera naam Sunita Devi hai.' };
  const generic2 = { voice: 'family', visit: false, text: 'Main 40 saal ka hoon.' };
  let preview = addQuickPreview({ preview: null, line: generic1, before: [] });
  preview = addQuickPreview({ preview, line: generic2, before: [generic1] });
  const genericSheet = applyPreview([], preview, {});
  assert.equal(genericSheet.persons.find((p) => p.name === 'Sunita Devi')?.age, undefined);

  // Even a numbered label from a single clip (visit: false) stays local and does not link across turns.
  const clipLocal1 = { voice: 'family 2', visit: false, text: 'Mera naam Sunita Devi hai.' };
  const clipLocal2 = { voice: 'family 2', visit: false, text: 'Main 40 saal ka hoon.' };
  let clipPreview = addQuickPreview({ preview: null, line: clipLocal1, before: [] });
  clipPreview = addQuickPreview({ preview: clipPreview, line: clipLocal2, before: [clipLocal1] });
  const clipSheet = applyPreview([], clipPreview, {});
  assert.equal(clipSheet.persons.find((p) => p.name === 'Sunita Devi')?.age, undefined);
});

test('applyPreview holds ambiguous or incoming streamed cards and never revives a superseded quick name', () => {
  const persons = [{ id: 'p1', name: 'Ramesh Sharma' }];
  const s1 = { voice: 'family 2', visit: true, text: 'Mera naam Sunita Sharma hai.' };
  const s2 = { voice: 'family 2', visit: true, text: 'Main 28 saal ki hoon.' };
  let preview = addQuickPreview({ preview: null, line: s1, before: [], persons });
  preview = addQuickPreview({ preview, line: s2, before: [s1], persons });

  // Streamed member without a name yet holds unattached quick card so p2 is not duplicated.
  const unnamedStream = streamPreview(preview, [{ id: 'p2', age: '29' }]);
  const duringUnnamed = applyPreview(persons, unnamedStream, {});
  assert.equal(duringUnnamed.persons.length, 2);
  assert.equal(duringUnnamed.persons.some((p) => p.name === 'Sunita Sharma'), false);

  // Partial/overlapping streamed name holds unattached quick card instead of creating a second card.
  const overlappingStream = streamPreview(preview, [{ id: 'p2', name: 'Sunita', age: '29' }]);
  const duringOverlap = applyPreview(persons, overlappingStream, {});
  assert.equal(duringOverlap.persons.length, 2);
  assert.equal(duringOverlap.persons.some((p) => p.name === 'Sunita Sharma'), false);

  // Once resolved with an exact unique name, the queued quick age applies to p2.
  const resolvedStream = streamPreview(preview, [{ id: 'p2', name: 'Sunita Sharma' }]);
  const duringResolved = applyPreview(persons, resolvedStream, {});
  assert.equal(duringResolved.persons.length, 2);
  assert.equal(duringResolved.persons.find((p) => p.id === 'p2').age, '28');

  // If s1 settles without creating Sunita Sharma (e.g. corrected or visitor), queued s2 (age only) must not revive her.
  const settledOnlyAge = settlePreview(preview, { waiting: [s2], llm: true });
  const afterSettled = applyPreview(persons, settledOnlyAge, {});
  assert.equal(afterSettled.persons.length, 1);
  assert.equal(afterSettled.persons.some((p) => p.name === 'Sunita Sharma'), false);

  // Duplicate names on the sheet are held as ambiguous rather than picked arbitrarily.
  const dupPersons = [{ id: 'p1', name: 'Ramesh Sharma' }, { id: 'p2', name: 'Ramesh Sharma' }];
  const dupLine = { voice: 'family', text: 'Ramesh Sharma 35 saal ke hain.' };
  const dupPreview = addQuickPreview({ preview: null, line: dupLine, before: [], persons: dupPersons });
  const dupApplied = applyPreview(dupPersons, dupPreview, {});
  assert.equal(dupApplied.persons[0].age, undefined);
  assert.equal(dupApplied.persons[1].age, undefined);
});

test('queued or backed-off speech schedules a preview redraw immediately after quick answers are added', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = src.indexOf('let quickLineCount = 0;');
  const end = src.indexOf('// The voices of a clip have arrived.');
  const understandSrc = src.slice(start, end);
  let redraws = 0;
  let fills = 0;
  const sheetEl = { hidden: true };
  const state = {
    household: { showcase: false },
    guide: null,
    lines: [],
    voices: [],
    persons: [],
    sources: {},
    preview: null,
    config: { llm: true },
    waiting: [],
    filling: true,
    backoff: null,
  };
  const ctx = {
    state,
    clipCount: 0,
    splitText,
    heard: (text, who) => { const line = { who, text }; state.lines.push(line); return line; },
    voiceOf: () => undefined,
    confirmVoices: () => {},
    addQuickPreview,
    drawTranscript: () => {},
    render: () => {},
    notice: () => {},
    t: (k) => k,
    $: (id) => (id === 'sheet' ? sheetEl : {}),
    drawPreviewSoon: () => { redraws += 1; },
    fill: () => { fills += 1; },
  };
  vm.runInNewContext(`${understandSrc}\nthis.understand = understand;`, ctx);

  // While a previous Claude call is in flight (state.filling = true), adding a quick row redraws at once.
  ctx.understand([{ text: 'Mera naam Ramesh Sharma hai.', voice: 'family' }]);
  assert.equal(fills, 1);
  assert.equal(redraws, 1);
  assert.equal(sheetEl.hidden, false);

  // While backed off offline (state.backoff.timer armed), adding another quick row redraws at once too.
  state.filling = false;
  state.backoff = { timer: 123 };
  ctx.understand([{ text: 'Main 35 saal ka hoon.', voice: 'family' }]);
  assert.equal(fills, 2);
  assert.equal(redraws, 2);
});
