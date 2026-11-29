// The demo visit for when no Claude key is set, so the main flow can still be seen and heard.
// It is the conversation from our video: one enumerator and a family of five, 22 lines in
// Hindi and Bhojpuri. Line 1 is demo-audio/01.mp3 and so on; the voices are computer voices.
// `heard` is what the speech service wrote for each recording, and the answers are what the
// language model returned for it, both kept from a run of these recordings through the
// app with keys set (28 Nov 2026).
// The demo shows each answer as it is said, so a line's answers are split into `steps`:
// `after` is the words of the line that give the answers in `updates`. The enumerator's
// opening line gives his name the same way.
// The family is invented and every ID number is made up: the Aadhaar number starts with 1,
// which no real one does.

// The numbers the enumerator would type in for this house.
export const DEMO_HOUSE = { house: '12', building: '4', block: '7' };

const E = 'Enumerator';
const F = 'Family';

// The demo family's answers as a Hindi screen shows them. With keys set, Claude writes
// these for whichever language the screen is in.
const HINDI = {
  'Jagdish Prasad': 'जगदीश प्रसाद', 'Kamla Devi': 'कमला देवी', Manoj: 'मनोज', Pooja: 'पूजा', Chintu: 'चिंटू', Aarav: 'आरव',
  head: 'मुखिया', wife: 'पत्नी', son: 'बेटा', 'daughter-in-law': 'बहू', grandson: 'पोता',
  'Class 1': 'कक्षा 1', 'Class 10': 'कक्षा 10', 'Class 12': 'कक्षा 12',
  'auto driver': 'ऑटो चालक', tailor: 'दर्ज़ी', tailoring: 'सिलाई',
  Bhojpuri: 'भोजपुरी', Hindi: 'हिंदी', 'Hindi, English': 'हिंदी, अंग्रेज़ी', Indian: 'भारतीय', Ballia: 'बलिया', none: 'नहीं है',
};
export const demoShown = (update) => Object.fromEntries(Object.entries(update).filter(([, value]) => HINDI[value]).map(([key, value]) => [key, HINDI[value]]));

// Everyone in the house, for an answer given for all of them at once.
const all = (fields) => ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id, ...fields }));

