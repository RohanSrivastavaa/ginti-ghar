// A scripted visit for when no Claude key is set, so the main flow can still be
// seen. `talk` is the open conversation at the door. `followUp` is the
// enumerator asking for what the sheet still lacks. Each family line carries
// updates shaped like what the language model returns, and the enumerator's
// opening line carries her name the same way.
// The family is invented. The Bhojpuri lines are approximate and need a native check.
// Every ID number is made up: the Aadhaar numbers start with 1, which no real one does.

const ids = ['p1', 'p2', 'p3', 'p4', 'p5']; // Ramesh, Sunita, Shanti, Priya, Amit
const all = (fields) => ids.map((id) => ({ id, ...fields }));
const each = (key, values) => ids.map((id, i) => ({ id, [key]: values[i] })).filter((u) => u[key]);
// The numbers the enumerator would type in for this house.
export const DEMO_HOUSE = { house: '12', building: '4', block: '7' };

const E = 'Enumerator';
const F = 'Family';

// The demo family's answers as a Hindi screen shows them. With keys set, Claude writes
// these for whichever language the screen is in.
const HINDI = {
  'Ramesh Kumar': 'रमेश कुमार', 'Sunita Devi': 'सुनीता देवी', 'Shanti Devi': 'शांति देवी', Priya: 'प्रिया', Amit: 'अमित',
  'Late Ramlal': 'स्व. रामलाल', 'Hari Prasad': 'हरि प्रसाद', 'Kamla Devi': 'कमला देवी', Baijnath: 'बैजनाथ',
  head: 'मुखिया', wife: 'पत्नी', mother: 'माँ', daughter: 'बेटी', son: 'बेटा',
  'Class 8': 'कक्षा 8', 'Class 10': 'कक्षा 10', 'Class 12': 'कक्षा 12', Graduate: 'स्नातक', Commerce: 'वाणिज्य',
  Farmer: 'किसान', 'Crop farming': 'खेती', 'Shop assistant': 'दुकान सहायक', 'Mobile phone shop': 'मोबाइल फ़ोन की दुकान',
  Bhojpuri: 'भोजपुरी', Hindi: 'हिंदी', 'Hindi, English': 'हिंदी, अंग्रेज़ी', Hindu: 'हिंदू', Yadav: 'यादव', Indian: 'भारतीय',
  'Sikandarpur, Ballia': 'सिकंदरपुर, बलिया', 'Rampur, Ballia': 'रामपुर, बलिया', 'Bansdih, Ballia': 'बांसडीह, बलिया',
  'always lived here': 'हमेशा से यहीं', 'same as present': 'वर्तमान पते जैसा', none: 'नहीं है', 'not stated': 'नहीं बताया',
  '1 km, 15 minutes': '1 किमी, 15 मिनट', '8 km, 25 minutes': '8 किमी, 25 मिनट', '1 son, 1 daughter': '1 बेटा, 1 बेटी', '1 son': '1 बेटा',
};
export const demoShown = (update) => Object.fromEntries(Object.entries(update).filter(([, value]) => HINDI[value]).map(([key, value]) => [key, HINDI[value]]));

