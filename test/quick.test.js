import test from 'node:test';
import assert from 'node:assert/strict';
import { ENUMS, quoteFound } from '../public/schema.js';
import { quickAnswers, roman } from '../public/quick.js';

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
    [{ voice: 'family', text: 'मैं जगदीश प्रसाद, 68 साल का हूँ।' }, 'Jagdish Prasad'],
    [{ voice: 'family 2', text: 'मेरा नाम सुनीता देवी है।' }, 'Sunita Devi'],
    [{ voice: 'family', text: 'हम ही हैं, रमेश प्रसाद।' }, 'Ramesh Prasad'],
    [{ voice: 'family', text: 'main Ramesh, 30 saal' }, 'Ramesh', []],
    [{ voice: 'family', text: 'main Ramesh hoon' }, 'Ramesh', [{ voice: 'enumerator', text: 'aapka naam kya hai?' }]],
    [{ voice: 'family 2', text: 'mera naam Asha hai' }, 'Asha'],
    [{ voice: 'family', text: 'My name is Rohan Mehta.' }, 'Rohan Mehta'],
    [{ voice: 'family 2', text: "I'm Kavita, 29 years old." }, 'Kavita'],
    [{ voice: 'family', text: 'ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ.' }, 'Shivakumar'],
    [{ voice: 'family 2', text: 'ನನ್ನ ಹೆಸರು ದೀಪಾ ಶೆಟ್ಟಿ.' }, 'Dipa Shetti'],
  ];
  for (const [line, want, before] of cases) {
    const { updates } = ask(line, before);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].name, want);
  }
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

test('relation words fill sex, marital status and relation to the head only when sure', () => {
  const sheet = [{ id: 'p1', name: 'Jagdish Prasad', relation: 'head', sex: 'male' }];

  const wife = ask({ voice: 'family', person: 'p1', text: 'यह मेरी पत्नी है, कमला देवी, 63 की।' }, [], sheet);
  assert.equal(wife.updates[0].name, 'Kamla Devi');
  assert.equal(wife.updates[0].sex, 'female');
  assert.equal(wife.updates[0].relation, 'wife');
  assert.equal(wife.updates[0].marital_status, 'currently married');
  assert.equal(wife.updates[0].age, '63');
  // The head himself is also marked currently married when he names his wife.
  const headUpdate = wife.updates.find((u) => u.id === 'p1');
  assert.equal(headUpdate.marital_status, 'currently married');

  // When the wife says "my daughter", the relation to the head is still daughter.
  const sheetWithWife = [...sheet, { id: 'p2', name: 'Lakshmamma', relation: 'wife', sex: 'female' }];
  const daughter = ask({ voice: 'family 2', person: 'p2', text: 'ನಮ್ಮ ಮಗಳು ಕಾವ್ಯ, 20 ವರ್ಷ.' }, [], sheetWithWife);
  assert.equal(daughter.updates[0].name, 'Kavya');
  assert.equal(daughter.updates[0].sex, 'female');
  assert.equal(daughter.updates[0].relation, 'daughter');
  assert.equal(daughter.updates[0].age, '20');

  // Someone else's wife gives sex and marital status, not relation to the head.
  const hisWife = ask({ voice: 'family', person: 'p1', text: 'छोटा भाई राकेश, उसकी घरवाली सुनीता।' }, [], sheet);
  const rakesh = hisWife.updates.find((u) => u.name === 'Rakesh');
  const sunita = hisWife.updates.find((u) => u.name === 'Sunita');
  assert.equal(rakesh.relation, 'brother');
  assert.equal(rakesh.sex, 'male');
  assert.equal(sunita.sex, 'female');
  assert.equal(sunita.marital_status, 'currently married');
  assert.equal(sunita.relation, undefined);

  // "<Name>, <owner> <relation>, <age>" fills the spouse without breaking the speaker's own age.
  const pair = ask({ voice: 'family', text: 'मैं राजेश पटेल, 45 साल, ये मीना, मेरी wife, 41 की।' });
  const rajesh = pair.updates.find((u) => u.name === 'Rajesh Patel');
  const mina = pair.updates.find((u) => u.name === 'Mina');
  assert.equal(rajesh.age, '45');
  assert.equal(mina.sex, 'female');
  assert.equal(mina.marital_status, 'currently married');
  assert.equal(mina.age, '41');
});

