// The demo visit in Kannada, for a Kannada screen. It has the same shape as demo.js: one
// enumerator and a family in Bengaluru, 20 lines of Kannada with English mixed in, the way
// people in Bengaluru talk. Line 1 is demo-audio-kn/01.mp3 and so on; the voices are
// computer voices, made by scripts/voice-demo-kn.mjs.
// `heard` is written the way speech to text writes Kannada: numbers as digits. The
// recordings say every number in Kannada words, the mobile number one digit at a time.
// The answers are what the language model would return for each line. They were written
// by hand for this visit, not kept from a run with keys set.
// The demo shows each answer as it is said, so a line's answers are split into `steps`:
// `after` is the words of the line that give the answers in `updates`.
// The family is invented and the mobile number is made up. Kavya, the daughter, is at
// college: her mother answers for her.

// The numbers the enumerator would type in for this house.
export const DEMO_HOUSE = { house: '27', building: '3', block: '15' };

const E = 'Enumerator';
const F = 'Family';

// The demo family's answers as a Kannada screen shows them. With keys set, Claude writes
// these for whichever language the screen is in.
const KANNADA = {
  Shivakumar: 'ಶಿವಕುಮಾರ್', Lakshmamma: 'ಲಕ್ಷ್ಮಮ್ಮ', Prashanth: 'ಪ್ರಶಾಂತ್', Kavya: 'ಕಾವ್ಯ',
  head: 'ಕುಟುಂಬದ ಮುಖ್ಯಸ್ಥ', wife: 'ಹೆಂಡತಿ', son: 'ಮಗ', daughter: 'ಮಗಳು',
  'Class 7': '7ನೇ ತರಗತಿ', 'Class 10': '10ನೇ ತರಗತಿ', Graduate: 'ಪದವಿ', 'Class 12 (studying B.Com 2nd year)': '12ನೇ ತರಗತಿ (ಬಿ.ಕಾಂ 2ನೇ ವರ್ಷ ಓದುತ್ತಿದ್ದಾರೆ)',
  'software engineer': 'ಸಾಫ್ಟ್‌ವೇರ್ ಎಂಜಿನಿಯರ್', 'IT company': 'ಐಟಿ ಕಂಪನಿ',
  Kannada: 'ಕನ್ನಡ', 'English, Hindi': 'ಇಂಗ್ಲಿಷ್, ಹಿಂದಿ', Tamil: 'ತಮಿಳು', Indian: 'ಭಾರತೀಯ', none: 'ಇಲ್ಲ',
};
export const demoShown = (update) => Object.fromEntries(Object.entries(update).filter(([, value]) => KANNADA[value]).map(([key, value]) => [key, KANNADA[value]]));

// Everyone in the house, for an answer given for all of them at once.
const all = (fields) => ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id, ...fields }));

