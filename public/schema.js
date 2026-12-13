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
// words, in Hindi, Punjabi, Kannada or English, one digit at a time, these are read as digits too.
// The Roman spellings of Kannada 6 and 7 are left out because they are everyday words in
// other languages: "aaru" is "who" in Malayalam, "aru" is "and" in Assamese, and "elu" or
// "yelu" is also "get up". Their Kannada spellings (ಆರು, ಏಳು) are always read, even though ಏಳು
// also means "get up": a stray digit next to a number can only hide it or turn it red.
const DIGIT_WORDS = [
  ['zero', 'oh', 'shunya', 'शून्य', 'ज़ीरो', 'जीरो', 'सिफ़र', 'सिफर', 'ਸਿਫ਼ਰ', 'ਸਿਫਰ', 'ਜ਼ੀਰੋ', 'ਜੀਰੋ', 'ಸೊನ್ನೆ', 'ಶೂನ್ಯ', 'ಜೀರೋ', 'ಝೀರೋ', 'sonne'],
  ['one', 'ek', 'एक', 'वन', 'ਇੱਕ', 'ਇਕ', 'ಒಂದು', 'ondu'],
  ['two', 'do', 'दो', 'टू', 'ਦੋ', 'ಎರಡು', 'eradu'],
  ['three', 'teen', 'तीन', 'थ्री', 'ਤਿੰਨ', 'ಮೂರು', 'mooru'],
  ['four', 'char', 'chaar', 'चार', 'फ़ोर', 'फोर', 'ਚਾਰ', 'ನಾಲ್ಕು', 'ನಾಕು', 'naalku', 'nalku'],
  ['five', 'paanch', 'panch', 'पाँच', 'पांच', 'फ़ाइव', 'फाइव', 'ਪੰਜ', 'ಐದು', 'ಅಯ್ದು', 'aidu'],
  ['six', 'chhah', 'chhe', 'छह', 'छः', 'छे', 'सिक्स', 'ਛੇ', 'ಆರು'],
  ['seven', 'saat', 'सात', 'सेवन', 'ਸੱਤ', 'ಏಳು'],
  ['eight', 'aath', 'आठ', 'एट', 'ਅੱਠ', 'ਅਠ', 'ಎಂಟು', 'entu', 'yentu'],
  ['nine', 'nau', 'नौ', 'नाइन', 'ਨੌਂ', 'ਨੌ', 'ಒಂಬತ್ತು', 'ಒಂಭತ್ತು', 'ombattu', 'ombathu'],
];
// Hindi has one word for every number from 10 to 99, and a mobile number is often said
// in pairs that way: "अठानवे छिहत्तर ..." is 98 76 ... Each of these words is two digits.
// Speech to text spells many of them more than one way, so the common spellings are listed.
// Some Roman spellings are left out because they are also everyday words: "saath" (60) is
// "with", "bara" (12) is "big" and "tera" (13) is "your".
const PAIR_WORDS = {
  10: ['दस', 'das'],
  11: ['ग्यारह', 'ग्यारा', 'gyarah', 'gyaarah', 'gyara'],
  12: ['बारह', 'barah', 'baarah'],
  13: ['तेरह', 'terah'],
  14: ['चौदह', 'chaudah'],
  15: ['पंद्रह', 'पन्द्रह', 'pandrah', 'pandra'],
  16: ['सोलह', 'solah', 'sola'],
  17: ['सत्रह', 'सत्तरह', 'satrah', 'satra'],
  18: ['अठारह', 'अट्ठारह', 'atharah', 'attharah', 'athara'],
  19: ['उन्नीस', 'unnis', 'unnees', 'unees'],
  20: ['बीस', 'bees'],
  21: ['इक्कीस', 'ikkis', 'ikkees'],
  22: ['बाईस', 'बाइस', 'bais', 'baees', 'baais'],
  23: ['तेईस', 'तेइस', 'teis', 'teyis'],
  24: ['चौबीस', 'chaubis', 'chaubees'],
  25: ['पच्चीस', 'पचीस', 'pachchis', 'pachis', 'pachchees', 'pachees'],
  26: ['छब्बीस', 'chhabbis', 'chabbis', 'chhabbees'],
  27: ['सत्ताईस', 'सत्ताइस', 'sattais', 'sattaees', 'sattaais'],
  28: ['अट्ठाईस', 'अठाईस', 'अट्ठाइस', 'atthais', 'athais', 'atthaees'],
  29: ['उनतीस', 'उन्तीस', 'untis', 'untees'],
  30: ['तीस', 'tees'],
  31: ['इकतीस', 'इकत्तीस', 'iktis', 'iktees', 'ikattis'],
  32: ['बत्तीस', 'battis', 'battees'],
  33: ['तैंतीस', 'तेंतीस', 'तैतीस', 'taintis', 'tentis', 'tetis', 'taintees'],
  34: ['चौंतीस', 'चौतीस', 'chauntis', 'chautis', 'chauntees', 'chautees'],
  35: ['पैंतीस', 'पैतीस', 'paintis', 'pentis', 'paintees', 'pentees'],
  36: ['छत्तीस', 'chhattis', 'chattis', 'chhattees'],
  37: ['सैंतीस', 'सैतीस', 'saintis', 'sentis', 'saintees', 'sentees'],
  38: ['अड़तीस', 'अडतीस', 'adtis', 'artis', 'adtees', 'artees'],
  39: ['उनतालीस', 'उन्तालीस', 'untalis', 'untaalis', 'untalees'],
  40: ['चालीस', 'chalis', 'chaalis', 'chalees', 'chaalees'],
  41: ['इकतालीस', 'iktalis', 'iktaalis', 'iktalees'],
  42: ['बयालीस', 'बियालीस', 'bayalis', 'byalis', 'bayaalis', 'biyalis'],
  43: ['तैंतालीस', 'तेंतालीस', 'तैतालीस', 'taintalis', 'tentalis', 'tetalis'],
  44: ['चवालीस', 'चौवालीस', 'चौआलीस', 'chavalis', 'chawalis', 'chauvalis'],
  45: ['पैंतालीस', 'पैतालीस', 'paintalis', 'pentalis', 'paintaalis'],
  46: ['छियालीस', 'छयालीस', 'chhiyalis', 'chiyalis', 'chhiyaalis'],
  47: ['सैंतालीस', 'सैतालीस', 'saintalis', 'sentalis', 'saintaalis'],
  48: ['अड़तालीस', 'अडतालीस', 'adtalis', 'artalis', 'adtaalis'],
  49: ['उनचास', 'उन्चास', 'unchas', 'unchaas'],
  50: ['पचास', 'pachas', 'pachaas'],
  51: ['इक्यावन', 'इकावन', 'ikyavan', 'ikyawan', 'ikyaavan'],
  52: ['बावन', 'bavan', 'baavan', 'bawan'],
  53: ['तिरपन', 'तिरेपन', 'tirpan', 'tirepan'],
  54: ['चौवन', 'चौव्वन', 'chauvan', 'chauwan', 'chauvvan'],
  55: ['पचपन', 'pachpan'],
  56: ['छप्पन', 'chhappan', 'chappan'],
  57: ['सत्तावन', 'सतावन', 'sattavan', 'sattawan', 'sattaavan'],
  58: ['अट्ठावन', 'अठावन', 'atthavan', 'athavan', 'atthawan'],
  59: ['उनसठ', 'उन्सठ', 'unsath', 'unsaath'],
  60: ['साठ'],
  61: ['इकसठ', 'iksath', 'ikasath'],
  62: ['बासठ', 'basath', 'baasath'],
  63: ['तिरसठ', 'तिरेसठ', 'tirsath', 'tiresath'],
  64: ['चौंसठ', 'चौसठ', 'chaunsath', 'chausath'],
  65: ['पैंसठ', 'पैसठ', 'painsath', 'pensath'],
  66: ['छियासठ', 'chhiyasath', 'chiyasath', 'chhiyaasath'],
  67: ['सड़सठ', 'सडसठ', 'सरसठ', 'sadsath', 'sarsath'],
  68: ['अड़सठ', 'अडसठ', 'adsath', 'arsath'],
  69: ['उनहत्तर', 'unhattar'],
  70: ['सत्तर', 'sattar'],
  71: ['इकहत्तर', 'ikhattar', 'ikahattar'],
  72: ['बहत्तर', 'bahattar'],
  73: ['तिहत्तर', 'tihattar'],
  74: ['चौहत्तर', 'chauhattar'],
  75: ['पचहत्तर', 'pachhattar', 'pachahattar', 'pachattar'],
  76: ['छिहत्तर', 'छियत्तर', 'chhihattar', 'chihattar', 'chhiyattar'],
  77: ['सतहत्तर', 'सतत्तर', 'sathattar', 'satahattar', 'satattar'],
  78: ['अठहत्तर', 'अठत्तर', 'athhattar', 'athahattar', 'athattar'],
  79: ['उन्यासी', 'उनासी', 'उनयासी', 'unyasi', 'unasi', 'unyaasi'],
  80: ['अस्सी', 'assi', 'assee'],
  81: ['इक्यासी', 'ikyasi', 'ikyaasi'],
  82: ['बयासी', 'बियासी', 'bayasi', 'byasi', 'bayaasi'],
  83: ['तिरासी', 'तिरयासी', 'tirasi', 'tiraasi'],
  84: ['चौरासी', 'chaurasi', 'chauraasi'],
  85: ['पचासी', 'pachasi', 'pachaasi'],
  86: ['छियासी', 'chhiyasi', 'chiyasi', 'chhiyaasi'],
  87: ['सत्तासी', 'सतासी', 'sattasi', 'sattaasi'],
  88: ['अट्ठासी', 'अठासी', 'atthasi', 'athasi', 'atthaasi'],
  89: ['नवासी', 'navasi', 'nawasi', 'navaasi'],
  90: ['नब्बे', 'nabbe'],
  91: ['इक्यानवे', 'इक्यानबे', 'ikyanve', 'ikyaanve', 'ikyanave'],
  92: ['बानवे', 'बानबे', 'banve', 'baanve', 'baanave'],
  93: ['तिरानवे', 'तिरानबे', 'tiranve', 'tiraanve'],
  94: ['चौरानवे', 'चौरानबे', 'chauranve', 'chauraanve'],
  95: ['पंचानवे', 'पचानवे', 'पंचानबे', 'panchanve', 'pachanve', 'panchaanve', 'pachaanve'],
  96: ['छियानवे', 'छियानबे', 'chhiyanve', 'chiyanve', 'chhiyaanve'],
  97: ['सत्तानवे', 'सत्तानबे', 'sattanve', 'sattaanve'],
  98: ['अट्ठानवे', 'अठानवे', 'अट्ठानबे', 'अठानबे', 'atthanve', 'athanve', 'atthaanve', 'athaanve'],
  99: ['निन्यानवे', 'निन्यानबे', 'निन्नानवे', 'ninyanve', 'ninyaanve', 'ninanve'],
};
// A letter with a dot below (ज़, ड़, ਫ਼) can be typed two ways, so every word is compared in one form.
const DIGIT_OF = new Map(DIGIT_WORDS.flatMap((words, digit) => words.map((word) => [word.normalize('NFC'), String(digit)])));
const PAIR_OF = new Map(Object.entries(PAIR_WORDS).flatMap(([pair, words]) => words.map((word) => [word.normalize('NFC'), pair])));
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
// Roman Kannada digit words never pair with an English tens word: "ninety ondu" is 90, then 1.
const KANNADA_ROMAN = ['sonne', 'ondu', 'eradu', 'mooru', 'naalku', 'nalku', 'aidu', 'entu', 'yentu', 'ombattu', 'ombathu'];
const REPEATS = { double: 2, डबल: 2, triple: 3, ट्रिपल: 3 };
// Every script keeps its digits 0 to 9 as ten letters in a row, so a digit is worth how many
// digits come before it in that row: ९, ੯, ৯ and ೯ are all 9.
const plainDigit = (digit) => {
  let before = 0;
  for (let code = digit.codePointAt(0) - 1; /\p{Nd}/u.test(String.fromCodePoint(code)); code -= 1) before += 1;
  return String(before % 10);
};

