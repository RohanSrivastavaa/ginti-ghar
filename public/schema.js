// The census sheet: fields, rules for what still needs asking, and how a
// stretch of conversation changes the sheet. Shared by the browser and the server.
//
// Fields cover all 40 questions notified on 14 Aug 2026 for the Census 2027
// population enumeration (see QUESTIONS.md). Wording is paraphrased, not copied
// from the official schedule. Who each question is asked of (the `when` rules)
// follows the 2011 census where the 2027 rule is not known to us.

export const ENUMS = {
  sex: ['male', 'female', 'other'],
  marital_status: ['never married', 'currently married', 'widowed', 'separated', 'divorced'],
  sc_st: ['SC', 'ST', 'neither'],
  literate: ['yes', 'no'],
  digital_literate: ['yes', 'no'],
  attending: ['attending', 'attended before', 'never attended'],
  work_status: ['main worker', 'marginal worker', 'semi-marginal worker', 'non-worker'],
  work_category: ['cultivator', 'agricultural labourer', 'household industry worker', 'other worker'],
  worker_class: ['employer', 'own-account worker', 'employee', 'family worker'],
  non_work_activity: ['student', 'household duties', 'dependent', 'pensioner', 'rentier', 'other'],
  seeking_work: ['yes, full-time', 'yes, part-time', 'no'],
  work_travel_mode: ['on foot', 'bicycle', 'two-wheeler', 'car, jeep or van', 'tempo, autorickshaw or taxi', 'bus', 'train or metro', 'water transport', 'other', 'no travel'],
  last_residence_type: ['rural', 'urban'],
  migration_reason: ['work or employment', 'business', 'education', 'marriage', 'moved after birth', 'moved with family', 'natural disaster', 'other'],
  covid_vaccine: ['yes, in India', 'yes, outside India', 'no'],
};

// Shown as small headings on each person's card. `from` is a question number.
export const SECTIONS = [
  { from: 1, title: 'Who they are' },
  { from: 13, title: 'Ability and schooling' },
  { from: 18, title: 'Work' },
  { from: 26, title: 'Moving' },
  { from: 31, title: 'Children' },
  { from: 34, title: 'Other' },
  { from: 36, title: 'ID numbers' },
];

export const ALWAYS_HERE = 'always lived here';

const everMarried = (p) => Boolean(p.marital_status) && p.marital_status !== 'never married';
const sevenOrOlder = (p) => !p.age || Number(p.age) >= 7;
const hasSchooling = (p) => p.literate === 'yes' || (Boolean(p.attending) && p.attending !== 'never attended');
const worker = (p) => Boolean(p.work_status) && p.work_status !== 'non-worker';
const nonWorker = (p) => p.work_status === 'non-worker';
const notMainWorker = (p) => Boolean(p.work_status) && p.work_status !== 'main worker';
const moved = (p) => Boolean(p.last_residence) && p.last_residence !== ALWAYS_HERE;
const marriedWoman = (p) => p.sex === 'female' && everMarried(p);
const adult = (p) => !p.age || Number(p.age) >= 18;