export const DEMO = [
  {
    who: E, heard: 'ನಮಸ್ಕಾರ, ನಾನು census ಕಡೆಯಿಂದ ಬಂದಿದೀನಿ. ನನ್ನ ಹೆಸರು ದೀಪಾ ಶೆಟ್ಟಿ. ನಿಮ್ಮ ಮನೆಯವರ ಜೊತೆ ಸ್ವಲ್ಪ ಮಾತಾಡ್ಬೇಕಿತ್ತು.',
    steps: [{ after: 'ದೀಪಾ ಶೆಟ್ಟಿ', enumerator: 'Deepa Shetty' }],
  },
  { who: E, heard: 'ಈ phone ನಮ್ಮ ಮಾತು ಕೇಳಿಸ್ಕೊಂಡು form ತುಂಬುತ್ತೆ. ನೀವು ಆರಾಮಾಗಿ ಮಾತಾಡಿ. ಪರವಾಗಿಲ್ವಾ?' },
  {
    who: F, name: 'Shivakumar', heard: 'ಪರವಾಗಿಲ್ಲ ಮೇಡಂ. ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ, 61 ವರ್ಷ. BMTC ಅಲ್ಲಿ driver ಆಗಿದ್ದೆ, 3 ವರ್ಷದ ಹಿಂದೆ retire ಆದೆ, ಅವತ್ತಿಂದ ಯಾವ ಕೆಲಸಾನೂ ಮಾಡಿಲ್ಲ. pension ಬರುತ್ತೆ. SSLC ಪಾಸ್ ಮಾಡಿದೀನಿ.',
    steps: [
      { after: 'ಶಿವಕುಮಾರ್', updates: [{ id: null, name: 'Shivakumar', sex: 'male' }] },
      { after: 'ಮನೆ ಯಜಮಾನ', updates: [{ id: 'p1', relation: 'head' }] },
      { after: '61 ವರ್ಷ', updates: [{ id: 'p1', age: '61' }] },
      // No work at all in the last year: he retired three years ago and has not worked since.
      { after: 'ಅವತ್ತಿಂದ ಯಾವ ಕೆಲಸಾನೂ ಮಾಡಿಲ್ಲ', updates: [{ id: 'p1', work_status: 'non-worker' }] },
      { after: 'pension ಬರುತ್ತೆ', updates: [{ id: 'p1', non_work_activity: 'pensioner' }] },
      { after: 'SSLC ಪಾಸ್ ಮಾಡಿದೀನಿ', updates: [{ id: 'p1', education_level: 'Class 10', attending: 'attended before', literate: 'yes' }] },
    ],
  },
  {
    who: F, name: 'Lakshmamma', heard: '61 ಅಲ್ಲ ರೀ, 62 ಆಯ್ತು ಹೋದ ತಿಂಗಳು.',
    steps: [{ after: '62 ಆಯ್ತು', updates: [{ id: 'p1', age: '62', unsure: ['age'] }] }],
  },
  {
    who: F, name: 'Shivakumar', heard: 'ಹೌದು ಹೌದು, 62. ಇವಳು ನನ್ನ ಹೆಂಡತಿ ಲಕ್ಷ್ಮಮ್ಮ, 55 ವರ್ಷ.',
    steps: [
      { after: 'ಹೌದು ಹೌದು, 62', updates: [{ id: 'p1', age: '62' }] },
      {
        after: 'ಲಕ್ಷ್ಮಮ್ಮ',
        updates: [
          { id: 'p1', marital_status: 'currently married', spouse_name: 'Lakshmamma' },
          { id: null, name: 'Lakshmamma', relation: 'wife', sex: 'female', marital_status: 'currently married', spouse_name: 'Shivakumar' },
        ],
      },
      { after: '55 ವರ್ಷ', updates: [{ id: 'p2', age: '55' }] },
    ],
  },
  {
    who: F, name: 'Lakshmamma', heard: 'ನಾನು 7ನೇ class ವರೆಗೂ ಓದಿದೀನಿ. ಮನೆ ಕೆಲಸ ನೋಡ್ಕೊಳ್ತೀನಿ, ಹೊರಗಡೆ ಕೆಲಸಕ್ಕೆ ಹೋಗಲ್ಲ.',
    steps: [
      { after: '7ನೇ class ವರೆಗೂ ಓದಿದೀನಿ', updates: [{ id: 'p2', literate: 'yes', attending: 'attended before', education_level: 'Class 7' }] },
      { after: 'ಮನೆ ಕೆಲಸ ನೋಡ್ಕೊಳ್ತೀನಿ', updates: [{ id: 'p2', non_work_activity: 'household duties' }] },
      { after: 'ಕೆಲಸಕ್ಕೆ ಹೋಗಲ್ಲ', updates: [{ id: 'p2', work_status: 'non-worker' }] },
    ],
  },
  { who: E, heard: 'ಮನೇಲಿ ಇನ್ನೂ ಯಾರ್ಯಾರು ಇದಾರೆ?' },
  {
    who: F, name: 'Prashanth', heard: 'ನಾನು ಪ್ರಶಾಂತ್, ಇವರ ಮಗ, 31 ವರ್ಷ. ಒಂದು IT company ಅಲ್ಲಿ software engineer, ವರ್ಷ ಪೂರ್ತಿ ಕೆಲಸ ಇರುತ್ತೆ. BE ಮಾಡಿದೀನಿ. ದಿನಾ metro ಅಲ್ಲಿ office ಗೆ ಹೋಗ್ತೀನಿ.',
    steps: [
      { after: 'ನಾನು ಪ್ರಶಾಂತ್', updates: [{ id: null, name: 'Prashanth', sex: 'male' }] },
      { after: 'ಇವರ ಮಗ', updates: [{ id: 'p3', relation: 'son', father_name: 'Shivakumar', mother_name: 'Lakshmamma', unsure: ['mother_name'] }] },
      { after: '31 ವರ್ಷ', updates: [{ id: 'p3', age: '31' }] },
      { after: 'software engineer', updates: [{ id: 'p3', occupation: 'software engineer', industry: 'IT company', work_category: 'other worker' }] },
      { after: 'ವರ್ಷ ಪೂರ್ತಿ ಕೆಲಸ ಇರುತ್ತೆ', updates: [{ id: 'p3', work_status: 'main worker' }] }, // work for the whole year
      { after: 'BE ಮಾಡಿದೀನಿ', updates: [{ id: 'p3', education_level: 'Graduate', attending: 'attended before', literate: 'yes' }] },
      { after: 'metro ಅಲ್ಲಿ office ಗೆ ಹೋಗ್ತೀನಿ', updates: [{ id: 'p3', work_travel_mode: 'train or metro' }] },
    ],
  },
  {
    who: F, name: 'Lakshmamma', heard: 'ನಮ್ಮ ಮಗಳು ಕಾವ್ಯ ಕೂಡ ಇಲ್ಲೇ ಇರೋದು, ಈಗ college ಗೆ ಹೋಗಿದಾಳೆ. ಅವಳಿಗೆ 20 ವರ್ಷ, B.Com second year ಓದ್ತಿದಾಳೆ. ಇನ್ನೂ ಮದುವೆ ಆಗಿಲ್ಲ.',
    steps: [
      { after: 'ಮಗಳು ಕಾವ್ಯ', updates: [{ id: null, name: 'Kavya', sex: 'female', relation: 'daughter', father_name: 'Shivakumar', mother_name: 'Lakshmamma' }] },
      { after: '20 ವರ್ಷ', updates: [{ id: 'p4', age: '20' }] },
      { after: 'second year ಓದ್ತಿದಾಳೆ', updates: [{ id: 'p4', attending: 'attending', education_level: 'Class 12 (studying B.Com 2nd year)', literate: 'yes', non_work_activity: 'student' }] },
      { after: 'ಮದುವೆ ಆಗಿಲ್ಲ', updates: [{ id: 'p4', marital_status: 'never married' }] },
    ],
  },
  { who: E, heard: 'ಸರಿ. ಎಲ್ಲರೂ Indian citizens ತಾನೇ? ಮನೇಲಿ ಯಾವ ಭಾಷೆ ಮಾತಾಡ್ತೀರ?' },
  {
    who: F, name: 'Prashanth', heard: 'ಹೌದು, ಎಲ್ಲರೂ ಭಾರತೀಯರೇ. ಮನೇಲಿ ಕನ್ನಡ. ನನಗೂ ಕಾವ್ಯಗೂ English, Hindi ಬರುತ್ತೆ. ಅಪ್ಪಂಗೆ ಸ್ವಲ್ಪ ತಮಿಳು ಬರುತ್ತೆ.',
    steps: [
      { after: 'ಎಲ್ಲರೂ ಭಾರತೀಯರೇ', updates: all({ nationality: 'Indian' }) },
      { after: 'ಮನೇಲಿ ಕನ್ನಡ', updates: all({ mother_tongue: 'Kannada' }) },
      { after: 'English, Hindi ಬರುತ್ತೆ', updates: [{ id: 'p3', other_languages: 'English, Hindi' }, { id: 'p4', other_languages: 'English, Hindi' }] },
      { after: 'ಸ್ವಲ್ಪ ತಮಿಳು ಬರುತ್ತೆ', updates: [{ id: 'p1', other_languages: 'Tamil' }] },
    ],
  },
  { who: E, heard: 'ಯಾರಿಗಾದ್ರೂ ಏನಾದ್ರೂ disability ಇದೆಯಾ? Mobile phone ಯಾರ್ಯಾರು use ಮಾಡ್ತೀರ?' },
  {
    who: F, name: 'Prashanth', heard: 'Disability ಯಾರಿಗೂ ಇಲ್ಲ. Phone ನಾನು, ಕಾವ್ಯ, ಅಪ್ಪ ಮೂವರೂ use ಮಾಡ್ತೀವಿ.',
    steps: [
      { after: 'ಯಾರಿಗೂ ಇಲ್ಲ', updates: all({ disability: 'none' }) },
      { after: 'ಮೂವರೂ use ಮಾಡ್ತೀವಿ', updates: [{ id: 'p3', digital_literate: 'yes' }, { id: 'p4', digital_literate: 'yes' }, { id: 'p1', digital_literate: 'yes' }] },
    ],
  },
  {
    who: F, name: 'Lakshmamma', heard: 'ನಂಗೆ ಸ್ವಲ್ಪ ಸ್ವಲ್ಪ ಬರುತ್ತೆ, WhatsApp ಅಷ್ಟೇ.',
    steps: [{ after: 'WhatsApp ಅಷ್ಟೇ', updates: [{ id: 'p2', digital_literate: 'yes', unsure: ['digital_literate'] }] }],
  },
  { who: E, heard: 'Covid vaccine ಎಲ್ಲರೂ ಹಾಕಿಸ್ಕೊಂಡಿದೀರಾ? Bank account ಯಾರ್ಯಾರಿಗೆ ಎಷ್ಟು ಇದೆ?' },
  {
    who: F, name: 'Shivakumar', heard: 'Vaccine ಎಲ್ಲರೂ ಇಲ್ಲೇ ಬೆಂಗಳೂರಲ್ಲೇ ಹಾಕಿಸ್ಕೊಂಡಿದೀವಿ. ನಂದು pension account ಒಂದು, ಪ್ರಶಾಂತಂಗೆ ಎರಡು. ಕಾವ್ಯಗೂ ಒಂದು ಇದೆ ಅನ್ಸುತ್ತೆ.',
    steps: [
      // Said once for the whole family, with the place: here in Bengaluru.
      { after: 'ಎಲ್ಲರೂ ಇಲ್ಲೇ ಬೆಂಗಳೂರಲ್ಲೇ ಹಾಕಿಸ್ಕೊಂಡಿದೀವಿ', updates: all({ covid_vaccine: 'yes, in India' }) },
      { after: 'pension account ಒಂದು', updates: [{ id: 'p1', bank_accounts: '1' }] },
      { after: 'ಪ್ರಶಾಂತಂಗೆ ಎರಡು', updates: [{ id: 'p3', bank_accounts: '2' }] },
      { after: 'ಇದೆ ಅನ್ಸುತ್ತೆ', updates: [{ id: 'p4', bank_accounts: '1', unsure: ['bank_accounts'] }] },
    ],
  },
  { who: E, heard: 'ಪ್ರಶಾಂತ್ ಅವರೇ, ನಿಮ್ಮ mobile number ಹೇಳಿ.' },
  {
    who: F, name: 'Prashanth', heard: 'ನನ್ನ number 98765 4320.',
    steps: [{ after: '98765 4320', updates: [{ id: 'p3', mobile: '987654320', unsure: ['mobile'] }] }],
  },
  { who: E, heard: 'ಒಂಬತ್ತೇ digit ಬಂತು. ಇನ್ನೊಂದ್ಸಲ ನಿಧಾನವಾಗಿ ಹೇಳಿ.' },
  {
    who: F, name: 'Prashanth', heard: 'Sorry ಮೇಡಂ. 98765 43210.',
    steps: [{ after: '98765 43210', updates: [{ id: 'p3', mobile: '9876543210' }] }],
  },
];