test('ages are read only when plain and exact, and approximate or digit runs are skipped', () => {
  const sheet = [{ id: 'p1', name: 'Rakesh', relation: 'son' }];

  const self = ask({ voice: 'family 2', person: 'p1', text: 'I am 26 years old.' }, [], sheet);
  assert.equal(self.updates[0].age, '26');

  const saal = ask({ voice: 'family 2', person: 'p1', text: 'मैं 30 saal का हूँ।' }, [], sheet);
  assert.equal(saal.updates[0].age, '30');

  const justNamed = ask({ voice: 'family', text: 'मेरी बेटी पूजा है। इसकी उम्र 14 है।' });
  assert.equal(justNamed.updates[0].age, '14');

  // Approximate, negated, family headcounts and spoken phone digits are never read as ages.
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'मेरी उम्र लगभग पचास होगी।' }, [], sheet).updates, []);
  assert.deepEqual(ask({ voice: 'family 2', person: 'p1', text: 'हम चार हैं।' }, [], sheet).updates, []);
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

test('clear yes and no answers fill literacy, digital literacy and driving licence for one person', () => {
  const sheet = [
    { id: 'p1', name: 'Shivakumar', relation: 'head' },
    { id: 'p2', name: 'Kavya', relation: 'daughter' },
  ];

  const litYes = ask(
    { voice: 'family 2', person: 'p2', text: 'हाँ, मैं पढ़-लिख सकती हूँ।' },
    [{ voice: 'enumerator', text: 'काव्या, क्या आप पढ़ी-लिखी हैं?' }],
    sheet,
  );
  assert.equal(litYes.updates[0].id, 'p2');
  assert.equal(litYes.updates[0].literate, 'yes');

  const digNo = ask(
    { voice: 'family', person: 'p1', text: 'ಇಲ್ಲ, ನನಗೆ ಗೊತ್ತಿಲ್ಲ.' },
    [{ voice: 'enumerator', text: 'ಶಿವಕುಮಾರ್, ನೀವು ಮೊಬೈಲ್ ಫೋನ್ ಅಥವಾ ಇಂಟರ್ನೆಟ್ ಬಳಸಲು ಸಾಧ್ಯವೇ?' }],
    sheet,
  );
  assert.equal(digNo.updates[0].id, 'p1');
  assert.equal(digNo.updates[0].digital_literate, 'no');

  const dlYes = ask(
    { voice: 'family', person: 'p1', text: 'Yes, I have one.' },
    [{ voice: 'enumerator', text: 'Do you have a driving licence?' }],
    sheet,
  );
  assert.equal(dlYes.updates[0].id, 'p1');
  assert.equal(dlYes.updates[0].driving_licence, 'yes');

  // Plural questions, negated questions and qualified answers are skipped.
  const plural = ask(
    { voice: 'family', person: 'p1', text: 'हाँ।' },
    [{ voice: 'enumerator', text: 'क्या आप सब लोग पढ़े-लिखे हैं?' }],
    sheet,
  );
  assert.deepEqual(plural.updates, []);

  const qualified = ask(
    { voice: 'family', person: 'p1', text: 'हाँ, बस नाम लिख लेते हैं।' },
    [{ voice: 'enumerator', text: 'आप पढ़ी-लिखी हैं?' }],
    sheet,
  );
  assert.deepEqual(qualified.updates, []);
});

test('enumerator speech, visitors, deceased members, verbs and places are ignored', () => {
  assert.deepEqual(ask({ voice: 'enumerator', text: 'मेरा नाम पूजा शर्मा है।' }).updates, []);
  assert.deepEqual(ask({ voice: '', text: 'क्या आपका नाम रमेश है?' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हम बक्सर, बिहार से।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हम गाजीपुर से।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'मेरी बेटी पढ़ती है।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'मैं पाणी लाऊँ।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हमारा भाई है, मंगल। परसों चला जाएगा।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'हमार बेटा रहे, रामजी। बीमारी में चल गए।' }).updates, []);
  assert.deepEqual(ask({ voice: 'family', text: 'बड़ा बेटा है, राहुल। वो सूरत में है, काम करता है।' }).updates, []);
});

test('existing answers on the sheet are never overwritten', () => {
  const sheet = [{ id: 'p1', name: 'Ramesh Prasad', age: '54', sex: 'male' }];
  const res = ask({ voice: 'family', person: 'p1', text: 'मैं रमेश प्रसाद, 45 साल का हूँ।' }, [], sheet);
  assert.deepEqual(res.updates, []);
});
