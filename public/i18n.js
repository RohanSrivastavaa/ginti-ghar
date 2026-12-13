// Every piece of text the app shows, and the language switch.
// English lives here. Each other language is one file in lang/, loaded when
// chosen. Hindi and Punjabi were written by hand; the rest were produced with
// Sarvam's translation service (scripts/translate.mjs) and have not been checked
// by a native speaker.
import { FIELDS, SECTIONS, ENUMS } from './schema.js';

// The 22 Indian languages Sarvam's speech and translation models cover, plus
// English: [code, name in its own script, name in English].
export const LANGS = [
  ['en', 'English', 'English'],
  ['hi', 'हिन्दी', 'Hindi'],
  ['pa', 'ਪੰਜਾਬੀ', 'Punjabi'],
  ['bn', 'বাংলা', 'Bengali'],
  ['mr', 'मराठी', 'Marathi'],
  ['te', 'తెలుగు', 'Telugu'],
  ['ta', 'தமிழ்', 'Tamil'],
  ['gu', 'ગુજરાતી', 'Gujarati'],
  ['ur', 'اردو', 'Urdu'],
  ['kn', 'ಕನ್ನಡ', 'Kannada'],
  ['od', 'ଓଡ଼ିଆ', 'Odia'],
  ['ml', 'മലയാളം', 'Malayalam'],
  ['as', 'অসমীয়া', 'Assamese'],
  ['mai', 'मैथिली', 'Maithili'],
  ['ne', 'नेपाली', 'Nepali'],
  ['sa', 'संस्कृतम्', 'Sanskrit'],
  ['kok', 'कोंकणी', 'Konkani'],
  ['doi', 'डोगरी', 'Dogri'],
  ['sd', 'सिन्धी', 'Sindhi'],
  ['ks', 'کٲشُر', 'Kashmiri'],
  ['mni', 'ꯃꯩꯇꯩꯂꯣꯟ', 'Manipuri'],
  ['brx', 'बड़ो', 'Bodo'],
  ['sat', 'ᱥᱟᱱᱛᱟᱲᱤ', 'Santali'],
];

