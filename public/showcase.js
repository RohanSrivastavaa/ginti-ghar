// A sample household that opens straight onto a filled sheet and shows each of the app's
// checks once, with no keys and no connection, so it can be tapped through anywhere.
// Nothing in it is marked red by hand. The conversation and Claude's replies are written out
// below, every answer given as sure, and the sheet is built from them by the code a live visit
// runs: the server's checks on each reply, then applyUpdates, linkFamily, markClashes and
// keepApprovals, as in fill() in app.js. So each red mark is one our own code put there.
// The family, the enumerator and every number are made up. The Aadhaar number fails its
// check digit, so it cannot be anyone's real one.
import { FIELDS, applyUpdates, linkFamily, markClashes, keepApprovals, numberHider, quoteFound, numberWasHeard, looksWrong, aadhaarLooksWrong } from './schema.js';

export const SHOWCASE_HOUSE = { house: '31', building: '2', block: '5' };
export const SHOWCASE_ENUMERATOR = 'Neha Joshi';

const E = 'Enumerator';
const F = 'Family';

// One answer as Claude gives it: the field, the family's words for it, and the value. A long
// number comes as the marker Claude saw in place of its digits.
const said = (field, quote, value) => ({ field, quote, value, shown: null, sure: true });

// What the family said once for all of them.
const everyone = [
  said('nationality', 'सब भारतीय', 'Indian'),
  said('religion', 'हिंदू', 'Hindu'),
  said('disability', 'विकलांगता किसी को नहीं', 'none'),
];

// The visit in three stretches, each as it was heard and as Claude answered it. `voice` is the
// label a live visit gets from voiceprints, and `name` is who that voice turned out to be.
// The enumerator and the head speak Hindi, and Geeta Devi answers in Kannada, as people in one
// house in Bengaluru may. Her words stay in Kannada, and her answers are plain values like anyone's.
export const SHOWCASE = [
  {
    turns: [
      { who: E, voice: 'enumerator', text: 'नमस्ते जी। घर में कौन-कौन रहता है? सबके नाम और उम्र बताइए।' },
      { who: F, voice: 'family 1', name: 'Harish Chandra', text: 'मैं हरीश चंद्र, घर का मुखिया, 52 साल। बढ़ई का काम करता हूँ, पूरे साल। 8वीं तक पढ़ा हूँ।' },
      { who: F, voice: 'family 2', name: 'Geeta Devi', text: 'ನಾನು ಗೀತಾ ದೇವಿ, ಇವರ ಹೆಂಡತಿ, 45 ವರ್ಷ. ಮನೆ ಕೆಲಸ ನೋಡಿಕೊಳ್ಳುತ್ತೇನೆ.' },
      // The son's age is 10 years less than his mother's, which the census rules out: it turns red.
      { who: F, voice: 'family 1', name: 'Harish Chandra', text: 'और यह हमारा बेटा विकास है, 35 साल का, दुकान पर काम करता है।' },
    ],
    reply: [
      {
        id: null,
        set: [
          said('name', 'मैं हरीश चंद्र', 'Harish Chandra'),
          said('relation', 'घर का मुखिया', 'head'),
          said('sex', 'काम करता हूँ', 'male'),
          said('age', '52 साल', '52'),
          said('marital_status', 'ಇವರ ಹೆಂಡತಿ', 'currently married'),
          said('spouse_name', 'ನಾನು ಗೀತಾ ದೇವಿ, ಇವರ ಹೆಂಡತಿ', 'Geeta Devi'),
          said('literate', '8वीं तक पढ़ा हूँ', 'yes'),
          said('attending', '8वीं तक पढ़ा हूँ', 'attended before'),
          said('education_level', '8वीं तक पढ़ा हूँ', 'Class 8'),
          said('work_status', 'पूरे साल', 'main worker'),
          said('occupation', 'बढ़ई का काम करता हूँ', 'carpenter'),
        ],
      },
      {
        id: null,
        set: [
          said('name', 'ನಾನು ಗೀತಾ ದೇವಿ', 'Geeta Devi'),
          said('relation', 'ಇವರ ಹೆಂಡತಿ', 'wife'),
          said('sex', 'ಇವರ ಹೆಂಡತಿ', 'female'),
          said('age', '45 ವರ್ಷ', '45'),
          said('marital_status', 'ಇವರ ಹೆಂಡತಿ', 'currently married'),
          said('spouse_name', 'ಇವರ ಹೆಂಡತಿ', 'Harish Chandra'),
          said('work_status', 'ಮನೆ ಕೆಲಸ ನೋಡಿಕೊಳ್ಳುತ್ತೇನೆ', 'non-worker'),
          said('non_work_activity', 'ಮನೆ ಕೆಲಸ ನೋಡಿಕೊಳ್ಳುತ್ತೇನೆ', 'household duties'),
        ],
      },
      {
        id: null,
        set: [
          said('name', 'हमारा बेटा विकास', 'Vikas'),
          said('relation', 'हमारा बेटा', 'son'),
          said('sex', 'हमारा बेटा', 'male'),
          said('age', '35 साल का', '35'),
          said('father_name', 'हमारा बेटा', 'Harish Chandra'),
          said('mother_name', 'हमारा बेटा', 'Geeta Devi'),
          said('work_status', 'दुकान पर काम करता है', 'main worker'),
          said('occupation', 'दुकान पर काम करता है', 'shop assistant'),
        ],
      },
    ],
  },
  {
    turns: [
      { who: E, voice: 'enumerator', text: 'सब भारतीय हैं? धर्म, मातृभाषा, और किसी को कोई विकलांगता?' },
      { who: F, voice: 'family 1: Harish Chandra', name: 'Harish Chandra', text: 'हाँ, सब भारतीय, हिंदू। मेरी और विकास की मातृभाषा हिंदी है। विकलांगता किसी को नहीं।' },
      { who: F, voice: 'family 2: Geeta Devi', name: 'Geeta Devi', text: 'ನನ್ನ ಮಾತೃಭಾಷೆ ಕನ್ನಡ.' },
    ],
    reply: [
      { id: 'p1', set: [...everyone, said('mother_tongue', 'मेरी और विकास की मातृभाषा हिंदी', 'Hindi')] },
      { id: 'p2', set: [...everyone, said('mother_tongue', 'ನನ್ನ ಮಾತೃಭಾಷೆ ಕನ್ನಡ', 'Kannada')] },
      { id: 'p3', set: [...everyone, said('mother_tongue', 'मेरी और विकास की मातृभाषा हिंदी', 'Hindi')] },
    ],
  },
  {
    turns: [
      { who: E, voice: 'enumerator', text: 'मोबाइल नंबर और आधार नंबर भी बता दीजिए।' },
      // Every check on this mobile number passes. It has the 10 digits the app counts, but it starts
      // with 1, and Indian mobile numbers start with 6 to 9, so no one can be reached on it.
      { who: F, voice: 'family 1: Harish Chandra', name: 'Harish Chandra', text: 'मेरा मोबाइल 12345 67890 है।' },
      // A misheard last digit: the check digit no longer adds up, so it shows red, as it was heard.
      { who: F, voice: 'family 2: Geeta Devi', name: 'Geeta Devi', text: 'ನನ್ನ ಆಧಾರ್ ನಂಬರ್ 2345 6789 0123.' },
    ],
    reply: [
      { id: 'p1', set: [said('mobile', 'मेरा मोबाइल <number 1: 10 digits>', '<number 1: 10 digits>')] },
      { id: 'p2', set: [said('aadhaar', 'ನನ್ನ ಆಧಾರ್ ನಂಬರ್ <number 2: 12 digits>', '<number 2: 12 digits>')] },
    ],
  },
];