// q = official question number. `when` = only asked if it applies to the person.
// `digits` = how many digits the answer must have when it is a number.
export const FIELDS = [
  { key: 'name', q: 1, label: 'Name', hi: 'नाम' },
  { key: 'relation', q: 2, label: 'Relation to head', hi: 'मुखिया से रिश्ता' },
  { key: 'sex', q: 3, label: 'Sex', hi: 'लिंग' },
  { key: 'age', q: 4, label: 'Age', hi: 'उम्र' },
  { key: 'dob', q: 4, label: 'Date of birth', hi: 'जन्म की तारीख', optional: true },
  { key: 'marital_status', q: 5, label: 'Marital status', hi: 'शादी हुई है या नहीं' },
  { key: 'age_at_marriage', q: 6, label: 'Age at marriage', hi: 'शादी के समय उम्र', when: everMarried },
  { key: 'spouse_name', q: 7, label: "Spouse's name", hi: 'पति या पत्नी का नाम', when: everMarried },
  { key: 'nationality', q: 8, label: 'Nationality', hi: 'नागरिकता' },
  { key: 'religion', q: 9, label: 'Religion', hi: 'धर्म' },
  { key: 'sc_st', q: 10, label: 'SC or ST', hi: 'अनुसूचित जाति या जनजाति' },
  { key: 'caste', q: 10, label: 'Caste', hi: 'जाति' },
  { key: 'father_name', q: 11, label: "Father's name", hi: 'पिता का नाम' },
  { key: 'mother_name', q: 12, label: "Mother's name", hi: 'माता का नाम' },
  { key: 'disability', q: 13, label: 'Disability', hi: 'कोई विकलांगता' },
  { key: 'mother_tongue', q: 14, label: 'Mother tongue', hi: 'मातृभाषा' },
  { key: 'other_languages', q: 14, label: 'Other languages', hi: 'और कौन सी भाषाएँ आती हैं' },
  { key: 'literate', q: 15, label: 'Can read and write', hi: 'पढ़ना-लिखना आता है', when: sevenOrOlder },
  { key: 'digital_literate', q: 15, label: 'Uses phone or internet', hi: 'मोबाइल या इंटरनेट चला लेते हैं', when: sevenOrOlder },
  { key: 'attending', q: 16, label: 'School or college', hi: 'स्कूल या कॉलेज जाते हैं', },
  { key: 'education_level', q: 17, label: 'Highest education', hi: 'कहाँ तक पढ़ाई की', when: hasSchooling },
  { key: 'education_stream', q: 17, label: 'Stream', hi: 'पढ़ाई का विषय', optional: true },
  { key: 'work_status', q: 18, label: 'Worked last year', hi: 'पिछले साल काम किया, कितने महीने' },
  { key: 'work_category', q: 19, label: 'Kind of work', hi: 'खेती, मज़दूरी या दूसरा काम', when: worker },
  { key: 'occupation', q: 20, label: 'Occupation', hi: 'क्या काम करते हैं', when: worker },
  { key: 'industry', q: 21, label: 'Industry or trade', hi: 'किस धंधे या सेवा में', when: worker },
  { key: 'worker_class', q: 22, label: 'Class of worker', hi: 'नौकरी, अपना काम या मालिक', when: worker },
  { key: 'non_work_activity', q: 23, label: 'If not working', hi: 'काम नहीं तो क्या करते हैं', when: nonWorker },
  { key: 'seeking_work', q: 24, label: 'Looking for work', hi: 'काम ढूँढ रहे हैं', when: notMainWorker },
  { key: 'work_travel', q: 25, label: 'Distance and time to work', hi: 'काम की जगह कितनी दूर, कितना समय', when: worker },
  { key: 'work_travel_mode', q: 25, label: 'Travels to work by', hi: 'काम पर कैसे जाते हैं', when: worker },
  { key: 'birthplace', q: 26, label: 'Birthplace', hi: 'जन्म कहाँ हुआ' },
  { key: 'last_residence', q: 27, label: 'Lived before', hi: 'पहले कहाँ रहते थे' },
  { key: 'last_residence_type', q: 27, label: 'That place was', hi: 'वह गाँव था या शहर', when: moved },
  { key: 'migration_reason', q: 28, label: 'Reason for moving', hi: 'यहाँ क्यों आए', when: moved },
  { key: 'years_here', q: 29, label: 'Years living here', hi: 'यहाँ कितने साल से', when: moved },
  { key: 'permanent_address', q: 30, label: 'Permanent address', hi: 'स्थायी पता' },
  { key: 'children_surviving', q: 31, label: 'Children living', hi: 'कितने बच्चे जीवित हैं', when: marriedWoman },
  { key: 'children_born', q: 32, label: 'Children ever born', hi: 'कुल कितने बच्चे हुए', when: marriedWoman },
  { key: 'children_last_year', q: 33, label: 'Born in the last year', hi: 'पिछले एक साल में कोई जन्म', when: (p) => p.sex === 'female' && p.marital_status === 'currently married' },
  { key: 'covid_vaccine', q: 34, label: 'COVID vaccine', hi: 'कोरोना का टीका लगा' },
  { key: 'bank_accounts', q: 35, label: 'Bank accounts', hi: 'कितने बैंक खाते' },
  { key: 'mobile', q: 36, label: 'Mobile number', hi: 'मोबाइल नंबर', digits: 10 },
  { key: 'aadhaar', q: 37, label: 'Aadhaar number', hi: 'आधार नंबर', digits: 12 },
  { key: 'voter_id', q: 38, label: 'Voter ID', hi: 'वोटर कार्ड नंबर', when: adult },
  { key: 'passport', q: 39, label: 'Passport', hi: 'पासपोर्ट नंबर' },
  { key: 'driving_licence', q: 40, label: 'Driving licence', hi: 'ड्राइविंग लाइसेंस नंबर', when: adult },
];