const UI = {
  tagline: 'Talk with the family. The census sheet fills itself.',
  s1t: 'Talk',
  s1: 'The phone listens while the enumerator and the family talk the way they normally would.',
  s2t: 'To ask',
  s2: 'It lists only what is still missing, as questions ready to read out.',
  s3t: 'Sheet',
  s3: 'Check it, read it back to the family, and finish with a printable sheet and a code.',

  loginBtn: 'Sign in',
  setupInfo: 'About and setup',
  signOut: 'Sign out',
  language: 'Language',

  introHead: 'First, introduce yourself.',
  introTap: 'Tap the mic and say:',
  introSay: '“I am the enumerator, my name is …, and I will be talking to this family.”',
  readyHead: 'Ready for the next household.',
  readyTap: 'Tap the mic and start talking with the family.',

  typePlaceholder: 'Or type what was said',
  add: 'Add',
  demo1: 'Play a demo visit',
  demoPause: 'Pause the demo visit',
  demoResume: 'Carry on with the demo visit',
  showcase: 'See every check on a sample household',
  guideStart: 'Try it: the phone asks, you answer',
  guideStop: 'Stop the questions',
  guideType: 'You can type your answers in the box below instead.',
  guideDone: 'That is the idea. A real visit carries on like this, and the To ask page lists what the sheet still needs.',

  askTitle: 'Still to ask',
  left: '{n} left',
  askEmpty: 'Once the family starts talking, whatever is still missing shows up here.',
  askDone: 'Nothing left to ask. Read it back to the family, then finish.',
  wholeFamily: 'Whole family',
  askNext: 'Ask next',
  toSheet: 'Review the sheet',

  nobody: 'Nobody added yet.',
  newMember: 'New member',
  years: '{n} years',
  ofCount: '{a} of {b}',
  remove: 'Remove from the sheet',
  removeConfirm: 'Remove {name} from the sheet?',
  digits: '(should be {n} digits, check)',
  readBack: 'Read back to the family',
  finish: 'Finish this household',

  shareTitle: 'Sheet for this household',
  print: 'Print or save as PDF',
  printSchedule: 'Print the census schedule',
  nextHouse: 'Next household',
  qrAlt: 'QR code that opens this sheet on another phone',
  qrTooBig: 'This family is too large to fit in one code. Use print instead.',

  micStart: 'Start listening',
  micIntro: 'Tap and introduce yourself',
  micOn: 'Listening. Tap to pause',
  faint: 'Can’t hear clearly. Bring the phone closer.',
  stageHeard: 'Heard',
  stageUnderstanding: 'Understanding',
  stageFilled: '{n} filled',
  stageNothing: 'Nothing new',
  openTalk: 'Open the conversation, or type',
  answerHeard: 'Heard in this part of the conversation:',
  answerWords: 'The family’s exact words:',
  answerByHand: 'Typed in by hand.',
  answerNoSource: 'No record of where this came from. The conversation is not kept.',
  save: 'Save',
  clear: 'Clear this answer',
  close: 'Close',
  heldNote: 'No connection. Recordings kept on this phone: {n}. The sheet will fill once you are back online.',
  heldFilling: 'Back online. Filling the sheet from the saved recordings: {n} left.',
  heldWaiting: 'Recordings waiting: {n}',
  heldFull: 'Could not keep the recording on this phone.',
  fillAll: 'Fill the sheets from saved recordings',
  check: 'Check',
  toCheck: '{n} to check',
  reviewNote: 'Not sure of this answer. Check it with the family.',
  reviewOk: 'It is correct',
  // How an answer was made, in the answer panel (workingOf in app.js).
  'w.title': 'How this answer was made',
  'w.sent': 'What Claude was given. Long numbers are hidden:',
  'w.quoted': 'The words behind it were found in what was heard',
  'w.sure': 'Claude was sure of it',
  'w.digits': 'Every digit was heard',
  'w.length': 'It has {n} digits',
  'w.checkDigit': 'The Aadhaar check digit adds up',
  'w.clear': 'It was heard clearly',
  'w.agrees': 'It agrees with the other answers',
  'w.linked': 'Filled from the family’s relations, not from words that were said.',
  'w.surname': 'Surname taken from the head of the family, not heard for this person.',
  'w.risk': 'Our model did not find it risky',
  // Why the learned check turned an answer red (markRisky in risk.js): the first line, then the reason.
  'r.risky': 'Our model thinks this answer may be wrong.',
  'r.edu_plain_studying': 'They are still studying, so this may be the class they are in now. The census asks for the class passed.',
  'r.edu_course_year': 'This is a year of a course still being studied. The census asks for the class passed.',
  'r.two_works': 'It names two kinds of work. The census asks for the main work only.',
  'r.one_language': 'Only one other language is written. Ask if they speak any more.',
  'r.name_one_word': 'Only one word of the name is written. Ask for the full name.',
  'r.long_value': 'A long answer like this one is often wrong. Check it with the family.',
  'r.other': 'Answers like this one were often wrong in testing. Check it with the family.',
  // Why an answer is red when it does not agree with another one (crossChecks in schema.js).
  'c.ageHigh': 'An age of {age} is not possible. Ask again.',
  'c.marriedLater': 'Age at marriage ({at}) is more than the age ({age}).',
  'c.marriedChild': 'Married at the age of {age}? Check the age and the marital status.',
  'c.spouseButSingle': 'Marked never married, but there is a husband or wife on the sheet.',
  'c.sexRelation': 'The sex does not agree with the relation to the head.',
  'c.parentGap': '{parent} is {parentAge} and this child is {age}. A parent is at least {gap} years older.',
  'c.moreLiving': 'Children living ({living}) is more than children ever born ({born}).',
  'c.moreLastYear': 'Born in the last year ({lastYear}) is more than children ever born ({born}).',
  'c.livedLonger': 'Has lived here {years} years, but is {age} years old.',
  'c.birthYear': 'Born in {year}, but the age is {age}. One of them is wrong.',
  'c.classTooHigh': 'Class {level} passed at the age of {age} is too early.',
  'c.degreeYoung': 'A degree or diploma at the age of {age} is too early.',
  'c.schooledNotLiterate': 'Cannot read and write, but has passed a class or degree.',
  'c.workerChild': 'A worker at the age of {age}? The census counts work from age 5.',
  'c.voterYoung': 'A voter ID at the age of {age}? It is given from 18.',
  'c.licenceYoung': 'A driving licence at the age of {age}? It is given from 16.',
  'c.twoHeads': 'There are {n} heads on this sheet. A household has one.',
  'c.sameDocument': 'The same number is on {other}’s sheet too.',
  skip: 'Next question',

  consentTitle: 'Ask the family first',
  consentSay: '“This phone will listen to our conversation to fill the census form. Is that all right?”',
  consentYes: 'They agree: start listening',
  consentNo: 'They do not agree',
  consentDeclined: 'The family did not agree, so the phone is not listening. Type the answers in the box instead.',
  consentAt: 'The family agreed to the phone listening: {time}',
  approve: 'Approve {name}',
  approved: 'Approved',
  unapprove: 'Change these answers',
  approveCheck: 'Check the red answers first: {n} left.',
  approveFirst: 'Approve every member before finishing: {n} left.',
  heardOffline: 'Heard offline',

  filled: '{a} of {b} filled',
  voiceKnown: 'voice known',
  enumerator: 'Enumerator',
  family: 'Family',
  noted: 'Enumerator noted: {name}. Now talk with the family.',
  hide: 'Tap to hide.',

  tabHomes: 'Homes',
  homesTitle: 'Households',
  homesCount: 'Households {a} · People {b}',
  newHouse: 'New household',
  homesEmpty: 'No households saved yet. Start one from the Talk page.',
  houseNo: 'House no.',
  buildingNo: 'Building no.',
  blockNo: 'Block',
  houseLabel: 'House {n}',
  houseTitle: 'Which house is this?',
  later: 'Later',
  noHead: 'No head of family yet',
  peopleFilled: 'People {a} · {b} of {c} filled',
  pending: 'Pending',
  entered: 'Entered in official app',
  deleteHouse: 'Delete',
  deleteHouseConfirm: 'Delete this household from this phone?',
  exportAll: 'Export all as a spreadsheet',
  deleteAll: 'Delete everything on this phone',
  deleteAllConfirm: 'Delete all {n} saved households from this phone? This cannot be undone.',

  tabTalk: 'Talk',
  tabAsk: 'To ask',

  micDenied: 'Could not use the microphone. Allow microphone access and try again.',
  micProblem: 'Microphone problem: {error}',
  micLost: 'The microphone stopped, so the phone is not listening. Tap the mic to carry on.',
  micTapAgain: 'The phone could not start listening. Tap the mic again.',
  typeNumber: 'Type the age as a number, such as 30.',
  clipLeftOut: 'Part of the conversation could not be turned into text in time and was left out.',
  liveStopped: 'Live words stopped. The words now come after each pause, as usual, and nothing said is lost.',
  noServer: 'Could not reach the server.',
  slowNet: 'The connection is slow. Still working on it.',
  badLink: 'This shared link is damaged. Ask for the code again.',

  noClaude: 'Claude key not set: play the demo visit to see the flow. Add ANTHROPIC_API_KEY to fill the sheet from live speech.',
  noSarvamToo: ' Sarvam key not set: using the browser’s own speech recognition.',
  noSarvam: 'Sarvam key not set: using the browser’s own speech recognition, which is weaker on mixed languages.',
  noClaudeTyped: 'Claude key not set, so the app can write down what it hears but cannot fill the sheet. Play the demo visit to see the flow.',
  localSpeech: 'Sarvam key not set: speech is turned into text on this server by an open model, in Hindi.',
  limitSarvamLocal: 'Today’s limit for the speech service on this link has been reached: speech is turned into text on this server by an open model, in Hindi only.',
  limitClaude: 'Today’s limit for live use of this link has been reached. Play the demo visit to see the flow.',
  limitSarvam: 'Today’s limit for the speech service on this link has been reached: using the browser’s own speech recognition.',
  limitSpeechNow: 'Today’s limit for the speech service on this link has been reached. Tap the mic to carry on with the browser’s own speech recognition.',
  noSpeech: 'Sarvam key not set, and this browser has no built-in speech recognition. Type in the box, or open the app in Chrome.',
};