export const DEMO = {
  talk: [
    { who: E, heard: 'मैं जनगणना प्रगणक हूँ, मेरा नाम आशा सिंह है, और मैं इस परिवार से बात करूँगी।', enumerator: 'Asha Singh' },
    { who: E, heard: 'नमस्ते, मैं जनगणना के लिए आई हूँ। यह फ़ोन हमारी बात सुनकर फ़ॉर्म भरेगा, ठीक है?' },
    {
      who: F,
      heard: 'हाँ हाँ, बैठिए। मैं रमेश कुमार, घर का मुखिया। 52 साल का हूँ, आठवीं पास। अपनी खेती है, साल भर वही करता हूँ।',
      updates: [{
        id: null, name: 'Ramesh Kumar', relation: 'head', sex: 'male', age: '52', literate: 'yes', attending: 'attended before', education_level: 'Class 8',
        work_status: 'main worker', work_category: 'cultivator', occupation: 'Farmer', industry: 'Crop farming', worker_class: 'own-account worker',
      }],
    },
    { who: E, heard: 'घर में और कौन-कौन रहते हैं?' },
    {
      who: F,
      heard: 'पत्नी सुनीता देवी, 47 की हैं, दसवीं तक पढ़ी हैं। शादी को 28 साल हो गए, तब सिकंदरपुर से यहाँ आईं। घर संभालती हैं।',
      updates: [
        {
          id: null, name: 'Sunita Devi', relation: 'wife', sex: 'female', age: '47', marital_status: 'currently married', age_at_marriage: '19', spouse_name: 'Ramesh Kumar', literate: 'yes', attending: 'attended before', education_level: 'Class 10',
          work_status: 'non-worker', non_work_activity: 'household duties', last_residence: 'Sikandarpur, Ballia', migration_reason: 'marriage', years_here: '28',
        },
        { id: 'p1', marital_status: 'currently married', age_at_marriage: '24', spouse_name: 'Sunita Devi' },
      ],
    },
    {
      who: F,
      // She is not certain of her age, so it lands marked for checking, as `unsure` does from the language model.
      heard: 'हम शांति देवी। उमिर सत्तर के आसपास होई। पढ़ल-लिखल नइखीं।',
      updates: [
        { id: null, name: 'Shanti Devi', relation: 'mother', sex: 'female', age: '70', literate: 'no', attending: 'never attended', mother_tongue: 'Bhojpuri', unsure: ['age'] },
        { id: 'p1', mother_name: 'Shanti Devi' },
      ],
    },
    {
      who: F,
      heard: 'पति स्वर्गीय रामलाल। बियाह सोलह साल में भइल रहे।',
      updates: [
        { id: 'p3', marital_status: 'widowed', spouse_name: 'Late Ramlal', age_at_marriage: '16' },
        { id: 'p1', father_name: 'Late Ramlal' },
      ],
    },
    {
      who: F,
      heard: "I'm Priya, 17, class 12 में हूँ। भैया अमित 22 का है, उसने B.Com किया है, अब बाज़ार में मोबाइल की दुकान पर नौकरी करता है।",
      updates: [
        { id: null, name: 'Priya', relation: 'daughter', sex: 'female', age: '17', marital_status: 'never married', father_name: 'Ramesh Kumar', mother_name: 'Sunita Devi', literate: 'yes', attending: 'attending', education_level: 'Class 12' },
        {
          id: null, name: 'Amit', relation: 'son', sex: 'male', age: '22', marital_status: 'never married', father_name: 'Ramesh Kumar', mother_name: 'Sunita Devi', literate: 'yes', attending: 'attended before', education_level: 'Graduate', education_stream: 'Commerce',
          work_category: 'other worker', occupation: 'Shop assistant', industry: 'Mobile phone shop', worker_class: 'employee',
        },
      ],
    },
    {
      who: F,
      heard: 'हम सब हिंदू हैं, यादव। घर में भोजपुरी बोलते हैं, हिंदी सबको आती है।',
      updates: [
        ...all({ religion: 'Hindu', caste: 'Yadav', mother_tongue: 'Bhojpuri', other_languages: 'Hindi' }),
        { id: 'p4', other_languages: 'Hindi, English' },
      ],
    },
  ],
  followUp: [
    { who: E, heard: 'अम्मा जी की उम्र पक्की बता दीजिए, सत्तर ही लिखूँ?' },
    { who: F, heard: 'हाँ, आधार कार्ड में भी यही है, पूरे सत्तर साल।', updates: [{ id: 'p3', age: '70' }] },
    { who: E, heard: 'सब भारतीय नागरिक हैं? कोई अनुसूचित जाति या जनजाति से?' },
    { who: F, heard: 'हाँ, सब भारतीय। SC, ST नहीं।', updates: all({ nationality: 'Indian', sc_st: 'neither' }) },
    { who: E, heard: 'किसी को कोई विकलांगता? और मोबाइल, इंटरनेट कौन-कौन चला लेता है?' },
    {
      who: F,
      heard: 'विकलांगता किसी को नहीं। मोबाइल मैं और बच्चे चला लेते हैं, सुनीता और अम्मा नहीं।',
      updates: [...all({ disability: 'none' }), ...each('digital_literate', ['yes', 'no', 'no', 'yes', 'yes'])],
    },
    { who: E, heard: 'सुनीता जी और अम्मा जी के माता-पिता के नाम?' },
    {
      who: F,
      heard: 'सुनीता के पिता हरि प्रसाद, माँ कमला देवी। अम्मा के पिता बैजनाथ, माँ का नाम याद नहीं।',
      updates: [
        { id: 'p2', father_name: 'Hari Prasad', mother_name: 'Kamla Devi' },
        { id: 'p3', father_name: 'Baijnath', mother_name: 'not stated' },
      ],
    },
    { who: E, heard: 'अमित पूरे साल नौकरी करता है? प्रिया और अम्मा जी कुछ काम करती हैं? कोई काम ढूँढ रहा है?' },
    {
      who: F,
      heard: 'हाँ, अमित पूरे साल। प्रिया बस पढ़ती है। अम्मा को विधवा पेंशन मिलती है। काम कोई नहीं ढूँढ रहा।',
      updates: [
        { id: 'p5', work_status: 'main worker' },
        { id: 'p4', work_status: 'non-worker', non_work_activity: 'student', seeking_work: 'no' },
        { id: 'p3', work_status: 'non-worker', non_work_activity: 'pensioner', seeking_work: 'no' },
        { id: 'p2', seeking_work: 'no' },
      ],
    },
    { who: E, heard: 'काम की जगह कितनी दूर है, और कैसे जाते हैं?' },
    {
      who: F,
      heard: 'खेत एक किलोमीटर है, पैदल पंद्रह मिनट। अमित बाइक से जाता है, आठ किलोमीटर, पच्चीस मिनट।',
      updates: [
        { id: 'p1', work_travel: '1 km, 15 minutes', work_travel_mode: 'on foot' },
        { id: 'p5', work_travel: '8 km, 25 minutes', work_travel_mode: 'two-wheeler' },
      ],
    },
    { who: E, heard: 'जन्म कहाँ हुआ, और पहले कहीं और रहते थे? पक्का पता यही है?' },
    {
      who: F,
      heard: 'मैं और दोनों बच्चे यहीं रामपुर में पैदा हुए, हमेशा यहीं रहे। सुनीता का जन्म सिकंदरपुर का है। अम्मा बाँसडीह की हैं, शादी के बाद आईं, चौवन साल हो गए। दोनों गाँव ही हैं। पक्का पता सबका यही है।',
      updates: [
        ...all({ permanent_address: 'same as present' }),
        ...each('birthplace', ['Rampur, Ballia', 'Sikandarpur, Ballia', 'Bansdih, Ballia', 'Rampur, Ballia', 'Rampur, Ballia']),
        ...each('last_residence', ['always lived here', null, 'Bansdih, Ballia', 'always lived here', 'always lived here']),
        { id: 'p2', last_residence_type: 'rural' },
        { id: 'p3', last_residence_type: 'rural', migration_reason: 'marriage', years_here: '54' },
      ],
    },
    { who: E, heard: 'सुनीता जी और अम्मा जी के कितने बच्चे हुए? पिछले एक साल में कोई जन्म?' },
    {
      who: F,
      heard: 'सुनीता के दो, एक बेटा एक बेटी, दोनों हैं। अम्मा का एक ही बेटा, मैं। पिछले साल कोई नहीं।',
      updates: [
        { id: 'p2', children_surviving: '1 son, 1 daughter', children_born: '1 son, 1 daughter', children_last_year: 'none' },
        { id: 'p3', children_surviving: '1 son', children_born: '1 son' },
      ],
    },
    { who: E, heard: 'कोरोना का टीका सबने लगवाया? बैंक खाते किसके कितने हैं?' },
    {
      who: F,
      heard: 'टीका सबने यहीं लगवाया। मेरे दो खाते हैं, बाकी सबका एक-एक।',
      updates: [...all({ covid_vaccine: 'yes, in India' }), ...each('bank_accounts', ['2', '1', '1', '1', '1'])],
    },
    { who: E, heard: 'मोबाइल नंबर और सबके आधार नंबर बता दीजिए।' },
    {
      who: F,
      heard: 'मेरा मोबाइल 98765 43210, अमित का 98765 01234, बाकी के पास नहीं। आधार: मेरा 1234 5678 9012, सुनीता का 1111 2222 3333, अम्मा का 1000 2000 3000, प्रिया का 1212 3434 5656, अमित का 1010 2020 3030.',
      updates: [
        ...each('mobile', ['9876543210', 'none', 'none', 'none', '9876501234']),
        ...each('aadhaar', ['123456789012', '111122223333', '100020003000', '121234345656', '101020203030']),
      ],
    },
    { who: E, heard: 'वोटर कार्ड, पासपोर्ट और ड्राइविंग लाइसेंस?' },
    {
      who: F,
      heard: 'वोटर कार्ड: मेरा ABC1234567, सुनीता का ABC1234568, अम्मा का ABC1234569, अमित का XYZ7654321. पासपोर्ट किसी का नहीं। ड्राइविंग लाइसेंस मेरे और अमित के पास है, सुनीता और अम्मा के पास नहीं।',
      updates: [
        ...all({ passport: 'none' }),
        ...each('voter_id', ['ABC1234567', 'ABC1234568', 'ABC1234569', null, 'XYZ7654321']),
        ...each('driving_licence', ['yes', 'no', 'no', null, 'yes']),
      ],
    },
  ],
};