// Every number said in a stretch of talk, in order: its digits, and where its words start
// and end in the text. Voice labels such as "[family 2]" are left out, so their numbers do
// not count as something said.
function numbersSaid(text) {
  const source = String(text || '');
  const labels = [...source.matchAll(/\[[^\]]*\]/g)].map((m) => [m.index, m.index + m[0].length]);
  const words = [...source.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
    .filter((m) => !labels.some(([from, to]) => m.index >= from && m.index < to))
    .map((m) => ({ word: m[0].normalize('NFC').toLowerCase().replace(/\p{Nd}/gu, plainDigit), start: m.index, end: m.index + m[0].length }));
  const out = [];
  let times = 1; // "double seven" is 77
  let from = null; // where "double" started
  for (let i = 0; i < words.length; i += 1) {
    const { word, start } = words[i];
    let said = '';
    if (/^\d+$/.test(word)) said = word;
    else if (DIGIT_OF.has(word)) said = DIGIT_OF.get(word);
    else if (PAIR_OF.has(word)) said = PAIR_OF.get(word);
    else if (TEENS.includes(word)) said = String(10 + TEENS.indexOf(word));
    else if (TENS.includes(word)) {
      // "ninety eight" is 98, and "ninety" by itself is 90
      const unit = DIGIT_OF.get(words[i + 1]?.word);
      const pair = unit && unit !== '0' && /^[a-z]+$/.test(words[i + 1].word) && !KANNADA_ROMAN.includes(words[i + 1].word);
      said = `${TENS.indexOf(word) + 2}${pair ? unit : '0'}`;
      if (pair) i += 1;
    } else if (REPEATS[word]) {
      times = REPEATS[word];
      from = start;
      continue;
    }
    if (said) out.push({ digits: said.repeat(times), start: from ?? start, end: words[i].end });
    times = 1;
    from = null;
  }
  return out;
}