// These are for whoever sets the app up, so they stay in English in every language.
export const ENGLISH_ONLY = ['noClaude', 'noSarvamToo', 'noSarvam', 'noClaudeTyped', 'noSpeech', 'limitClaude', 'limitSarvam', 'limitSpeechNow', 'localSpeech', 'limitSarvamLocal'];

// Each field as a question the enumerator can read out. Our own wording, not the official schedule's.
const QUESTIONS = {
  name: 'What is the full name?',
  relation: 'What is the relation to the head of the household?',
  sex: 'Male, female or other?',
  age: 'What is the age?',
  dob: 'What is the date of birth?',
  marital_status: 'Ever married? Currently married, widowed, separated or divorced?',
  age_at_marriage: 'What was the age at marriage?',
  spouse_name: 'What is the name of the husband or wife?',
  nationality: 'What is the nationality? Indian?',
  religion: 'What is the religion?',
  sc_st: 'Scheduled Caste or Scheduled Tribe?',
  caste: 'What is the caste?',
  father_name: 'What is the father’s name?',
  mother_name: 'What is the mother’s name?',
  disability: 'Any disability?',
  mother_tongue: 'What is the mother tongue?',
  other_languages: 'Which other languages are known?',
  literate: 'Can read and write?',
  digital_literate: 'Can use a mobile phone or the internet?',
  attending: 'Going to school or college now, went before, or never went?',
  education_level: 'What is the highest level studied?',
  education_stream: 'Which subject was studied?',
  work_status: 'Worked in the last one year? For how many months?',
  work_category: 'Farming, farm labour, household industry, or other work?',
  occupation: 'What work is done?',
  industry: 'Which trade or service is that work in?',
  worker_class: 'An employee, working on own account, or an employer?',
  non_work_activity: 'When not working, then what? Study, housework, pension?',
  seeking_work: 'Looking for work? Full-time or part-time?',
  work_travel: 'How far is the place of work, and how long does it take?',
  work_travel_mode: 'How is the travel to work? On foot, cycle, motorbike, bus?',
  birthplace: 'Where was the birth? Village or town, and district?',
  last_residence: 'Where was the home before this, or always here?',
  last_residence_type: 'Was that place a village or a town?',
  migration_reason: 'Why the move here? Work, study, marriage?',
  years_here: 'How many years living here?',
  permanent_address: 'Is the permanent address this one, or another?',
  children_surviving: 'How many children are living? How many sons, how many daughters?',
  children_born: 'How many children were born in all? How many sons, how many daughters?',
  children_last_year: 'Any child born in the last one year?',
  covid_vaccine: 'Had the COVID vaccine? In India or abroad?',
  bank_accounts: 'How many bank accounts? Only the count, not the numbers.',
  mobile: 'What is the mobile number?',
  aadhaar: 'What is the Aadhaar number?',
  voter_id: 'What is the voter ID number?',
  passport: 'Is there an Indian passport? What is the number?',
  driving_licence: 'Is there a driving licence?',
};

