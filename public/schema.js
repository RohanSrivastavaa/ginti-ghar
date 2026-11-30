// The census sheet: fields, rules for what still needs asking, and how a
// stretch of conversation changes the sheet. Shared by the browser and the server.
//
// Fields cover the 40 items the government notified for the Census 2027
// population enumeration (gazette S.O. 4505(E), 14 Aug 2026; see QUESTIONS.md).
// The item list was checked against that gazette. The answer options were not:
// the gazette gives titles only. Who each question is asked of (the `when`
// rules) follows the gazette where it says, and the 2011 census where it does not.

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
  driving_licence: ['yes', 'no'],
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
const notMainWorker = (p) => Boolean(p.work_status) && p.work_status !== 'main worker';
const moved = (p) => Boolean(p.last_residence) && p.last_residence !== ALWAYS_HERE;
const marriedWoman = (p) => p.sex === 'female' && everMarried(p);
const adult = (p) => !p.age || Number(p.age) >= 18;

// q = official question number. `when` = only asked if it applies to the person.
// `digits` = how many digits the answer must have when it is a number.
// The label and the question for each field, in every language, are in i18n.js and lang/.
export const FIELDS = [
  { key: 'name', q: 1, label: 'Name' },
  { key: 'relation', q: 2, label: 'Relation to head' },
  { key: 'sex', q: 3, label: 'Sex' },
  { key: 'age', q: 4, label: 'Age' },
  { key: 'dob', q: 4, label: 'Date of birth', optional: true },
  { key: 'marital_status', q: 5, label: 'Marital status' },
  { key: 'age_at_marriage', q: 6, label: 'Age at marriage', when: everMarried },
  { key: 'spouse_name', q: 7, label: "Spouse's name", when: everMarried },
  { key: 'nationality', q: 8, label: 'Nationality' },
  { key: 'religion', q: 9, label: 'Religion' },
  { key: 'sc_st', q: 10, label: 'SC or ST' },
  { key: 'caste', q: 10, label: 'Caste' },
  { key: 'father_name', q: 11, label: "Father's name" },
  { key: 'mother_name', q: 12, label: "Mother's name" },
  { key: 'disability', q: 13, label: 'Disability' },
  { key: 'mother_tongue', q: 14, label: 'Mother tongue' },
  { key: 'other_languages', q: 14, label: 'Other languages' },
  { key: 'literate', q: 15, label: 'Can read and write', when: sevenOrOlder },
  { key: 'digital_literate', q: 15, label: 'Uses phone or internet', when: sevenOrOlder },
  { key: 'attending', q: 16, label: 'School or college', },
  { key: 'education_level', q: 17, label: 'Highest education', when: hasSchooling },
  { key: 'education_stream', q: 17, label: 'Stream', optional: true },
  { key: 'work_status', q: 18, label: 'Worked last year' },
  { key: 'work_category', q: 19, label: 'Kind of work', when: worker },
  { key: 'occupation', q: 20, label: 'Occupation', when: worker },
  { key: 'industry', q: 21, label: 'Industry or trade', when: worker },
  { key: 'worker_class', q: 22, label: 'Class of worker', when: worker },
  { key: 'non_work_activity', q: 23, label: 'Other activity', when: notMainWorker },
  { key: 'seeking_work', q: 24, label: 'Looking for work', when: notMainWorker },
  { key: 'work_travel', q: 25, label: 'Distance and time to work', when: worker },
  { key: 'work_travel_mode', q: 25, label: 'Travels to work by', when: worker },
  { key: 'birthplace', q: 26, label: 'Birthplace' },
  { key: 'last_residence', q: 27, label: 'Lived before' },
  { key: 'last_residence_type', q: 27, label: 'That place was', when: moved },
  { key: 'migration_reason', q: 28, label: 'Reason for moving', when: moved },
  { key: 'years_here', q: 29, label: 'Years living here', when: moved },
  { key: 'permanent_address', q: 30, label: 'Permanent address' },
  { key: 'children_surviving', q: 31, label: 'Children living', when: marriedWoman },
  { key: 'children_born', q: 32, label: 'Children ever born', when: marriedWoman },
  { key: 'children_last_year', q: 33, label: 'Born in the last year', when: (p) => p.sex === 'female' && p.marital_status === 'currently married' },
  { key: 'covid_vaccine', q: 34, label: 'Place of COVID vaccination' },
  { key: 'bank_accounts', q: 35, label: 'Bank accounts' },
  { key: 'mobile', q: 36, label: 'Mobile number', digits: 10 },
  { key: 'aadhaar', q: 37, label: 'Aadhaar number', digits: 12 },
  { key: 'voter_id', q: 38, label: 'Voter ID', when: adult },
  { key: 'passport', q: 39, label: 'Indian passport number' },
  { key: 'driving_licence', q: 40, label: 'Has a driving licence', when: adult },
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
  if (!field.digits || !/\d/.test(String(value || '')) || /^XXXX/.test(String(value))) return false; // a masked number cannot be counted
  return String(value).replace(/\D/g, '').length !== field.digits;
}

// ---------- was this number really said? ----------