export const digitsHeard = (text) => numbersSaid(text).map((n) => n.digits).join('');

// ---------- long numbers are hidden from Claude ----------

// A mobile, Aadhaar, voter or passport number does not need to be read by Claude: Claude
// only has to say whose it is. So before a stretch is sent, every run of digits this long
// or longer is swapped for a marker such as "<number 1: 10 digits>", and the reply's markers
// are swapped back here. Shorter numbers (ages, years, counts) are left for Claude to read.
// A number said in words this code does not know is not hidden, and goes as it was heard.
export const HIDE_FROM = 6;
const MARKER = /<number (\d+): \d+ digits>/g;

export function numberHider() {
  const hidden = []; // { digits, said } for each marker, in order
  // Digits said one after another, with only spaces, commas, hyphens or a pause ("...") between, are one number.
  const hide = (text) => {
    const source = String(text ?? '');
    const runs = [];
    for (const n of numbersSaid(source)) {
      const last = runs.at(-1);
      if (last && /^(?:[\s,-]|\.{2,}|…)*$/.test(source.slice(last.end, n.start))) Object.assign(last, { digits: last.digits + n.digits, end: n.end });
      else runs.push({ ...n });
    }
    let out = '';
    let at = 0;
    for (const run of runs.filter((r) => r.digits.length >= HIDE_FROM)) {
      let i = hidden.findIndex((h) => h.digits === run.digits);
      if (i < 0) i = hidden.push({ digits: run.digits, said: source.slice(run.start, run.end) }) - 1;
      out += `${source.slice(at, run.start)}<number ${i + 1}: ${run.digits.length} digits>`;
      at = run.end;
    }
    return out + source.slice(at);
  };
  // `as` is "digits" for an answer on the sheet, or "said" for the words as they were heard.
  const restore = (text, as = 'digits') => String(text ?? '').replace(MARKER, (marker, n) => hidden[n - 1]?.[as] ?? marker);
  return { hide, restore, count: () => hidden.length };
}
export const hasMarker = (text) => new RegExp(MARKER.source).test(String(text ?? ''));