const ID_NUMBERS = ['mobile', 'aadhaar', 'voter_id', 'passport'];

// One stretch as the server hands it back in a live visit. Claude was given it with its long
// numbers hidden, and each answer in the reply is checked against what was heard. These are
// the checks checkReply in src/extract.js runs, which cannot load in a browser;
// test/showcase.test.js holds the two to the same result. `context` is the talk before it.
export function checkStretch(stretch, context) {
  const utterance = stretch.turns.map((turn) => `[${turn.voice}] ${turn.text}`).join(' ');
  const numbers = numberHider();
  numbers.hide(context);
  const sent = numbers.hide(utterance);
  const heard = `${context} ${utterance}`;
  const updates = stretch.reply.map(({ id, set }) => {
    const answers = set.map((c) => {
      const value = numbers.restore(c.value);
      return { ...c, value: ID_NUMBERS.includes(c.field) && value !== c.value ? value.replace(/\s+/g, '') : value, quote: numbers.restore(c.quote, 'said') };
    });
    const check = (c) => {
      const field = FIELDS.find((f) => f.key === c.field);
      const digits = /\d/.test(c.value);
      return {
        sure: c.sure,
        quoted: quoteFound(c.quote, heard),
        ...(ID_NUMBERS.includes(c.field) && digits ? { heard: numberWasHeard(c.value, heard) } : {}),
        ...(field.digits && digits ? { length: !looksWrong(field, c.value) } : {}),
        ...(c.field === 'aadhaar' && digits ? { checkDigit: !aadhaarLooksWrong(c.value) } : {}),
      };
    };
    const checks = Object.fromEntries(answers.map((c) => [c.field, check(c)]));
    return {
      id,
      ...Object.fromEntries(answers.map((c) => [c.field, c.value])),
      unsure: answers.filter((c) => Object.values(checks[c.field]).includes(false)).map((c) => c.field), // any failed check makes it red
      quotes: Object.fromEntries(answers.filter((c) => checks[c.field].quoted).map((c) => [c.field, c.quote.trim()])),
      shown: {},
      checks,
    };
  });
  return { utterance, sent, updates };
}

// The whole visit, put together the way a live one is. Gives what the screen needs: the people,
// the conversation, the talk read so far, and for each answer the stretch it came from, the
// family's words for it and how it was checked (state.sources in app.js).
export function showcaseVisit(today = new Date()) {
  let persons = [];
  let read = '';
  const lines = [];
  const sources = {};
  for (const stretch of SHOWCASE) {
    const { utterance, sent, updates } = checkStretch(stretch, read);
    const result = applyUpdates(persons, updates);
    persons = keepApprovals(persons, markClashes(linkFamily(result.persons), today));
    read += ` ${utterance}`;
    const turns = stretch.turns.map(({ who, name, text }) => ({ who, name, text }));
    lines.push(...turns);
    for (const [id, keys] of Object.entries(result.changed)) {
      for (const key of keys) (sources[id] ||= {})[key] = { turns, quote: result.quotes[id]?.[key], checks: result.checks[id]?.[key], sent };
    }
  }
  // The enumerator has already gone through the head's answers with the family and approved them.
  persons.find((p) => p.relation === 'head').approved = true;
  return { persons, lines, read, sources };
}