// A language model can produce a digit nobody said. So a number is only trusted when
// its digits can be found, in order and together, in what was heard. Speech to text
// usually writes spoken digits as digits ("mobile 9876543210"). When it writes them as
// words, in Hindi or English, one digit at a time, these are read as digits too.
const DIGIT_WORDS = [
  ['zero', 'oh', 'shunya', 'शून्य', 'ज़ीरो', 'जीरो', 'सिफ़र', 'सिफर'],
  ['one', 'ek', 'एक', 'वन'],
  ['two', 'do', 'दो', 'टू'],
  ['three', 'teen', 'तीन', 'थ्री'],
  ['four', 'char', 'chaar', 'चार', 'फ़ोर', 'फोर'],
  ['five', 'paanch', 'panch', 'पाँच', 'पांच', 'फ़ाइव', 'फाइव'],
  ['six', 'chhah', 'chhe', 'छह', 'छः', 'छे', 'सिक्स'],
  ['seven', 'saat', 'सात', 'सेवन'],
  ['eight', 'aath', 'आठ', 'एट'],
  ['nine', 'nau', 'नौ', 'नाइन'],
];
const DIGIT_OF = new Map(DIGIT_WORDS.flatMap((words, digit) => words.map((word) => [word, String(digit)])));
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const REPEATS = { double: 2, डबल: 2, triple: 3, ट्रिपल: 3 };

// Every digit said in a stretch of talk, in order, as one string. Voice labels such as
// "[family 2]" are left out, so their numbers do not count as something said.
export function digitsHeard(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d))
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  let out = '';
  let times = 1; // "double seven" is 77
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    let said = '';
    if (/^\d+$/.test(word)) said = word;
    else if (DIGIT_OF.has(word)) said = DIGIT_OF.get(word);
    else if (TEENS.includes(word)) said = String(10 + TEENS.indexOf(word));
    else if (TENS.includes(word)) {
      // "ninety eight" is 98, and "ninety" by itself is 90
      const unit = DIGIT_OF.get(words[i + 1]);
      const pair = unit && unit !== '0' && /^[a-z]+$/.test(words[i + 1]);
      said = `${TENS.indexOf(word) + 2}${pair ? unit : '0'}`;
      if (pair) i += 1;
    } else if (REPEATS[word]) {
      times = REPEATS[word];
      continue;
    }
    out += said.repeat(times);
    times = 1;
  }
  return out;
}

// Whether a number on the sheet can be found in what was heard. A value with fewer than
// four digits in it ("none", "not stated") has nothing to check.
export function numberWasHeard(value, heard) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length < 4 || digitsHeard(heard).includes(digits);
}

// An Aadhaar number shows with only its last four digits: on the sheet, in the export and
// in the share code. The whole number stays on the phone and shows when the answer is opened.
export function maskAadhaar(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 8 ? `XXXX XXXX ${digits.slice(-4)}` : String(value ?? '');
}

// An answer is kept in short plain English, which the rules and the export work on. It
// may also be kept as a reader of the screen's language would write it, in
// person.shown[language][field], for showing on the sheet. A new value for a field
// drops what was written for the old one, in every language.
export function setShown(person, key, lang, text) {
  const all = {};
  for (const [code, fields] of Object.entries(person.shown || {})) {
    const { [key]: gone, ...rest } = fields;
    if (Object.keys(rest).length) all[code] = rest;
  }
  if (lang && text) all[lang] = { ...all[lang], [key]: text };
  if (Object.keys(all).length) person.shown = all;
  else delete person.shown;
}

// Answers the app was not sure of are listed by field in person.review, and show
// in red until the enumerator has checked them.
export const needsReview = (person, key) => Boolean(person.review?.includes(key));

export function setReview(person, key, on) {
  const rest = (person.review || []).filter((k) => k !== key);
  if (on) rest.push(key);
  if (rest.length) person.review = rest;
  else delete person.review;
}

// Every saved household as one spreadsheet file: a row per person, a column per answer.
// The saved households, tidied: runs of the demo visit kept as one, and households saved
// twice with the same answers kept once. `isDemo` says whether a household is a run of the
// demo. The list is newest first, so the newest copy is the one kept.
export function tidyHomes(homes, isDemo) {
  const seen = new Set();
  let demoKept = false;
  const answers = (home) => JSON.stringify([home.house, home.building, home.block, home.persons.map((p) => KEYS.map((k) => p[k] ?? ''))]);
  return homes.filter((home) => {
    if (isDemo(home)) {
      if (demoKept) return false;
      demoKept = true;
      home.demo = true;
      return true;
    }
    if (!home.persons?.length) return Boolean(home.house || home.building || home.block);
    const key = answers(home);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function toCsv(households) {
  // A cell that starts like a formula gets a leading apostrophe, so a spreadsheet shows it as text.
  const cell = (value) => {
    const text = String(value ?? '');
    return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  };
  const head = ['House no.', 'Building no.', 'Block', 'Status', ...FIELDS.map((f) => `Q${f.q} ${f.label}`), 'To check'];
  const toCheck = (p) => FIELDS.filter((f) => needsReview(p, f.key)).map((f) => f.label).join('; ');
  const rows = households.flatMap((h) => h.persons.map((p) => [h.house, h.building, h.block, h.status, ...FIELDS.map((f) => (f.key === 'aadhaar' ? maskAadhaar(p[f.key]) : p[f.key])), toCheck(p)]));
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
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
      // `unsure` names the answers in this update that need checking. An answer said
      // again without doubt is no longer in question.
      const doubted = Boolean(u.unsure?.includes(key));
      if (target[key] === value && doubted === needsReview(target, key)) continue;
      target[key] = value;
      setReview(target, key, doubted);
      setShown(target, key, u.lang, u.shown?.[key]);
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
  const rows = persons.map((p) => [...KEYS.map((k) => (k === 'aadhaar' ? maskAadhaar(p[k]) : p[k] ?? '')), p.review || [], p.shown || 0]); // the answers to check, and what was written for the screen, travel with the sheet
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
    if (row[KEYS.length]?.length) person.review = row[KEYS.length];
    if (row[KEYS.length + 1]) person.shown = row[KEYS.length + 1];
    return person;
  });
}