// Whether a number on the sheet can be found in what was heard. A value with fewer than
// four digits in it ("none", "not stated") has nothing to check.
export function numberWasHeard(value, heard) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length < 4 || digitsHeard(heard).includes(digits);
}

// Every answer comes with the family's own words for it. Code looks for those words in
// what was heard: the same letters in the same order, whatever the punctuation, capitals
// or voice labels around them. Two pieces from different places are joined with "...".
// An answer whose words cannot be found is shown red.
const quoteText = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/\[(?:enumerator|family)[^\]]*\]/g, ' ').replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();
export function quoteFound(quote, heard) {
  const all = ` ${quoteText(heard)} `;
  const pieces = String(quote ?? '').split(/\.\.\.|…/).map(quoteText).filter(Boolean);
  return pieces.length > 0 && pieces.every((piece) => all.includes(` ${piece} `)); // whole words only
}

// An Aadhaar number has a check digit (Verhoeff), and never starts with 0 or 1. A misheard
// digit or two swapped neighbours always breaks the check, so such a number goes red. This
// only marks the number for checking; it never changes a digit. A masked number, or one
// with fewer than four digits ("none"), has nothing to check.
const VD = ['0123456789', '1234067895', '2340178956', '3401289567', '4012395678', '5987604321', '6598710432', '7659821043', '8765932104', '9876543210'];
const VP = ['0123456789', '1576283094', '5803796142', '8916043527', '9453126870', '4286573901', '2793806415', '7046913258'];
export function aadhaarLooksWrong(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 4 || /^XXXX/.test(String(value))) return false;
  if (digits.length !== 12 || /^[01]/.test(digits)) return true;
  let c = 0;
  [...digits].reverse().forEach((d, i) => { c = Number(VD[c][Number(VP[i % 8][Number(d)])]); });
  return c !== 0;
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

// The extraction and consistency checks share person.review. The learned check keeps
// its own result so that either warning can come off independently.
export const hasBaselineReview = (person, key) => Boolean(person.review?.includes(key));
export const isConfirmed = (person, key) => filled(person[key]) && person.confirmed?.[key] === person[key];
export const scoredRiskOf = (person, key) => {
  const score = person.risky?.[key];
  return score?.value === person[key] ? score : undefined;
};
export const needsReview = (person, key) => hasBaselineReview(person, key)
  || Boolean(scoredRiskOf(person, key)?.fact && !isConfirmed(person, key));

export function reviewKeys(person) {
  const keys = new Set(person.review);
  for (const key of Object.keys(person.risky || {})) if (needsReview(person, key)) keys.add(key);
  return [...keys];
}

export function setReview(person, key, on) {
  const rest = (person.review || []).filter((k) => k !== key);
  if (on) rest.push(key);
  if (rest.length) person.review = rest;
  else delete person.review;
}

// A confirmation clears the current review and suppresses model warnings for this value.
export function confirmValue(person, key) {
  if (filled(person[key])) person.confirmed = { ...person.confirmed, [key]: person[key] };
  setReview(person, key, false);
}