// One flat list: screen text, then "f.<field>" labels, "q.<field>" questions and "s.<n>" section titles.
export const EN = {
  ...UI,
  ...Object.fromEntries(FIELDS.map((field) => [`f.${field.key}`, field.label])),
  ...Object.fromEntries(Object.values(ENUMS).flat().map((option) => [`o.${option}`, option])), // "o.<option>": a fixed answer, as shown
  ...Object.fromEntries(FIELDS.map((field) => [`q.${field.key}`, QUESTIONS[field.key]])),
  ...Object.fromEntries(SECTIONS.map((section) => [`s.${section.from}`, section.title])),
};

let code = 'en';
let words = EN;

export const language = () => code;

export function savedLanguage() {
  try {
    return localStorage.getItem('language');
  } catch {
    return null;
  }
}

let picked = 0; // goes up with each language asked for: only the latest one is put on screen

// Loads the language and remembers the choice. Falls back to English if its file cannot be read.
export async function setLanguage(next) {
  const mine = (picked += 1);
  let loaded = EN;
  if (next !== 'en') {
    try {
      const reply = await fetch(`lang/${next}.json`);
      if (!reply.ok) throw new Error('missing');
      loaded = await reply.json();
    } catch {
      next = 'en';
    }
  }
  if (mine !== picked) return; // another language was picked while this one loaded, and it wins even if it came first
  code = next;
  words = loaded;
  try {
    localStorage.setItem('language', code);
  } catch { /* the choice just will not be remembered */ }
}

// Text for a key in the chosen language, with {name}-style blanks filled in.
export function t(key, blanks = {}) {
  let text = words[key] ?? EN[key] ?? key;
  for (const [name, value] of Object.entries(blanks)) text = text.replaceAll(`{${name}}`, value);
  return text;
}

// Urdu and Kashmiri come in a right-to-left script.
export const rightToLeft = () => /[؀-ۿ]/.test(t('tabTalk'));