export const KEYS = FIELDS.map((f) => f.key);

const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

export function requiredFor(person) {
  return FIELDS.filter((f) => !f.optional && (!f.when || f.when(person)));
}

export function missingFor(person) {
  return requiredFor(person).filter((f) => !filled(person[f.key]));
}

// A mobile number has 10 digits and an Aadhaar number 12. Any other count was
// probably misheard, so the screen marks it for the enumerator to check.
export function looksWrong(field, value) {
  if (!field.digits || !/\d/.test(String(value || ''))) return false;
  return String(value).replace(/\D/g, '').length !== field.digits;
}

export function progress(persons) {
  let total = 0;
  let done = 0;
  for (const p of persons) {
    const req = requiredFor(p);
    total += req.length;
    done += req.length - missingFor(p).length;
  }
  return { done, total };
}

// What the enumerator still has to ask. A field missing for every member is
// listed once under `everyone`, so it can be asked of the whole family together.
// Code, not the model, decides what is missing.
export function askList(persons) {
  const gaps = persons.map((person) => ({ person, fields: missingFor(person) }));
  const everyone = persons.length > 1 ? FIELDS.filter((f) => gaps.every((g) => g.fields.includes(f))) : [];
  const people = gaps
    .map((g) => ({ person: g.person, fields: g.fields.filter((f) => !everyone.includes(f)) }))
    .filter((g) => g.fields.length);
  return { everyone, people };
}

// Apply one set of updates. A null field means "no change". Returns the new
// list and which fields changed, so the screen can highlight them.
export function applyUpdates(persons, updates = [], removeIds = []) {
  const next = persons.filter((p) => !removeIds.includes(p.id)).map((p) => ({ ...p }));
  const changed = {};
  let counter = persons.reduce((max, p) => Math.max(max, Number(String(p.id).slice(1)) || 0), 0);

  for (const u of updates) {
    let target = next.find((p) => p.id === u.id);
    if (!target && filled(u.name)) {
      const wanted = String(u.name).trim().toLowerCase();
      target = next.find((p) => filled(p.name) && p.name.trim().toLowerCase() === wanted);
    }
    if (!target) {
      counter += 1;
      target = { id: `p${counter}` };
      next.push(target);
    }
    for (const key of KEYS) {
      if (!filled(u[key])) continue;
      const value = String(u[key]).trim();
      if (target[key] === value) continue;
      target[key] = value;
      (changed[target.id] ||= []).push(key);
    }
  }
  return { persons: next, changed };
}

// Spoken to the family in Hindi so they can confirm who was counted.
export function readback(persons) {
  const parts = persons.map((p) => [p.name, filled(p.age) && `${p.age} साल`, p.relation].filter(Boolean).join(', '));
  return `कुल ${persons.length} लोग। ${parts.join('। ')}। क्या यह सब सही है, और कोई छूटा तो नहीं?`;
}

// The share link carries the whole sheet inside the URL fragment, which
// browsers never send to a server. It is compressed so that a family's 40
// answers still fit in one QR code.
async function through(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function encodeShare(persons) {
  const rows = persons.map((p) => KEYS.map((k) => p[k] ?? ''));
  const bytes = await through(new TextEncoder().encode(JSON.stringify(rows)), new CompressionStream('deflate-raw'));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function decodeShare(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const packed = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const bytes = await through(packed, new DecompressionStream('deflate-raw'));
  const rows = JSON.parse(new TextDecoder().decode(bytes));
  return rows.map((row, i) => {
    const person = { id: `p${i + 1}` };
    KEYS.forEach((k, j) => {
      if (row[j]) person[k] = row[j];
    });
    return person;
  });
}