export function forgetReviewState(person, key) {
  for (const property of ['confirmed', 'risky']) {
    if (!Object.hasOwn(person[property] || {}, key)) continue;
    const rest = { ...person[property] };
    delete rest[key];
    if (Object.keys(rest).length) person[property] = rest;
    else delete person[property];
  }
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
  const head = ['House no.', 'Building no.', 'Block', 'Status', ...FIELDS.map((f) => `Q${f.q} ${f.label}`), 'Agreed to recording', 'Approved', 'To check'];
  // Whether the family agreed to the phone listening, and when they were asked.
  const agreed = (h) => (h.consent ? `${h.consent.given ? 'yes' : 'no'}, ${h.consent.at}` : '');
  // A surname suggested from the head's name is written with the name, and listed to check.
  const toCheck = (p) => [...FIELDS.filter((f) => needsReview(p, f.key)).map((f) => f.label), ...(surnameFor(p) ? ['Name: surname suggested from the head'] : [])].join('; ');
  const answer = (p, key) => (key === 'aadhaar' ? maskAadhaar(p[key]) : key === 'name' && surnameFor(p) ? `${p.name} ${surnameFor(p)}` : p[key]);
  const rows = households.flatMap((h) => h.persons.map((p) => [h.house, h.building, h.block, h.status, ...FIELDS.map((f) => answer(p, f.key)), agreed(h), p.approved ? 'yes' : 'no', toCheck(p)]));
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
  const quotes = {}; // for each person, the family's words behind each answer this changed
  const checks = {}; // and what the server's checks found for it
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
      // An answer the enumerator cleared by hand is filled again only from words found in what
      // was heard, whichever way its person was found. Once it is, it is an answer like any other.
      const cleared = Boolean(target.cleared?.includes(key));
      if (cleared && !u.checks?.[key]?.quoted) continue;
      const value = String(u[key]).trim();
      // `unsure` names the answers in this update that need checking. An answer said
      // again without doubt is no longer in question.
      const same = target[key] === value;
      const doubted = Boolean(u.unsure?.includes(key));
      if (same && doubted === hasBaselineReview(target, key)) continue;
      if (!same) forgetReviewState(target, key);
      target[key] = value;
      if (cleared) target.cleared = target.cleared.filter((k) => k !== key);
      if (cleared && !target.cleared.length) delete target.cleared;
      setReview(target, key, doubted);
      setShown(target, key, u.lang, u.shown?.[key]);
      (changed[target.id] ||= []).push(key);
      if (u.quotes?.[key]) (quotes[target.id] ||= {})[key] = u.quotes[key];
      if (u.checks?.[key]) (checks[target.id] ||= {})[key] = u.checks[key];
    }
  }
  return { persons: next, changed, quotes, checks };
}

// An approval covers the answers the enumerator saw. A member whose answers or red marks
// have changed since, from new talk or from a family link, needs approving again.
export function keepApprovals(before, after) {
  const answers = (p) => JSON.stringify([KEYS.map((key) => p[key] ?? ''), reviewKeys(p).sort()]);
  const seen = new Map(before.map((p) => [p.id, answers(p)]));
  for (const p of after) if (p.approved && seen.get(p.id) !== answers(p)) delete p.approved;
  return after;
}

const SAME_SURNAME = ['wife', 'husband', 'son', 'daughter', 'daughter-in-law', 'father', 'mother', 'brother'];
// Last words that usually end a first name rather than give a family name: "Harish Chandra", "Kamla Devi".
const NOT_SURNAMES = ['kumar', 'kumari', 'devi', 'chandra', 'chand', 'prasad', 'lal', 'nath', 'bai', 'begum', 'khatun', 'rani',
  'कुमार', 'कुमारी', 'देवी', 'चंद्र', 'चन्द्र', 'चंद', 'चन्द', 'प्रसाद', 'लाल', 'नाथ', 'बाई', 'बेगम', 'खातून', 'रानी'];