export const DEMO = [
  {
    who: E, heard: 'मैं जनगणना प्रगणक हूँ। मेरा नाम Rahul Verma है और मैं इस परिवार से बात करूँगा।',
    steps: [{ after: 'Rahul Verma है', enumerator: 'Rahul Verma' }],
  },
  { who: E, heard: 'नमस्ते जी। यह phone हमारी बात सुनकर form भरेगा। आप बस आराम से बताइए।' },
  {
    who: F, name: 'Jagdish Prasad', heard: 'ठीक है बेटा। मैं जगदीश प्रसाद, घर का मुखिया, 68 साल का हूँ। डाकिया था, अब retire हूँ। pension मिलती है। 10वीं पास।',
    steps: [
      { after: 'जगदीश प्रसाद', updates: [{ id: null, name: 'Jagdish Prasad', sex: 'male' }] },
      { after: 'घर का मुखिया', updates: [{ id: 'p1', relation: 'head' }] },
      { after: '68 साल का हूँ', updates: [{ id: 'p1', age: '68' }] },
      { after: 'pension मिलती है', updates: [{ id: 'p1', work_status: 'non-worker', non_work_activity: 'pensioner' }] },
      { after: '10वीं पास', updates: [{ id: 'p1', education_level: 'Class 10', attending: 'attended before', literate: 'yes' }] },
    ],
  },
  {
    who: F, name: 'Kamla Devi', heard: '68 ना, 69 के हो गईली पिछला महीना।',
    steps: [{ after: '69 के हो गईली', updates: [{ id: 'p1', age: '69', unsure: ['age'] }] }],
  },
  {
    who: F, name: 'Jagdish Prasad', heard: '69। यह मेरी पत्नी है, कमला देवी, 63 की।',
    steps: [
      { after: '69।', updates: [{ id: 'p1', age: '69' }] },
      {
        after: 'कमला देवी',
        updates: [
          { id: 'p1', marital_status: 'currently married', spouse_name: 'Kamla Devi' },
          { id: null, name: 'Kamla Devi', relation: 'wife', sex: 'female', marital_status: 'currently married', spouse_name: 'Jagdish Prasad' },
        ],
      },
      { after: '63 की', updates: [{ id: 'p2', age: '63' }] },
    ],
  },
  {
    who: F, name: 'Kamla Devi', heard: 'हम पढ़ल लिखल नइखीं। घर में भोजपुरी बोलेनी जा।',
    steps: [
      { after: 'नइखीं', updates: [{ id: 'p2', literate: 'no' }] },
      { after: 'भोजपुरी बोलेनी जा', updates: [{ id: 'p2', mother_tongue: 'Bhojpuri' }, { id: 'p1', mother_tongue: 'Bhojpuri' }] },
    ],
  },
  { who: E, heard: 'घर में और कौन-कौन रहता है?' },
  {
    who: F, name: 'Manoj', heard: 'मैं मनोज, इनका बेटा, 38 साल, auto चलाता हूँ, पूरे साल, 12वीं तक पढ़ा हूँ।',
    steps: [
      { after: 'मैं मनोज', updates: [{ id: null, name: 'Manoj', sex: 'male' }] },
      { after: 'इनका बेटा', updates: [{ id: 'p3', relation: 'son', father_name: 'Jagdish Prasad', mother_name: 'Kamla Devi', unsure: ['mother_name'] }] },
      { after: '38 साल', updates: [{ id: 'p3', age: '38' }] },
      { after: 'auto चलाता हूँ', updates: [{ id: 'p3', occupation: 'auto driver', work_category: 'other worker' }] },
      { after: 'पूरे साल', updates: [{ id: 'p3', work_status: 'main worker' }] },
      { after: 'पढ़ा हूँ', updates: [{ id: 'p3', education_level: 'Class 12', attending: 'attended before', literate: 'yes' }] },
    ],
  },
  {
    who: F, name: 'Pooja', heard: 'मैं पूजा, मनोज की पत्नी, 34 की, 12वीं पास, घर से ही सिलाई का काम करती हूँ। शादी के बाद बलिया से यहाँ आई, 12 साल हो गए।',
    steps: [
      { after: 'मैं पूजा', updates: [{ id: null, name: 'Pooja', sex: 'female' }] },
      {
        after: 'मनोज की पत्नी',
        updates: [
          { id: 'p4', relation: 'daughter-in-law', marital_status: 'currently married', spouse_name: 'Manoj' },
          { id: 'p3', marital_status: 'currently married', spouse_name: 'Pooja' },
        ],
      },
      { after: '34 की', updates: [{ id: 'p4', age: '34' }] },
      { after: '12वीं पास', updates: [{ id: 'p4', literate: 'yes', attending: 'attended before', education_level: 'Class 12' }] },
      { after: 'काम करती हूँ', updates: [{ id: 'p4', occupation: 'tailor', industry: 'tailoring', work_travel_mode: 'no travel' }] },
      { after: 'यहाँ आई', updates: [{ id: 'p4', last_residence: 'Ballia', migration_reason: 'marriage' }] },
      { after: '12 साल हो गए', updates: [{ id: 'p4', years_here: '12', age_at_marriage: '22', unsure: ['age_at_marriage'] }] },
    ],
  },
  {
    who: F, name: 'Chintu', heard: 'मैं चिंटू, 6 साल का, class 1 में।',
    steps: [
      { after: 'मैं चिंटू', updates: [{ id: null, name: 'Chintu', sex: 'male' }] },
      { after: '6 साल का', updates: [{ id: 'p5', age: '6', marital_status: 'never married' }] },
      { after: 'class 1 में', updates: [{ id: 'p5', attending: 'attending', education_level: 'Class 1', non_work_activity: 'student' }] },
    ],
  },
  {
    who: F, name: 'Pooja', heard: 'हाँ, यह हमारा बेटा है, Aarav, school जाता है।',
    steps: [
      { after: 'हमारा बेटा है', updates: [{ id: 'p5', relation: 'grandson', father_name: 'Manoj', mother_name: 'Pooja', unsure: ['relation', 'father_name', 'mother_name'] }] },
      { after: 'Aarav', updates: [{ id: 'p5', name: 'Aarav', unsure: ['name'] }] },
    ],
  },
  { who: E, heard: 'सब भारतीय नागरिक हैं। घर में और कौन सी भाषा बोलते हैं?' },
  {
    who: F, name: 'Jagdish Prasad', heard: 'हाँ, सब भारतीय। हिंदी सबको आती है। चिंटू को थोड़ी English भी।',
    steps: [
      { after: 'सब भारतीय', updates: all({ nationality: 'Indian' }) },
      { after: 'हिंदी सबको आती है', updates: all({ other_languages: 'Hindi' }) },
      { after: 'English भी', updates: [{ id: 'p5', other_languages: 'Hindi, English' }] },
    ],
  },
  { who: E, heard: 'किसी को कोई विकलांगता? mobile कौन-कौन चला लेता है?' },
  {
    who: F, name: 'Manoj', heard: 'विकलांगता किसी को नहीं। mobile मैं और पूजा चलाते हैं। पापा थोड़ा बहुत।',
    steps: [
      { after: 'किसी को नहीं', updates: all({ disability: 'none' }) },
      { after: 'पूजा चलाते हैं', updates: [{ id: 'p3', digital_literate: 'yes' }, { id: 'p4', digital_literate: 'yes' }] },
      { after: 'थोड़ा बहुत', updates: [{ id: 'p1', digital_literate: 'yes', unsure: ['digital_literate'] }] },
    ],
  },
  {
    who: F, name: 'Kamla Devi', heard: 'हमरा से ना चलेला।',
    steps: [{ after: 'ना चलेला', updates: [{ id: 'p2', digital_literate: 'no', unsure: ['digital_literate'] }] }],
  },
  { who: E, heard: 'टीका सबने लगवाया? bank खाते किसके कितने हैं?' },
  {
    who: F, name: 'Jagdish Prasad', heard: 'टीका सबने लगवाया। मेरा pension वाला 1 खाता, मनोज के 2, पूजा का 1।',
    steps: [
      { after: 'सबने लगवाया', updates: all({ covid_vaccine: 'yes, in India', unsure: ['covid_vaccine'] }) },
      { after: '1 खाता', updates: [{ id: 'p1', bank_accounts: '1' }] },
      { after: 'मनोज के 2', updates: [{ id: 'p3', bank_accounts: '2' }] },
      { after: 'पूजा का 1', updates: [{ id: 'p4', bank_accounts: '1' }] },
    ],
  },
  { who: E, heard: 'मनोज जी, अपना mobile number और Aadhaar number बता दीजिए।' },
  {
    who: F, name: 'Manoj', heard: 'mobile 9876543210, Aadhaar 12345678901.',
    steps: [
      { after: '9876543210', updates: [{ id: 'p3', mobile: '9876543210' }] },
      { after: '12345678901', updates: [{ id: 'p3', aadhaar: '12345678901', unsure: ['aadhaar'] }] },
    ],
  },
  { who: E, heard: 'आधार में 1 number कम लग रहा है। फिर से बोलिए।' },
  {
    who: F, name: 'Manoj', heard: '123456789012.',
    steps: [{ after: '123456789012', updates: [{ id: 'p3', aadhaar: '123456789012' }] }],
  },
];