// The scripts names on the sheet are written in. A name and a surname from two of them, or
// from one not listed, are never put together.
const SCRIPTS = ['Latin', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Arabic', 'Ol_Chiki', 'Meetei_Mayek']
  .map((script) => new RegExp(`\\p{Script=${script}}`, 'u'));
const scriptOf = (name) => SCRIPTS.findIndex((script) => script.test(name));

// The surname suggested for a member's name (linkFamily), as a reader of `lang` would see it
// beside the name, or null when there is none to show. The stored name never has it, and a
// name shown in the screen's own script never gets a surname from another script.
export function surnameFor(person, lang) {
  const surname = person.linked?.surname;
  if (!surname || surname.name !== person.name) return null;
  const own = person.shown?.[lang]?.name;
  if (!own) return surname.value;
  const theirs = surname.shown?.[lang];
  return theirs && scriptOf(own) >= 0 && scriptOf(own) === scriptOf(theirs) ? theirs : null;
}

// Family links the family never says out loud: the head's wife is married to the head,
// the head's children have the head and the wife as parents. Only empty answers are filled,
// and nothing heard is ever overwritten. A spouse link is green unless the name it copies is
// red; a parent link is red (step-children, a second marriage). `person.linked` remembers
// what was filled this way, so it follows the name if the name is corrected later, and stops
// once the enumerator has checked it or something else was written.
export function linkFamily(persons) {
  const next = persons.map((p) => ({ ...p }));
  for (const p of next) {
    for (const [key, value] of Object.entries(p.linked || {})) {
      const checked = value.red && !hasBaselineReview(p, key);
      if (p[key] !== value.value || checked) continue;
      delete p[key];
      if (value.red) setReview(p, key, false);
    }
    delete p.linked;
  }
  const relation = (p) => String(p.relation || '').trim().toLowerCase();
  const one = (list) => (list.length === 1 ? list[0] : null);
  const of = (r) => next.filter((p) => relation(p) === r);
  const nameOf = (p) => (p && filled(p.name) && !/^[([]|not stated|unknown/i.test(p.name.trim()) ? p.name : null);
  const link = (p, key, value, red) => {
    if (!p || filled(p[key]) || !filled(value)) return;
    p[key] = value;
    if (red) setReview(p, key, true);
    p.linked = { ...p.linked, [key]: { value, red } };
  };
  const head = one(of('head'));
  if (!head) return next;
  const spouse = one(next.filter((p) => ['wife', 'husband'].includes(relation(p))));
  if (spouse) {
    link(spouse, 'marital_status', 'currently married', false);
    link(head, 'marital_status', 'currently married', false);
    link(spouse, 'spouse_name', nameOf(head), hasBaselineReview(head, 'name'));
    link(head, 'spouse_name', nameOf(spouse), hasBaselineReview(spouse, 'name'));
  }
  const father = [head, spouse].find((p) => p?.sex === 'male');
  const mother = [head, spouse].find((p) => p?.sex === 'female');
  for (const child of next.filter((p) => ['son', 'daughter'].includes(relation(p)))) {
    link(child, 'father_name', nameOf(father), true);
    link(child, 'mother_name', nameOf(mother), true);
  }
  link(head, 'mother_name', nameOf(one(of('mother'))), true);
  link(head, 'father_name', nameOf(one(of('father'))), true);
  // One daughter-in-law and one son who may be married: a couple, and the grandchildren's parents.
  const wife = one(of('daughter-in-law'));
  const son = wife && one(of('son').filter((s) => s.marital_status !== 'never married' && (!filled(s.spouse_name) || s.spouse_name === wife.name)));
  if (son) {
    link(wife, 'spouse_name', nameOf(son), true);
    link(son, 'spouse_name', nameOf(wife), true);
    for (const child of next.filter((p) => ['grandson', 'granddaughter'].includes(relation(p)))) {
      link(child, 'father_name', nameOf(son), true);
      link(child, 'mother_name', nameOf(wife), true);
    }
  }
  // A member who gave only a first name, and whose relation to the head usually shares the
  // head's surname, is shown with the last word of the head's name, marked as a suggestion.
  // The stored name never changes, so finding people, voices, links and checks all use the name
  // as heard. Any doubt about the names or the relation, a parent or spouse with another
  // surname, or a name the enumerator typed or kept, and nothing is suggested.
  const lastOf = (name) => {
    const words = String(name).trim().split(/\s+/);
    return words.length > 1 ? words.at(-1) : null;
  };
  const surname = nameOf(head) && !needsReview(head, 'name') && !needsReview(head, 'relation') && lastOf(head.name);
  if (!surname || NOT_SURNAMES.includes(surname.toLowerCase())) return next;
  const otherSurname = (name) => Boolean(nameOf({ name }) && lastOf(name)) && lastOf(name).toLowerCase() !== surname.toLowerCase();
  for (const p of next) {
    const kin = SAME_SURNAME.includes(relation(p)) || (relation(p) === 'sister' && p.marital_status === 'never married');
    if (!kin || !nameOf(p) || lastOf(p.name) || scriptOf(p.name) < 0 || scriptOf(p.name) !== scriptOf(surname) || isConfirmed(p, 'name')) continue;
    if (needsReview(p, 'name') || needsReview(p, 'relation') || [p.father_name, p.mother_name, p.spouse_name].some(otherSurname)) continue;
    // The surname as the screen shows the head's name in each language.
    const shown = Object.fromEntries(Object.entries(head.shown || {}).filter(([, f]) => f.name && lastOf(f.name)).map(([code, f]) => [code, lastOf(f.name)]));
    p.linked = { ...p.linked, surname: { value: surname, name: p.name, shown } };
  }
  return next;
}

// ---------- do the answers agree with each other? ----------
//
// Census software calls these edit checks. Each rule compares answers that are already on
// the sheet, within one person or between two members, and names the answer to look at
// again. A rule speaks only when both answers are there and can be read, so an empty or
// vague answer never sets one off. Nothing is changed: the answer turns red with the
// reason, and the enumerator settles it with the family.

const FEMALE_RELATIONS = ['wife', 'mother', 'daughter', 'sister', 'daughter-in-law', 'granddaughter', 'grandmother', 'mother-in-law', 'sister-in-law', 'niece', 'aunt'];
const MALE_RELATIONS = ['husband', 'father', 'son', 'brother', 'son-in-law', 'grandson', 'grandfather', 'father-in-law', 'brother-in-law', 'nephew', 'uncle'];
const OLDEST = 120;          // nobody on record has lived much longer
const MARRIED_FROM = 10;     // a married child younger than this is far more likely a misheard age
const PARENT_GAP = 12;       // a parent is at least this much older than their child
const WORK_FROM = 5;         // the census counts work from this age
const SCHOOL_HEADSTART = 3;  // class N passed at an age below N + 3 does not happen
const DEGREE_FROM = 17;
const LICENCE_FROM = 16;

const whole = (v) => (/^\d{1,3}$/.test(String(v ?? '').trim()) ? Number(v) : null);
const given = (v) => filled(v) && !/^(none|no|not stated|unknown)$/i.test(String(v).trim());
const lower = (v) => String(v ?? '').trim().toLowerCase();
// "2 sons, 1 daughter" is 3 children and "none" is 0. Anything that cannot be read for sure is left alone.
function childCount(v) {
  const text = lower(v);
  if (!text) return null;
  if (/^(none|no|nil|zero|0)$/.test(text)) return 0;
  if (/^\d{1,2}$/.test(text)) return Number(text);
  const parts = [...text.matchAll(/(\d{1,2})\s*(sons?|daughters?|boys?|girls?|child(ren)?)/g)];
  const numbers = text.match(/\d+/g) || [];
  return parts.length && parts.length === numbers.length ? parts.reduce((sum, part) => sum + Number(part[1]), 0) : null;
}
// The class passed, from "Class 9 (studying in Class 10)". What is in brackets is being studied, not passed.
const passed = (v) => String(v ?? '').split('(')[0];
const classPassed = (v) => { const found = passed(v).match(/\bclass\s*(\d{1,2})\b/i); return found ? Number(found[1]) : null; };
const hasDegree = (v) => /\b(graduate|post-?graduate|degree|diploma|ph\.?d|mbbs|b\.?\s?(a|sc|com|tech|e|ed)|m\.?\s?(a|sc|com|tech|ba|ed))\b/i.test(passed(v));
function yearsLived(v, year) {
  const text = lower(v);
  if (/^\d{1,3}$/.test(text)) return Number(text);
  const years = text.match(/^(\d{1,3})\s*(years?|yrs?|saal|sal)\b/);
  if (years) return Number(years[1]);
  const since = text.match(/^(since\s*)?((19|20)\d\d)$/);
  return since ? year - Number(since[2]) : null;
}
const yearBorn = (v) => { const found = String(v ?? '').match(/\b((18|19|20)\d\d)\b/); return found ? Number(found[1]) : null; };

// Every answer that does not agree with another one: { id, key, rule, args, sig }.
// `rule` names the reason (the screen has a sentence for each, "c.<rule>"), `args` fills
// its blanks, and `sig` is the answers it was worked out from, so the same finding can be
// told from a new one. `today` is only used to turn a year into an age.
export function crossChecks(persons, today = new Date()) {
  const found = [];
  const year = today.getFullYear();
  const flag = (person, key, rule, args, ...from) => found.push({ id: person.id, key, rule, args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)])), sig: JSON.stringify(from) });
  const named = (p) => filled(p.name) && !/^[([]/.test(p.name.trim());
  const called = (name) => { const hits = persons.filter((p) => named(p) && lower(p.name) === lower(name)); return hits.length === 1 ? hits[0] : null; };
  const title = (p) => p.name || '?';

  for (const p of persons) {
    const age = whole(p.age);
    const relation = lower(p.relation);

    if (age !== null && age > OLDEST) flag(p, 'age', 'ageHigh', { age }, age);
    const marriedAt = whole(p.age_at_marriage);
    if (age !== null && marriedAt !== null && marriedAt > age) flag(p, 'age_at_marriage', 'marriedLater', { at: marriedAt, age }, marriedAt, age);
    if (age !== null && age < MARRIED_FROM && filled(p.marital_status) && p.marital_status !== 'never married') flag(p, 'marital_status', 'marriedChild', { age }, p.marital_status, age);
    if (p.marital_status === 'never married' && (['wife', 'husband'].includes(relation) || given(p.spouse_name))) flag(p, 'marital_status', 'spouseButSingle', {}, relation, p.spouse_name || '');

    const wrongSex = (FEMALE_RELATIONS.includes(relation) && p.sex === 'male') || (MALE_RELATIONS.includes(relation) && p.sex === 'female');
    if (wrongSex) flag(p, 'sex', 'sexRelation', {}, relation, p.sex);

    // A parent who is on the sheet, found by the name given as father or mother.
    for (const key of ['father_name', 'mother_name']) {
      const parent = given(p[key]) && called(p[key]);
      const parentAge = parent && parent !== p ? whole(parent.age) : null;
      if (age !== null && parentAge !== null && parentAge - age < PARENT_GAP) flag(p, 'age', 'parentGap', { parent: title(parent), parentAge, age, gap: PARENT_GAP }, key, parent.id, parentAge, age);
    }

    const born = childCount(p.children_born);
    const living = childCount(p.children_surviving);
    const lastYear = childCount(p.children_last_year);
    if (born !== null && living !== null && living > born) flag(p, 'children_surviving', 'moreLiving', { living, born }, living, born);
    if (born !== null && lastYear !== null && lastYear > born) flag(p, 'children_last_year', 'moreLastYear', { lastYear, born }, lastYear, born);

    const lived = yearsLived(p.years_here, year);
    if (age !== null && lived !== null && lived > age) flag(p, 'years_here', 'livedLonger', { years: lived, age }, lived, age);
    const bornIn = yearBorn(p.dob);
    if (age !== null && bornIn !== null && Math.abs(year - bornIn - age) > 1) flag(p, 'dob', 'birthYear', { year: bornIn, age }, bornIn, age);

    const level = classPassed(p.education_level);
    if (age !== null && level !== null && age < level + SCHOOL_HEADSTART) flag(p, 'education_level', 'classTooHigh', { level, age }, level, age);
    else if (age !== null && age < DEGREE_FROM && hasDegree(p.education_level)) flag(p, 'education_level', 'degreeYoung', { age }, lower(p.education_level), age);
    if (p.literate === 'no' && ((level !== null && level >= 5) || hasDegree(p.education_level))) flag(p, 'literate', 'schooledNotLiterate', {}, lower(p.education_level));

    if (age !== null && age < WORK_FROM && filled(p.work_status) && p.work_status !== 'non-worker') flag(p, 'work_status', 'workerChild', { age }, p.work_status, age);
    if (age !== null && age < 18 && given(p.voter_id)) flag(p, 'voter_id', 'voterYoung', { age }, age);
    if (age !== null && age < LICENCE_FROM && p.driving_licence === 'yes') flag(p, 'driving_licence', 'licenceYoung', { age }, age);
  }

  const heads = persons.filter((p) => lower(p.relation) === 'head');
  if (heads.length > 1) for (const p of heads) flag(p, 'relation', 'twoHeads', { n: heads.length }, heads.map((h) => h.id));
  // One document cannot belong to two people. A shared mobile number is normal, so it is not checked.
  for (const key of ['aadhaar', 'voter_id', 'passport']) {
    const plain = (v) => String(v).replace(/[\s-]/g, '').toLowerCase();
    for (const p of persons) {
      const other = given(p[key]) && plain(p[key]).length >= 6 && persons.find((o) => o !== p && given(o[key]) && plain(o[key]) === plain(p[key]));
      if (other) flag(p, key, 'sameDocument', { other: title(other) }, key, plain(p[key]), [p.id, other.id].sort());
    }
  }
  return found;
}

// Puts the findings on the sheet as red answers, and takes them off again when the answers
// agree. `person.clash` remembers why each one is red. An answer the enumerator has checked
// ("It is correct"), or the family has said again, stays checked for as long as the answers
// it was worked out from stay the same. A red mark the app had already put there for its
// own doubt is never cleared here.
export function markClashes(persons, today = new Date()) {
  const next = persons.map((p) => ({ ...p }));
  const found = crossChecks(next, today);
  for (const p of next) {
    for (const key of Object.keys(p.confirmed || {})) if (!isConfirmed(p, key)) forgetReviewState(p, key);
    const mine = found.filter((f) => f.id === p.id);
    const clash = {};
    for (const [key, was] of Object.entries(p.clash || {})) {
      const still = mine.find((f) => f.key === key && f.rule === was.rule && f.sig === was.sig);
      if (still) clash[key] = { ...was, ok: was.ok || !hasBaselineReview(p, key) };
      // The answers agree now. If the red answer itself was said again, its own doubt already stands.
      else if (was.added && !was.ok && p[key] === was.value) setReview(p, key, false);
    }
    for (const f of mine) {
      if (clash[f.key]) continue; // one reason an answer is enough
      clash[f.key] = { rule: f.rule, args: f.args, sig: f.sig, value: p[f.key], added: !hasBaselineReview(p, f.key) };
      setReview(p, f.key, true);
    }
    if (Object.keys(clash).length) p.clash = clash;
    else delete p.clash;
  }
  return next;
}

// Why an answer is red for not agreeing with another, as { rule, args }, or null.
export const clashOf = (person, key) => (hasBaselineReview(person, key) && person.clash?.[key] && !person.clash[key].ok ? person.clash[key] : null);

// Spoken to the family in Hindi so they can confirm who was counted.
export function readback(persons) {
  // A misheard mobile number has no check digit, so the family hearing it read out is the only check.
  // Digits are spoken one by one, in groups of 5 ("9 8 7 6 5, 4 3 2 1 0").
  const digits = (v) => String(v).replace(/\D/g, '').replace(/(\d{5})(?=\d)/g, '$1,').split('').join(' ').replace(/ ,/g, ',');
  const parts = persons.map((p) => [p.name, filled(p.age) && `${p.age} साल`, p.relation, filled(p.mobile) && `मोबाइल ${digits(p.mobile)}`].filter(Boolean).join(', '));
  return `कुल ${persons.length} लोग। ${parts.join('। ')}। क्या यह सब सही है, और कोई छूटा तो नहीं?`;
}

// The share link carries the whole sheet inside the URL fragment, which
// browsers never send to a server. It is compressed so that a family's 40
// answers still fit in one QR code.
async function through(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function encodeShare(persons) {
  const rows = persons.map((p) => [...KEYS.map((k) => (k === 'aadhaar' ? maskAadhaar(p[k]) : p[k] ?? '')), reviewKeys(p), p.shown || 0, (surnameFor(p) && p.linked.surname) || 0]); // the answers to check, what was written for the screen, and a suggested surname travel with the sheet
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
    if (row[KEYS.length + 2]) person.linked = { surname: row[KEYS.length + 2] };
    return person;
  });
}
