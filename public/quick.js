// Quick answers: the easy answers, worked out on the phone the moment the words are heard,
// with no network and at no cost. Claude still reads every stretch and has the last word:
// these answers are only for the seconds before its reply comes, and for a visit with no
// connection at all. Shared by the browser and the lab.
//
// Only a few fields are tried: a name someone gives for themselves, an age said with its
// person, sex, relation to the head and marital status from relation words ("meri patni
// Sunita"), sex from how a speaker talks about themselves ("main ghar sambhalti hoon"), and
// clear yes/no answers to a literacy, digital literacy or driving licence question just asked.
// Every rule needs the person to be plain from the words, and gives up when it is not. A
// wrong instant answer is worse than none, so a rule is kept only if it is right at least
// 98 times in 100 on the lab households (see docs/quick.md).
import { digitsHeard, quoteFound } from './schema.js';

// ---------- words ----------

const set = (...lists) => new Set(lists.flat().map((w) => w.normalize('NFC')));

// Relation words. `head` is the relation to the head when the head says "my <word>", `wife`
// when the head's wife says it. A word with no entry for a speaker says nothing about the
// relation to the head: a wife's "bhai" is her own brother. `married`: the person called this
// is married now.
const RELATION_WORDS = [
  { words: ['पत्नी', 'पत्नि', 'घरवाली', 'बीवी', 'बीबी', 'मेहरारू', 'लुगाई', 'धर्मपत्नी', 'wife', 'patni', 'biwi', 'gharwali', 'ಹೆಂಡತಿ', 'ಪತ್ನಿ'], sex: 'female', head: 'wife', married: true },
  { words: ['पति', 'पतिदेव', 'husband', 'pati', 'ಗಂಡ', 'ಪತಿ'], sex: 'male', wife: 'head', married: true },
  { words: ['बेटा', 'बेटे', 'बेटवा', 'छोरा', 'लड़का', 'लइका', 'पुत्र', 'son', 'beta', 'ಮಗ'], sex: 'male', head: 'son', wife: 'son' },
  { words: ['बेटी', 'बिटिया', 'छोरी', 'लड़की', 'लइकी', 'पुत्री', 'daughter', 'beti', 'ಮಗಳು'], sex: 'female', head: 'daughter', wife: 'daughter' },
  { words: ['बहू', 'बहु', 'बहुरिया', 'पतोहू', 'पतोह', 'पुतोहू', 'पुतोह', 'daughter-in-law', 'bahu', 'ಸೊಸೆ'], sex: 'female', head: 'daughter-in-law', wife: 'daughter-in-law' },
  { words: ['दामाद', 'जमाई', 'son-in-law', 'ಅಳಿಯ'], sex: 'male', head: 'son-in-law', wife: 'son-in-law' },
  { words: ['पोता', 'नाती', 'grandson', 'pota', 'ಮೊಮ್ಮಗ'], sex: 'male', head: 'grandson', wife: 'grandson' },
  { words: ['पोती', 'नातिन', 'granddaughter', 'poti', 'ಮೊಮ್ಮಗಳು'], sex: 'female', head: 'granddaughter', wife: 'granddaughter' },
  { words: ['माँ', 'मां', 'माता', 'माताजी', 'अम्मा', 'अम्माँ', 'अम्मी', 'मम्मी', 'माई', 'mother', 'mummy', 'maa', 'ತಾಯಿ', 'ಅಮ್ಮ'], sex: 'female', head: 'mother' },
  { words: ['पिता', 'पिताजी', 'पापा', 'बाबूजी', 'बापू', 'father', 'papa', 'ತಂದೆ', 'ಅಪ್ಪ'], sex: 'male', head: 'father' },
  { words: ['भाई', 'brother', 'bhai', 'ಅಣ್ಣ', 'ತಮ್ಮ'], sex: 'male', head: 'brother' },
  { words: ['बहन', 'बहिन', 'sister', 'behen', 'ಅಕ್ಕ', 'ತಂಗಿ'], sex: 'female', head: 'sister' },
  { words: ['सास', 'सासू', 'mother-in-law', 'ಅತ್ತೆ'], sex: 'female', head: 'mother-in-law', wife: 'mother' },
  { words: ['ससुर', 'father-in-law', 'ಮಾವ'], sex: 'male', head: 'father-in-law', wife: 'father' },
  { words: ['देवर', 'जेठ'], sex: 'male', wife: 'brother' },
  { words: ['साला', 'जीजा', 'brother-in-law'], sex: 'male', head: 'brother-in-law' },
  { words: ['भाभी', 'sister-in-law'], sex: 'female', head: 'sister-in-law' },
  { words: ['ननद'], sex: 'female', wife: 'sister' },
  { words: ['भतीजा', 'भांजा', 'भानजा', 'nephew'], sex: 'male', head: 'nephew' },
  { words: ['भतीजी', 'भांजी', 'भानजी', 'niece'], sex: 'female', head: 'niece' },
  { words: ['दादी', 'नानी'], sex: 'female', head: 'grandmother' },
  { words: ['दादा', 'नाना'], sex: 'male', head: 'grandfather' },
];
const RELATION = new Map(RELATION_WORDS.flatMap((r) => r.words.map((w) => [w.normalize('NFC'), r])));

// "my" and "our": the relation word is the speaker's own.
const MINE = set(['मेरी', 'मेरा', 'मेरे', 'मेरो', 'हमार', 'हमरी', 'हमारी', 'हमारा', 'हमारे', 'हमरा', 'हमरे', 'हमर', 'म्हारी', 'म्हारा', 'म्हारे', 'my', 'our', 'meri', 'mera', 'mere', 'hamari', 'hamara', 'ನನ್ನ', 'ನಮ್ಮ']);
// Someone else's: "his", "their", "your".
const HIS = set(['उसकी', 'उसका', 'उसके', 'उनकी', 'उनका', 'उनके', 'इसकी', 'इसका', 'इसके', 'इनकी', 'इनका', 'इनके', 'आपकी', 'आपका', 'आपके', 'तुम्हारी', 'तुम्हारा', 'तुम्हारे', 'तेरी', 'तेरा', 'तेरे', 'उकर', 'ओकर', 'इनकर', 'उनकर', 'his', 'her', 'their', 'your', 'uski', 'uska', 'unki', 'unka', 'inki', 'inka', 'aapki', 'aapka', 'ಅವರ', 'ಅವನ', 'ಅವಳ', 'ನಿಮ್ಮ', 'ಇವರ', 'ಇವನ', 'ಇವಳ']);
// "Manoj's": the relation word belongs to whoever was named before it.
const OF = set(['की', 'का', 'के', 'कर', 'ki', 'ka', 'ke', "'s"]);
// Words that may stand between "my" and the relation word: "meri chhoti beti", "dono bete".
const BEFORE_RELATION = set(['छोटा', 'छोटी', 'छोटे', 'बड़ा', 'बड़ी', 'बड़े', 'बड़का', 'बड़की', 'छोटका', 'छोटकी', 'मंझला', 'मंझली', 'मझला', 'मझली', 'इकलौता', 'इकलौती', 'elder', 'younger', 'older', 'little', 'chhota', 'chhoti', 'bada', 'badi', 'ದೊಡ್ಡ', 'ಚಿಕ್ಕ']);
const BOTH = set(['दोनों', 'दोनो', 'दुनो', 'दोनूं', 'both', 'dono', 'donon']);
// "I", at the start of what someone says about themselves. हम is "I" in Bhojpuri, and is
// read that way only when no word for several people follows.
const I = set(['मैं', 'मै', 'हम', 'हमहीं', 'हमही', 'म्हैं', 'म्हूं', 'म्हूँ', 'म्हे', 'main', 'mai', 'ನಾನು', 'ನಾನೇ']);
const SEVERAL = set(['दोनों', 'दोनो', 'दुनो', 'लोग', 'सब', 'सभी', 'सबे', 'तीनों', 'चारों', 'मियाँ', 'मियां', 'माँ-बेटी', 'भाई-बहन']);
const NAME_IS = [['मेरा', 'नाम'], ['मेरो', 'नाम'], ['हमार', 'नाम'], ['हमरा', 'नाम'], ['हमारा', 'नाम'], ['म्हारा', 'नाम'], ['mera', 'naam'], ['my', 'name', 'is'], ['my', "name's"], ["name's"], ['ನನ್ನ', 'ಹೆಸರು']];
const I_AM = [['i', 'am'], ["i'm"], ['i', 'm'], ['ನಾನು']];
// What may follow a name: "hai", "hoon", or dialect copulas ("hiai", "ba", "bani").
const IS = set(['है', 'हैं', 'हूँ', 'हूं', 'हईं', 'हई', 'हइ', 'हअ', 'हिअइ', 'हवीं', 'बानी', 'बा', 'बाड़ी', 'बाड़ें', 'बाड़े', 'हवें', 'हवे', 'ह', 'सै', 'सूं', 'सूँ', 'छै', 'छी', 'रहे', 'रही', 'रहा', 'थे', 'थी', 'था', 'hai', 'hain', 'hoon', 'hun', 'hu', 'ಇದ್ದೇನೆ', 'ಇದ್ದಾರೆ', 'ಆಗಿದ್ದೇನೆ']);
const HONORIFIC = set(['जी', 'साहब', 'ji', 'sahab', 'ಅವರು']);
const AND = set(['और', 'आ', 'आउ', 'अउ', 'अउर', 'अर', 'अरु', 'and', 'aur', 'ಮತ್ತು']);
const AGE_UNIT = set(['साल', 'बरस', 'बरिस', 'वर्ष', 'years', 'year', 'yrs', 'saal', 'sal', 'baras', 'ವರ್ಷ']);
// What may follow an age: "ka", "ki hoon", "ke bani".
const AGE_TAIL = set(['का', 'की', 'के', 'हैं', 'है', 'हूँ', 'हूं', 'बा', 'हईं', 'बानी', 'सै', 'सूं', 'सूँ', 'old', 'ka', 'ki', 'ke', 'hai', 'hoon', 'hun', 'ಆಯ್ತು']);
const AGE_WORD = set(['उम्र', 'उमर', 'उमिर', 'age', 'umar', 'umr', 'ವಯಸ್ಸು']);
const NOT = set(['नहीं', 'नही', 'ना', 'नाहीं', 'नइखे', 'नै', 'न', 'मत', 'no', 'not', 'nahi', 'nahin', 'na', 'mat', 'ಇಲ್ಲ', 'ಅಲ್ಲ']);
// An age said roughly, or worked out, is left for Claude to read and mark.
const ROUGHLY = set(['लगभग', 'करीब', 'क़रीब', 'आसपास', 'आस-पास', 'अंदाज़न', 'अंदाजन', 'शायद', 'होगी', 'होगा', 'होंगे', 'होंगी', 'होई', 'होइहें', 'पार', 'ऊपर', 'ज़्यादा', 'ज्यादा', 'about', 'around', 'approx', 'approximately', 'maybe', 'nearly', 'almost', 'over', 'lagbhag', 'karib', 'shayad', 'ಸುಮಾರು']);
const HEAD = set(['मुखिया', 'सरबराह', 'head', 'mukhiya', 'ಯಜಮಾನ', 'ಯಜಮಾನರು', 'ಮುಖ್ಯಸ್ಥ']);
const WHO = set(['कौन', 'who', 'kaun', 'ಯಾರು']);
const NAME = set(['नाम', 'name', 'naam', 'ಹೆಸರು']);
const YOUR = set(['आपका', 'आपकी', 'आपके', 'तुम्हारा', 'तुम्हारी', 'तेरा', 'तेरी', 'तोहार', 'your', 'aapka', 'tumhara', 'ನಿಮ್ಮ', 'ನಿನ್ನ']);
// Words of the enumerator's own introduction. A name in a line with these is the enumerator's.
const ENUMERATOR = set(['प्रगणक', 'जनगणना', 'enumerator', 'census', 'praganak', 'janganana', 'ಗಣತಿ', 'ಜನಗಣತಿ']);
// Someone who has died, lives elsewhere, or is only visiting is not added to the household.
const AWAY = set(['गुज़र', 'गुजर', 'गुज़री', 'गुजरी', 'गुज़रे', 'गुजरे', 'स्वर्गवास', 'स्वर्गवासी', 'स्वर्गीय', 'देहांत', 'मृत', 'late', 'died', 'expired', 'ससुराल', 'हॉस्टल', 'hostel', 'बाहर', 'settled', 'पाहुन', 'पहुना', 'मेहमान', 'guest', 'cousin', 'परसों', 'मिलने', 'छोड़के', 'छोड़कर', 'ಸತ್ತ', 'ತೀರಿಕೊಂಡ']);
const VISIT_OR_DEAD = /(?:चल गए|चले गए|चल दिए|चल दी|चल बस|नहीं रहे|नहीं रहीं|दो दिन|परसों चला|परसों लौट|चला जाएगा|चला जागा|चली जाएगी|लौट जाएँगे|लौट जाऊँगा|मत लिख|मिलने आई|मिलने आया|मिलने आए|वहीं है)/u;
const AWAY_IN_PLACE = /(?:में है|में बा|में रहते|में रहती|में रहता)(?=$|[\s,।.!?])/u;
const HERE = set(['यहाँ', 'यहां', 'यहीं', 'इहाँ', 'इहे', 'इहें', 'here']);
const MARRIED_OUT = /(?:बियाह|शादी).*(?:में हो गया|में हो गई|में हो गइल)/u;
const JUST_THIS = set(['इसकी', 'इसका', 'इनकी', 'इनका', 'उनकी', 'उनका', 'ಅವಳಿಗೆ', 'ಅವನಿಗೆ', 'ಅವರಿಗೆ', 'ಇವಳಿಗೆ', 'ಇವನಿಗೆ', 'ಇವರಿಗೆ']);
const YOU_WORDS = set(['आप', 'तुम', 'आपको', 'तुम्हें', 'आपकी', 'आपका', 'तुम्हारी', 'तुम्हारा', 'you', 'your', 'aap', 'tum', 'ನೀವು', 'ನಿಮಗೆ', 'ನಿಮ್ಮ']);
const YES = set(['हाँ', 'हां', 'जी', 'yes', 'yeah', 'haan', 'ha', 'ಹೌದು']);
const NO = set(['नहीं', 'नही', 'ना', 'नाहीं', 'नइखे', 'no', 'nahi', 'nahin', 'na', 'ಇಲ್ಲ']);
const VOCATIVE = set(['जी', 'बेटा', 'बबुनी', 'बाबू', 'मैडम', 'सर', 'भाई', 'बाई', 'sir', 'madam', 'maam', 'ರೀ', 'ಮೇಡಂ', 'ಸರ್']);
const THUMB_OR_ONLY = set(['अंगूठा', 'अँगूठा', 'सिर्फ', 'बस', 'only', 'thumb']);
const PLURAL_Q = /(सबके|सबको|सबकी|everyone|anyone|anybody|ಯಾರಿಗಾದ್ರೂ)/;
const POSTPOSITIONS = set(['से', 'में', 'पर', 'पे', 'को', 'तक', 'ने', 'नै', 'तै', 'मा', 'खातिर', 'लिए', 'ला', 'ले', 'कनै', 'अंदर', 'बाहर', 'पास', 'साथ', 'अಲ್ಲಿ', 'ಇಂದ', 'ಗೆ', 'ಲ್ಲಿ', 'ಕಡೆ', 'from', 'in', 'at', 'on', 'to', 'for', 'with']);
// A name is never one of these everyday words, verbs, places or spoken letter names.
const NOT_NAME = set(
  ['और', 'या', 'भी', 'ही', 'तो', 'त', 'तऽ', 'जी', 'हाँ', 'हां', 'है', 'हैं', 'था', 'थी', 'थे', 'हो', 'अब', 'अभी', 'बस', 'सब', 'सभी', 'कोई', 'कुछ', 'यह', 'ये', 'वह', 'वो', 'ई', 'ऊ', 'उ', 'इ', 'ओ', 'इसे', 'उसे', 'यहाँ', 'यहां', 'वहाँ', 'वहां', 'यहीं', 'वहीं', 'इहाँ', 'उहाँ', 'इहें', 'इहे', 'उहें', 'उहे', 'हमको', 'हमके', 'हमरा', 'हमने', 'मुझको', 'मुझे', 'इनको', 'उनको', 'इनका', 'उनका', 'कि', 'जो', 'जब', 'अगर', 'लेकिन', 'घर', 'घरे', 'गाँव', 'गांव', 'काम', 'नौकरी', 'जॉब', 'प्राइवेट', 'सरकारी', 'ऑफिस', 'फैक्ट्री', 'कंपनी', 'मिल', 'दुकान', 'खेती', 'पढ़ाई', 'स्कूल', 'कॉलेज', 'शादी', 'ब्याह', 'बियाह', 'विधवा', 'अकेली', 'अकेला', 'ठीक', 'सही', 'पास', 'फेल', 'अनपढ़', 'पढ़ी', 'पढि', 'पढी', 'पढ़ा', 'पढ़े', 'पढ़ल', 'लिखी', 'लिखा', 'मेहमान', 'पाहुन', 'पहुना', 'पड़ोसी', 'पड़ोसन', 'खुद', 'आप', 'तुम', 'हम', 'मैं', 'वे', 'लोग', 'जने', 'जणे', 'एक', 'दूसरा', 'दूसरी', 'पहला', 'पहली', 'तीसरा', 'बहुत', 'थोड़ा', 'थोड़ी', 'कहाँ', 'क्या', 'कौन', 'कब', 'कद', 'कठे', 'कितने', 'कितनी', 'कैसे', 'क्यों', 'बालक', 'बच्चा', 'बच्चे', 'बच्ची', 'बच्चों', 'मालिक', 'साहब', 'मैडम', 'सर', 'अंकल', 'आंटी', 'बाबू', 'भैया', 'दीदी', 'ताऊ', 'ताई', 'चाचा', 'चाची', 'मामा', 'मामी', 'बिटिया', 'जीवित', 'ज़िंदा', 'जिंदा', 'बीमार', 'फोन', 'फ़ोन', 'मोबाइल', 'आधार', 'कार्ड', 'चाय', 'पानी', 'पाणी', 'खाना', 'मकान', 'कमरे', 'किराए', 'इंटर', 'मैट्रिक', 'पहली', 'दूसरी', 'तीसरी', 'चौथी', 'पाँचवा', 'पाँचवीं', 'पाँचवाँ', 'छठी', 'छठवीं', 'सातवा', 'सातवीं', 'आठवा', 'आठवाँ', 'आठवीं', 'नौवा', 'नौवाँ', 'नौवीं', 'दसवा', 'दसवीं', 'ग्यारहवीं', 'बारहवीं', 'क्लास', 'कक्षा', 'बी', 'एम', 'हिंदू', 'हिन्दू', 'मुसलमान', 'मुस्लिम', 'सिख', 'ईसाई', 'हिंदी', 'हिन्दी', 'अंग्रेजी', 'अंग्रेज़ी', 'इंग्लिश', 'मराठी', 'भोजपुरी', 'हरियाणवी', 'मारवाड़ी', 'पंजाबी', 'कन्नड़', 'उर्दू', 'कमाता', 'कमाती', 'कमाते', 'पढ़ता', 'पढ़ती', 'पढ़ते', 'पढ़ावै', 'पढ़ाती', 'पढ़ाते', 'पढ़नी', 'करता', 'करती', 'करते', 'रहता', 'रहती', 'रहते', 'जाता', 'जाती', 'जाते', 'जात', 'आता', 'आती', 'आते', 'बोलता', 'बोलती', 'सँभालती', 'संभालती', 'सँभालता', 'जानता', 'जानती', 'लिखता', 'लिखती', 'लिखिए', 'लिखिएगा', 'लिखिहऽ', 'बतावेला', 'बताता', 'बताती', 'बता', 'कहता', 'दीनी', 'लाऊँ', 'लाऊं', 'दूँ', 'दूं', 'लूँ', 'लूं', 'देतीं', 'चलूँ', 'चलती', 'चलता', 'आवेलो', 'देखल', 'बोल', 'जा', 'आ', 'बैठ', 'बैठो', 'बइठ', 'बइठऽ', 'देख', 'सुन', 'आवत', 'जावत', 'चल', 'चले', 'चला', 'गया', 'गई', 'गयी', 'गए', 'आया', 'आई', 'आए', 'आइल', 'जनमे', 'जन्मे', 'पैदा', 'हुआ', 'हुई', 'हुए', 'छोड़के', 'छोड़कर', 'लेकर', 'देकर', 'पधारो', 'लौट', 'आर्', 'एच', 'केच', 'आर', 'के', 'सी', 'डी', 'पी', 'वी', 'एस', 'एन', 'एल', 'बक्सर', 'गाजीपुर', 'गाज़ीपुर', 'बिहार', 'बलिया', 'सूरत', 'दिल्ली', 'रोहतक', 'झज्जर', 'बैंगलोर', 'बेंगलुरु', 'बेंगलूरु', 'लखनऊ', 'इंदौर', 'पटना', 'गया', 'जयपुर', 'जोधपुर'],
  ['hi', 'hello', 'ok', 'okay', 'yes', 'no', 'sir', 'madam', 'maam', 'ma', 'am', 'sorry', 'please', 'thank', 'thanks', 'the', 'is', 'my', 'and', 'also', 'here', 'there', 'basically', 'actually', 'job', 'class', 'school', 'college', 'tv', 'bus', 'mobile', 'phone', 'aadhaar', 'card', 'number', 'sales', 'private', 'government', 'retired', 'retire', 'student', 'housewife', 'married', 'single', 'widow', 'widowed', 'divorced', 'separated', 'graduate', 'literate', 'illiterate', 'unemployed', 'employed', 'driver', 'teacher', 'farmer', 'tailor', 'doctor', 'engineer', 'nurse', 'clerk', 'cook', 'maid', 'cleaner', 'guard', 'labourer', 'worker', 'owner', 'pensioner', 'dependent', 'fine', 'good', 'well', 'home', 'sick', 'ill', 'busy', 'ready', 'sure', 'done', 'dead', 'born', 'english', 'hindi', 'kannada', 'punjabi', 'bhojpuri', 'marwari', 'haryanvi', 'urdu', 'tamil', 'telugu', 'marathi', 'bengali', 'gujarati', 'malayalam', 'hindu', 'muslim', 'sikh', 'christian', 'indian', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'delhi', 'mumbai', 'bengaluru', 'bangalore', 'mysuru', 'mysore', 'patna', 'lucknow', 'indore', 'surat', 'rohtak', 'jaipur', 'from', 'with', 'working', 'cousin'],
  ['ಮನೆ', 'ಇಲ್ಲಿ', 'ಅಲ್ಲಿ', 'ಈಗ', 'ಸರಿ', 'ಹೌದು', 'ಇಲ್ಲ', 'ಎಲ್ಲರೂ', 'ಕೂಡ', 'ಇನ್ನೂ', 'ಕನ್ನಡ', 'ಬೆಂಗಳೂರು', 'ಮೈಸೂರು', 'ಮೇಡಂ', 'ಸರ್', 'ಕೆಲಸ', 'ಶಾಲೆ', 'ಕಾಲೇಜು'],
);
// Unambiguous verb endings in Hindi, Bhojpuri, Haryanvi and Kannada (never used for names like Sunita or Meena).
const VERB_END = /(ऊँ|ऊं|उँ|तीं|तिन|वेला|वै|तानी|तेनी|लन|लीं|नीं|इहऽ|इएगा|इयेगा|एगा|एगी|एंगे|ाऊँ|ाऊं|ाएँ|ायें|ोँ|ौं|ುತ್ತೇನೆ|ುತ್ತಾರೆ|ುತ್ತಾಳೆ|ುತ್ತಾನೆ|ತ್ತೇನೆ|ಿದ್ದೇನೆ|ಿದ್ದಾಳೆ|ಿದ್ದಾನೆ|ಿದ್ದಾರೆ)$/;
// Second words of a name: "Ramesh Kumar", "Kamla Devi".
const NAME_ENDS = set(['देवी', 'कुमार', 'कुमारी', 'सिंह', 'कौर', 'प्रसाद', 'लाल', 'राम', 'दास', 'चंद', 'चन्द', 'नाथ', 'बाई', 'बेगम', 'खातून', 'शर्मा', 'वर्मा', 'यादव', 'ठाकुर', 'मीणा', 'पटेल', 'गुप्ता', 'जोशी', 'दहिया', 'सिद्दीक़ी', 'सिद्दीकी', 'अहमद', 'खान', 'ख़ान', 'मलिक']);

// ---------- names in Roman letters ----------

// Names go on the sheet in Roman letters, as Claude writes them. Devanagari is read letter by
// letter, and the short "a" a Hindi speaker does not say is dropped, as in कमला, "Kamla": at
// the end of a word, and between two letters that both keep their vowel. Kannada says every
// vowel, so nothing is dropped there.
const CONSONANT = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
  ಕ: 'k', ಖ: 'kh', ಗ: 'g', ಘ: 'gh', ಙ: 'n', ಚ: 'ch', ಛ: 'chh', ಜ: 'j', ಝ: 'jh', ಞ: 'n', ಟ: 't', ಠ: 'th', ಡ: 'd', ಢ: 'dh', ಣ: 'n', ತ: 'th', ಥ: 'th', ದ: 'd', ಧ: 'dh', ನ: 'n', ಪ: 'p', ಫ: 'ph', ಬ: 'b', ಭ: 'bh', ಮ: 'm', ಯ: 'y', ರ: 'r', ಱ: 'r', ಲ: 'l', ಳ: 'l', ವ: 'v', ಶ: 'sh', ಷ: 'sh', ಸ: 's', ಹ: 'h',
};
const WITH_DOT = { क: 'k', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y' };
const VOWEL = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
  ಅ: 'a', ಆ: 'a', ಇ: 'i', ಈ: 'i', ಉ: 'u', ಊ: 'u', ಋ: 'ru', ಎ: 'e', ಏ: 'e', ಐ: 'ai', ಒ: 'o', ಓ: 'o', ಔ: 'au',
};
const SIGN = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
  'ಾ': 'a', 'ಿ': 'i', 'ೀ': 'i', 'ು': 'u', 'ೂ': 'u', 'ೃ': 'ru', 'ೆ': 'e', 'ೇ': 'e', 'ೈ': 'ai', 'ೊ': 'o', 'ೋ': 'o', 'ೌ': 'au',
};
const NO_VOWEL = new Set(['्', '್']);
const NASAL = new Set(['ं', 'ँ', 'ಂ']);
const LIPS = new Set(['p', 'ph', 'b', 'bh', 'm']);

function romanWord(word) {
  if (!/[ऀ-ॿಀ-೿]/.test(word)) return word;
  const kannada = /[ಀ-೿]/.test(word);
  // One entry per letter: its consonant, its vowel, and whether that vowel is only the
  // short "a" every consonant carries (`own`), which Hindi often leaves unsaid.
  const letters = [];
  for (const ch of word.normalize('NFC')) {
    const last = letters.at(-1);
    if (CONSONANT[ch]) letters.push({ c: CONSONANT[ch], v: 'a', own: true, base: ch });
    else if (ch === '़' && last?.base && WITH_DOT[last.base]) last.c = WITH_DOT[last.base];
    else if (VOWEL[ch]) letters.push({ c: '', v: VOWEL[ch] });
    else if (SIGN[ch] && last) Object.assign(last, { v: SIGN[ch], own: false });
    else if (NO_VOWEL.has(ch) && last) Object.assign(last, { v: '', own: false, joined: true });
    else if (NASAL.has(ch) && last) last.nasal = true;
    else if (ch === 'ः' && last) last.v += 'h';
  }
  if (!kannada) {
    for (let i = letters.length - 1; i > 0; i -= 1) {
      const l = letters[i];
      if (!l.own || l.nasal || letters[i - 1].joined) continue; // मित्र, चंद्र keep their last "a"
      let next = i + 1; // the next letter that is said with a vowel, past a cluster as in हरप्रीत
      while (letters[next]?.joined) next += 1;
      if (next === letters.length || (letters[i - 1].v && !letters[i - 1].nasal && letters[next].v)) l.v = '';
    }
  }
  return letters.map((l, i) => `${l.c}${l.v}${l.nasal ? (LIPS.has(letters[i + 1]?.c) ? 'm' : 'n') : ''}`).join('');
}

// A heard name in Roman letters, each word with a capital: "रमेश कुमार" is "Ramesh Kumar".
export function roman(name) {
  return String(name).split(/\s+/).filter(Boolean).map(romanWord).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Two spellings of one first name, as speech to text or Claude may write it, come out the
// same: "Pooja" and "Puja", "Kamala" and "Kamla", "Pharaj" and "Faraz".
const nameKey = (name) => String(name).toLowerCase().trim().split(/\s+/)[0]
  .replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y$/, 'i')
  .replace(/(?!^)a/g, '').replace(/(.)\1+/g, '$1');

// ---------- reading a line ----------

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’.-][\p{L}\p{M}\p{N}]+)*/gu;

// The words of a line, each with where it starts and ends, and whether a comma or full stop
// (`pause`) or only a full stop (`stop`) comes just before it.
function wordsOf(text) {
  const out = [];
  let at = 0;
  for (const m of String(text).matchAll(WORD)) {
    const gap = text.slice(at, m.index);
    const stop = /[।॥!?]/.test(gap) || /(^|[^.])\.(\s|$)/.test(gap);
    out.push({ raw: m[0], w: m[0].normalize('NFC').toLowerCase(), start: m.index, end: m.index + m[0].length, stop: stop || (at === 0 && m.index === 0), pause: stop || /[,;:—–]|\.\.\.|…/.test(gap) });
    at = m.index + m[0].length;
  }
  if (out[0]) Object.assign(out[0], { stop: true, pause: true });
  return out;
}

const has = (list, words) => list.some((w) => words.has(w.w));
const sentenceAt = (ws, i) => {
  let from = i;
  while (from > 0 && !ws[from].stop) from -= 1;
  let to = i + 1;
  while (ws[to] && !ws[to].stop) to += 1;
  return ws.slice(from, to);
};
const clauseAt = (ws, i) => {
  let from = i;
  while (from > 0 && !ws[from].pause) from -= 1;
  let to = i + 1;
  while (ws[to] && !ws[to].pause) to += 1;
  return ws.slice(from, to);
};
const phraseAt = (ws, i, phrase) => phrase.every((p, k) => ws[i + k]?.w === p && (k === 0 || !ws[i + k].pause));

const TENS = set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
const isNumber = (w) => digitsHeard(w) !== '';

// The age said at word i, as { value, end }: digits, one Hindi number word, or an English
// tens word with its unit ("twenty-four", "twenty four"). A second number straight after
// ("pachas pachpan") makes it a guess, and nothing is read.
function numberAt(ws, i) {
  const w = ws[i];
  if (!w) return null;
  let value = null;
  let end = i + 1;
  const two = ws[i + 1] && !ws[i + 1].pause && TENS.has(w.w) && /^[a-z]+$/.test(ws[i + 1].w) ? digitsHeard(`${w.w} ${ws[i + 1].w}`) : '';
  if (/^\d\d$/.test(two) && two[1] !== '0') {
    value = two;
    end = i + 2;
  } else if (/^\d{1,3}$/.test(digitsHeard(w.w))) value = digitsHeard(w.w);
  if (!value || /^0/.test(value) || Number(value) > 110) return null;
  if (ws[end] && !ws[end].pause && isNumber(ws[end].w)) return null;
  return { value: String(Number(value)), end };
}

// An age at word i that stands whole: the number, perhaps "saal", "ka", "hoon", and then a
// pause, "aur" or the end. "chhabbis saal ho gaye" is a stretch of time, not an age.
// Bare "hain"/"hai" ("hum char hain") is a family headcount, so `marked` needs an age unit or ka/ki/ke.
const AGE_CASE = set(['का', 'की', 'के', 'old', 'ka', 'ki', 'ke', 'ಆಯ್ತು']);
function ageAt(ws, i) {
  const number = numberAt(ws, i);
  if (!number) return null;
  let to = number.end;
  if (ws[to] && !ws[to].pause && AGE_UNIT.has(ws[to].w)) to += 1;
  while (ws[to] && !ws[to].pause && AGE_TAIL.has(ws[to].w)) to += 1;
  if (ws[to] && !ws[to].pause && !AND.has(ws[to].w)) return null;
  const said = ws.slice(i, to);
  return { value: number.value, from: i, to, marked: said.some((w) => AGE_UNIT.has(w.w) || AGE_CASE.has(w.w)) };
}

// An age is read only when nothing around it says no or roughly: "पैंतालीस ना, चौवन",
// "pachas ke aas-paas". A bare number followed by another number after a pause ("नौ, आठ, सात")
// is a spoken digit sequence, not an age.
function plainAge(ws, age) {
  const next = ws.slice(age.to).find((w) => w.pause);
  if (!age.marked && next && !next.stop && isNumber(next.w)) return false;
  return !has(clauseAt(ws, age.from), NOT) && !has(sentenceAt(ws, age.from), ROUGHLY) && !(next && NOT.has(next.w));
}

function nameWord(w) {
  if (NOT_NAME.has(w.w) || RELATION.has(w.w) || MINE.has(w.w) || HIS.has(w.w) || OF.has(w.w) || POSTPOSITIONS.has(w.w)
    || I.has(w.w) || IS.has(w.w) || HONORIFIC.has(w.w) || AND.has(w.w) || AGE_UNIT.has(w.w) || AGE_WORD.has(w.w)
    || NOT.has(w.w) || HEAD.has(w.w) || NAME.has(w.w) || YOUR.has(w.w) || WHO.has(w.w) || ENUMERATOR.has(w.w)
    || isNumber(w.w) || VERB_END.test(w.w) || /्$/u.test(w.raw)) return false;
  return /^[\p{Script=Devanagari}]{2,}$/u.test(w.raw) || /^[\p{Script=Kannada}]{2,}$/u.test(w.raw) || /^[A-Z][a-z]{2,}$/.test(w.raw);
}

// A name at word i, of one to three words, that stands whole. Returns { name, from, last, to,
// by }: `last` is its last word, `to` is past any "ji", and `by` is what follows it: 'pause'
// (or the end), 'and', 'age', or 'is' ("Pooja hai").
function nameAt(ws, i) {
  if (!ws[i] || !nameWord(ws[i])) return null;
  let last = i;
  const next = ws[i + 1];
  if (next && !next.pause && nameWord(next)) {
    const third = ws[i + 2];
    const fourth = ws[i + 3];
    if (third && !third.pause && nameWord(third) && (NAME_ENDS.has(third.w) || !fourth || fourth.pause || AND.has(fourth.w) || ageAt(ws, i + 3))) {
      last = i + 2;
    } else if (NAME_ENDS.has(next.w) || !third || third.pause || AND.has(third.w) || ageAt(ws, i + 2) || (IS.has(third.w) && !HONORIFIC.has(third.w))) {
      last = i + 1;
    }
  }
  let to = last + 1;
  while (ws[to] && !ws[to].pause && HONORIFIC.has(ws[to].w)) to += 1;
  const after = ws[to];
  let by = null;
  if (!after || after.pause) by = 'pause';
  else if (AND.has(after.w)) by = 'and';
  else if (ageAt(ws, to)) by = 'age';
  else if (IS.has(after.w)) by = 'is';
  if (!by) return null;
  return { name: ws.slice(i, last + 1).map((w) => w.raw).join(' '), from: i, last, to, by };
}

// ---------- the people on the sheet ----------

// The one person on the sheet a heard name stands for: { id }, or { name } for someone new.
// A name two people could both have gives null, and nothing is filled for it.
function whoIs(persons, heard) {
  const key = nameKey(roman(heard));
  const hits = persons.filter((p) => p.name && !/^[([]/.test(p.name.trim()) && nameKey(p.name) === key);
  if (hits.length > 1) return null;
  return hits.length ? { id: hits[0].id } : { name: roman(heard) };
}

// Gathers the answers from one line by person, each with its quote. An answer already on the
// sheet is never written over, and two different answers for one field in one line cancel.
function gatherer(persons, text) {
  const found = new Map();
  const torn = new Set();
  const add = (who, field, value, quote, rule) => {
    if (!who || !value || !quote || !quoteFound(quote, text)) return;
    const person = who.id && persons.find((p) => p.id === who.id);
    if (person && String(person[field] ?? '').trim()) return;
    const key = who.id || `new:${nameKey(who.name)}`;
    if (!found.has(key)) found.set(key, { id: who.id || null, quotes: {}, unsure: [], rules: {} });
    const update = found.get(key);
    if (update[field] !== undefined && update[field] !== value) torn.add(`${key} ${field}`);
    if (update[field] !== undefined) return;
    update[field] = value;
    update.quotes[field] = quote;
    update.rules[field] = rule;
  };
  const updates = () => [...found.entries()].map(([key, update]) => {
    for (const field of Object.keys(update.rules)) {
      if (!torn.has(`${key} ${field}`)) continue;
      delete update[field];
      delete update.quotes[field];
      delete update.rules[field];
    }
    return update;
  }).filter((u) => Object.keys(u.rules).length && (u.id || u.name)); // someone new needs their name
  return { add, updates };
}

// ---------- the rules ----------

// Answers worked out from one heard line, for the easy fields only.
//   line:    { text, voice, person }. `voice` is the voice label ("enumerator", "family 2",
//            "family 2: Manoj") and `person` the id on the sheet that voice belongs to, if known.
//   before:  the lines heard just before it, oldest first, for the question it answers.
//   persons: the sheet.
// Returns { updates, speakers }. Each update is shaped like one of Claude's, for applyUpdates:
// { id, name?, <field>: value, quotes, unsure: [] }, with `rules` naming the rule behind each
// answer. `speakers` lists a family voice that said its own name, as Claude's reply does.
export function quickAnswers({ line, before = [], persons = [] }) {
  const text = String(line?.text ?? '');
  const voice = String(line?.voice ?? '').replace(/[[\]]/g, '').trim();
  const ws = wordsOf(text);
  const { add, updates } = gatherer(persons, text);
  const speakers = [];
  const none = { updates: [], speakers };
  if (!ws.length || /^enumerator/i.test(voice) || has(ws, ENUMERATOR)) return none;
  // With no voice labels, a question is taken to be the enumerator's.
  if (!voice && /\?/.test(text)) return none;

  // The question this line answers: the enumerator's last line, or with no voice labels the
  // last line that asked something. Only its last sentence counts.
  const askedIndex = [...before].reverse().findIndex((l) => (l.voice ? /^\[?enumerator/i.test(l.voice) : /\?/.test(l.text)));
  const asked = askedIndex >= 0 ? before[before.length - 1 - askedIndex] : null;
  const answeredBefore = askedIndex > 0; // a family line already answered after `asked`
  const question = asked ? (() => { const q = wordsOf(asked.text); return q.length ? sentenceAt(q, q.length - 1) : []; })() : [];
  const nameAsked = has(question, NAME) && has(question, YOUR);
  const headAsked = has(question, HEAD) && has(question, WHO) && !answeredBefore && !persons.some((p) => p.relation === 'head');

  // Who is speaking: the person the voice belongs to, or the name in its label.
  let speaker = null;
  if (line?.person && persons.some((p) => p.id === line.person)) speaker = { id: line.person };
  else if (/^family(?: \d+)?: /i.test(voice)) {
    const who = whoIs(persons, voice.replace(/^family(?: \d+)?: /i, ''));
    if (who?.id) speaker = who;
  }
  const relationOf = (who) => who?.id && persons.find((p) => p.id === who.id)?.relation;
  const nameFor = (who, name, rule) => add(who, 'name', who.id ? null : who.name, name.name, rule);

  // Checks if a person mentioned at word index `idx` is described as deceased, visiting, or
  // living away, either in that sentence or in an immediately following follow-up sentence.
  function isAway(idx, personName = '') {
    const sent = sentenceAt(ws, idx);
    if (has(sent, AWAY)) return true;
    const sentText = text.slice(sent[0].start, sent.at(-1).end);
    if (VISIT_OR_DEAD.test(sentText)) return true;
    if (AWAY_IN_PLACE.test(sentText) && !has(sent, HERE) && !sent.some((w) => ['स्कूल', 'कॉलेज', 'क्लास', 'कक्षा', 'घर', 'गाँव', 'गांव'].includes(w.w))) return true;
    if (MARRIED_OUT.test(sentText) && !has(sent, HERE)) return true;
    // Check next sentence in the turn if it starts with a pronoun or mentions the same person.
    const nextStart = ws.indexOf(sent.at(-1)) + 1;
    if (ws[nextStart]) {
      const nextSent = sentenceAt(ws, nextStart);
      const nextText = text.slice(nextSent[0].start, nextSent.at(-1).end);
      const sameKey = personName && nextSent.some((w) => nameKey(roman(w.raw)) === nameKey(roman(personName)));
      const startsPronoun = ['वो', 'वह', 'ये', 'ई', 'इनको', 'उनको', 'हमको', 'बस', 'दो', 'परसों', 'बीमारी'].includes(nextSent[0].w);
      if (startsPronoun || sameKey) {
        if (has(nextSent, AWAY) || VISIT_OR_DEAD.test(nextText)) return true;
        if (AWAY_IN_PLACE.test(nextText) && !has(nextSent, HERE) && !nextSent.some((w) => ['स्कूल', 'कॉलेज', 'क्लास', 'कक्षा', 'घर', 'गाँव', 'गांव'].includes(w.w))) return true;
        if (sameKey && MARRIED_OUT.test(nextText) && !has(nextSent, HERE)) return true;
      }
    }
    return false;
  }

  // "हम बक्सर, बिहार से।": a name followed by comma and a short "<Place> से" origin clause.
  function isPlaceOrigin(name) {
    if (name.by !== 'pause') return false;
    const next = ws[name.to];
    if (!next || next.stop) return false;
    const clause = clauseAt(ws, name.to);
    return clause.length <= 3 && ['से', 'तै', 'from'].includes(clause.at(-1).w);
  }

  // 1. Someone says their own name: "mera naam Sunita hai", "main Rohit, twenty-four", "hum
  //    hain, Ramesh Prasad", "my name is Asha", "ನಾನು ಶಿವಕುಮಾರ್". After "main" the name must be
  //    followed by a pause, or by "hoon" when the enumerator has just asked for it: "main
  //    padhti hoon" is not a name.
  let own = null;
  for (let i = 0; i < ws.length && !own; i += 1) {
    if (!ws[i].pause && !HEAD.has(ws[i - 1]?.w)) continue;
    let at = null;
    let strict = true;
    for (const phrase of NAME_IS) if (phraseAt(ws, i, phrase)) [at, strict] = [i + phrase.length, false];
    for (const phrase of I_AM) if (at === null && phraseAt(ws, i, phrase)) at = i + phrase.length;
    if (at === null && I.has(ws[i].w) && !SEVERAL.has(ws[i + 1]?.w)) {
      at = i + 1;
      while (ws[at] && !ws[at].pause && ['ही', 'तो', 'हूँ', 'हूं', 'हैं', 'हईं', 'हई', 'हिअइ', 'बानी'].includes(ws[at].w)) at += 1;
      // "main, meri patni ...": a list of the household, not a name.
      if (at === i + 1 && ws[at]?.pause) continue;
    }
    if (at === null || has(clauseAt(ws, i), NOT)) continue;
    const name = nameAt(ws, at);
    if (!name || (strict && name.by === 'is' && !nameAsked) || isAway(at, name.name) || isPlaceOrigin(name)) continue;
    const who = whoIs(persons, name.name);
    if (!who) continue;
    own = { ...name, who };
    nameFor(who, name, 'own name');
    ageAfter(name, who);
    speaker = who;
    if (/^family(?: \d+)?$/i.test(voice)) speakers.push({ voice, name: who.id ? persons.find((p) => p.id === who.id).name : who.name });
  }

  // 2. The head. The speaker says they are the head ("mukhiya main hoon", "main jagdish, ghar ka
  //    mukhiya", "ನಾನು ..., ಮನೆ ಯಜಮಾನ"), or answers "who is the head?" with "main ...".
  let speakerIsHead = relationOf(speaker) === 'head';
  if (speaker && !persons.some((p) => p.relation === 'head')) {
    for (let i = 0; i < ws.length; i += 1) {
      if (!HEAD.has(ws[i].w)) continue;
      const sentence = sentenceAt(ws, i);
      const me = sentence.find((w) => I.has(w.w));
      if (!me || has(sentence, HIS) || has(sentence, NOT) || sentence.some((w) => RELATION.has(w.w))) continue;
      const [from, to] = [Math.min(ws.indexOf(me), i), Math.max(ws.indexOf(me), i)];
      speakerIsHead = true;
      add(speaker, 'relation', 'head', text.slice(ws[from].start, ws[to].end), 'head: says so');
    }
  }
  if (headAsked && !has(sentenceAt(ws, 0), NOT) && own && I.has(ws[0].w) && own.from <= 3 && !sentenceAt(ws, 0).some((w) => RELATION.has(w.w))) {
    speakerIsHead = true;
    add(speaker, 'relation', 'head', text.slice(ws[0].start, ws[own.last].end), 'head: answers');
  }
  const speakerIsWife = relationOf(speaker) === 'wife';
  const othersAt = []; // where someone other than the speaker was named

  // 3. A relation word and a name: "meri gharwali Santosh", "beta Rakesh, chhabbis ka", "uski
  //    patni Pooja", "ನನ್ನ ಹೆಂಡತಿ ಲಕ್ಷ್ಮಮ್ಮ". The word gives the sex, and for a husband or wife
  //    the marital status. When the head says "my", or the head's wife does, it also gives
  //    the relation to the head. "aao beti, baitho" names nobody, so nothing is read.
  for (let i = 0; i < ws.length; i += 1) {
    const relation = RELATION.get(ws[i].w);
    if (!relation) continue;
    let k = i;
    while (k > 0 && !ws[k].pause && (BEFORE_RELATION.has(ws[k - 1].w) || BOTH.has(ws[k - 1].w))) k -= 1;
    const owner = k > 0 && !ws[k].pause ? ws[k - 1].w : null;
    const mine = owner === null || MINE.has(owner);
    if (owner !== null && !mine && !HIS.has(owner) && !OF.has(owner)) continue;
    let at = i + 1;
    while (ws[at] && !ws[at].pause && (IS.has(ws[at].w) || HONORIFIC.has(ws[at].w))) at += 1; // "meri patni hai, Kamla Devi", "amma ji Kalawati"
    if (!ws[at] || ws[at].stop || (ws[at].pause && !IS.has(ws[at - 1]?.w))) continue;
    const first = nameAt(ws, at);
    if (!first || isAway(i, first.name)) continue;
    const names = [first];
    // "dono beta Ramesh aa Rakesh": one plural word for two names.
    if (ws.slice(k, i).some((w) => BOTH.has(w.w)) && first.by === 'and') {
      const second = nameAt(ws, first.to + 1);
      if (second && !isAway(i, second.name)) names.push(second);
    }
    const from = owner === null ? k : k - 1;
    for (const name of names) {
      othersAt.push(name.from);
      const who = whoIs(persons, name.name);
      if (!who) continue;
      const quote = name === first ? text.slice(ws[from].start, ws[name.last].end) : `${text.slice(ws[from].start, ws[i].end)}...${name.name}`;
      nameFor(who, name, 'relation word');
      add(who, 'sex', relation.sex, quote, 'sex: relation word');
      if (relation.married) add(who, 'marital_status', 'currently married', quote, 'married: relation word');
      if (mine) {
        const toHead = speakerIsHead ? relation.head : speakerIsWife ? relation.wife : null;
        if (toHead) add(who, 'relation', toHead, quote, `relation: ${speakerIsHead ? 'head' : 'wife'} says my`);
        if (relation.married && toHead && speaker) add(speaker, 'marital_status', 'currently married', quote, 'married: my spouse');
      }
      ageAfter(name, who);
    }
  }

  // 3b. "<यह/ये/ई> <Name>, <owner> <relation>" ("ये मीना, मेरी wife, इकतालीस की") or
  //     "<own>, <owner> <relation>" ("मैं सुनीता, इनकी wife, इकतालीस की हूँ").
  for (let i = 0; i < ws.length; i += 1) {
    let name = null;
    let who = null;
    let quoteStart = ws[i].start;
    if (own && i === own.from) {
      name = own;
      who = own.who;
    } else if (ws[i].pause && ['यह', 'ये', 'ई', 'वह', 'वो'].includes(ws[i].w)) {
      name = nameAt(ws, i + 1);
      if (!name || name.by !== 'pause' || isAway(i, name.name)) continue;
      who = whoIs(persons, name.name);
      quoteStart = ws[i + 1].start;
    }
    if (!name || !who || !ws[name.to] || ws[name.to].stop) continue;
    const relClause = clauseAt(ws, name.to);
    if (has(relClause, NOT) || has(relClause, AWAY) || ['यह', 'ये', 'ई', 'वह', 'वो'].includes(relClause[0]?.w)) continue;
    const relIdx = relClause.findIndex((w) => RELATION.has(w.w));
    if (relIdx <= 0 || relIdx !== relClause.length - 1) continue;
    let k = relIdx;
    while (k > 0 && BEFORE_RELATION.has(relClause[k - 1].w)) k -= 1;
    const owner = k > 0 ? relClause[k - 1].w : null;
    if (!owner || (!MINE.has(owner) && !HIS.has(owner))) continue;
    const relation = RELATION.get(relClause[relIdx].w);
    const mine = MINE.has(owner);
    if (!(own && i === own.from)) othersAt.push(name.from);
    const quote = text.slice(quoteStart, relClause[relIdx].end);
    if (!(own && i === own.from)) nameFor(who, name, 'relation after name');
    add(who, 'sex', relation.sex, quote, 'sex: relation word');
    if (relation.married) add(who, 'marital_status', 'currently married', quote, 'married: relation word');
    if (mine) {
      const toHead = speakerIsHead ? relation.head : speakerIsWife ? relation.wife : null;
      if (toHead) add(who, 'relation', toHead, quote, `relation: ${speakerIsHead ? 'head' : 'wife'} says my`);
      if (relation.married && toHead && speaker) add(speaker, 'marital_status', 'currently married', quote, 'married: my spouse');
    }
    const afterRel = ws.indexOf(relClause.at(-1)) + 1;
    if (ws[afterRel] && !ws[afterRel].stop) {
      const age = ageAt(ws, afterRel);
      if (age && age.marked && plainAge(ws, age)) {
        add(who, 'age', age.value, text.slice(ws[name.from].start, ws[age.to - 1].end), 'age: after relation');
      }
    }
  }

  // 4. An age with its person: after a name ("beta Rakesh, chhabbis ka"), or said of oneself
  //    ("main saintalis ka hoon", "meri umar pachas", "हम उनहत्तर के बानी", "I am 30", and in
  //    one's own introduction, "ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ, 61 ವರ್ಷ"), or for a person just named
  //    in the previous clause/sentence ("ये राकेश है, इसकी उम्र चौदह है", "ಮಗಳು ಕಾವ್ಯ... ಅವಳಿಗೆ 20 ವರ್ಷ").
  function ageAfter(name, who) {
    const age = ageAt(ws, name.to);
    if (age && plainAge(ws, age)) add(who, 'age', age.value, text.slice(ws[name.from].start, ws[age.to - 1].end), 'age: after name');
  }
  // Pronominal age ("इसकी उम्र चौदह है", "ಅವಳಿಗೆ 20 ವರ್ಷ") when one person was named right before.
  for (let i = 0; i < ws.length; i += 1) {
    if (!ws[i].pause || !JUST_THIS.has(ws[i].w)) continue;
    const hasAgeWord = AGE_WORD.has(ws[i + 1]?.w);
    const at = hasAgeWord ? (ws[i + 2] && IS.has(ws[i + 2].w) ? i + 3 : i + 2) : i + 1;
    if (!ws[at] || ws[at].pause) continue;
    const age = ageAt(ws, at);
    if (!age || !plainAge(ws, age) || (!hasAgeWord && !age.marked)) continue;
    // Only if one person was introduced earlier in this turn before i, with nobody else between.
    let target = null;
    if (own && own.last < i && !othersAt.some((n) => n > own.last && n < i) && !ws.slice(own.last + 1, i).some((w) => RELATION.has(w.w))) {
      const anyOther = othersAt.some((n) => n < i);
      if (!anyOther) target = { who: own.who, from: own.from };
    }
    if (!target) {
      const prevOthers = othersAt.filter((n) => n < i);
      if (prevOthers.length === 1 && (!own || own.last > i)) {
        const prevName = nameAt(ws, prevOthers[0]);
        const who = prevName && whoIs(persons, prevName.name);
        if (who) target = { who, from: prevOthers[0] };
      }
    }
    if (target) add(target.who, 'age', age.value, text.slice(ws[target.from].start, ws[age.to - 1].end), 'age: just named');
  }
  if (speaker) {
    for (let i = 0; i < ws.length; i += 1) {
      if (!ws[i].pause) continue;
      let at = null;
      let rule = null;
      if (I.has(ws[i].w) && !SEVERAL.has(ws[i + 1]?.w)) {
        at = i + 1;
        while (ws[at] && !ws[at].pause && ['ही', 'तो', 'भी'].includes(ws[at].w)) at += 1;
        rule = 'age: I am';
      } else if (MINE.has(ws[i].w) && AGE_WORD.has(ws[i + 1]?.w)) {
        at = ws[i + 2] && IS.has(ws[i + 2].w) ? i + 3 : i + 2;
        rule = 'age: my age';
      } else if (phraseAt(ws, i, ['i', 'am']) || phraseAt(ws, i, ["i'm"]) || phraseAt(ws, i, ['i', 'm'])) {
        at = phraseAt(ws, i, ["i'm"]) ? i + 1 : i + 2;
        rule = 'age: I am';
      }
      if (at === null || (at !== i && ws[at]?.pause && !I.has(ws[i].w))) continue;
      const age = ageAt(ws, at);
      if (!age || !plainAge(ws, age)) continue;
      // "hum do" is two people, and "main do bachchon ki maa" no age: after "main" an age needs
      // "saal" or "ka".
      if (rule === 'age: I am' && !age.marked) continue;
      add(speaker, 'age', age.value, text.slice(ws[i].start, ws[age.to - 1].end), rule);
    }
  }

  // 5. Sex from how the speaker talks about themselves, with "main", which unlike "hum" always
  //    agrees with the speaker: "main ghar sambhalti hoon", "main saintalis ka hoon".
  if (speaker) {
    for (let i = 0; i < ws.length; i += 1) {
      if (!['मैं', 'मै'].includes(ws[i].w) || !ws[i].pause) continue;
      const clause = clauseAt(ws, i);
      const start = clause.indexOf(ws[i]);
      let end = clause.findIndex((w, j) => j > start && ['कि', 'जो', 'जब', 'पर', 'लेकिन', 'क्योंकि'].includes(w.w));
      if (end < 0) end = clause.length;
      const verb = clause[end - 2];
      const aux = clause[end - 1];
      // One word between "main" and "hoon" may be a name, as in "main Sunita hoon".
      if (!verb || !aux || end - 2 <= start || (end - 2 === start + 1 && !['थी', 'था'].includes(aux.w)) || RELATION.has(verb.w)) continue;
      const afterNumber = numberAt(clause, end - 3) || (AGE_UNIT.has(clause[end - 3]?.w) && numberAt(clause, end - 4));
      let sex = null;
      if (['हूँ', 'हूं', 'थी', 'था'].includes(aux.w)) {
        if (/ती$/.test(verb.w) || ['रही', 'गई', 'गयी'].includes(verb.w) || (verb.w === 'की' && afterNumber)) sex = 'female';
        if (/ता$/.test(verb.w) || ['रहा', 'गया'].includes(verb.w) || (verb.w === 'का' && afterNumber)) sex = 'male';
        if (sex && aux.w === 'थी' && sex !== 'female') sex = null;
        if (sex && aux.w === 'था' && sex !== 'male') sex = null;
      }
      if (sex) add(speaker, 'sex', sex, text.slice(ws[i].start, aux.end), 'sex: how they speak');
    }
  }

  // 6. Clear yes/no answers to a yes/no question the enumerator just asked about one person:
  //    literate ("पढ़ी-लिखी हैं?", "Can read and write?", "ಓದಲು ಮತ್ತು ಬರೆಯಲು ಸಾಧ್ಯವೇ?"),
  //    digital_literate ("मोबाइल या इंटरनेट चला लेते हैं?", "Can use a mobile phone or the internet?"),
  //    or driving_licence ("ड्राइविंग लाइसेंस है?", "Is there a driving licence?").
  if (question.length && !answeredBefore && !/\?/.test(text) && !has(question, NOT) && !has(question, SEVERAL)) {
    const qText = question.map((w) => w.w).join(' ');
    let ynField = null;
    if (!PLURAL_Q.test(qText)) {
      if (/(पढ़ी-लिखी|पढ़े-लिखे|पढ़ा-लिखा|पढ़-लिख|पढ़ना-लिखना|पढ़ने-लिखने|साक्षर|padhi-likhi|padhe-likhe|padha-likha|padh-likh|padhna-likhna|literate|read and write|ಓದಲು ಮತ್ತು ಬರೆಯಲು|ಓದೋಕೆ|ಬರೆಯೋಕೆ)/.test(qText)
        && !/(कितना|कितनी|कहाँ|कहां|kitna|kitni|how much|where|class|ಎಷ್ಟು)/.test(qText)) ynField = 'literate';
      else if (/(चला|इस्तेमाल|उपयोग|chala|istemal|use|ಬಳಸಲು|ಬಳಸುತ್ತ)/.test(qText) && /(इंटरनेट|internet|स्मार्टफोन|मोबाइल|फोन|फ़ोन|mobile|phone|smartphone|ಫೋನ್|ಮೊಬೈಲ್|ಇಂಟರ್ನೆಟ್)/.test(qText)
        && !/(गाड़ी|नंबर|number|ಸಂಖ್ಯೆ)/.test(qText)) ynField = 'digital_literate';
      else if (/(लाइसेंस|licence|license|ಪರವಾನಗಿ|ಲೈಸೆನ್ಸ್)/.test(qText) && !/(नंबर|number|ಸಂಖ್ಯೆ)/.test(qText)) ynField = 'driving_licence';
    }
    if (ynField) {
      const named = persons.filter((p) => p.name && question.some((w) => nameKey(roman(w.raw)) === nameKey(p.name)));
      const addressedYou = has(question, YOU_WORDS);
      const target = named.length === 1 ? { id: named[0].id } : (!named.length && addressedYou && speaker?.id ? speaker : null);
      if (target && !ws.some((w) => RELATION.has(w.w))) {
        let idx = 0;
        let yn = null;
        if (YES.has(ws[idx]?.w)) {
          if (ws[idx].w === 'जी' && YES.has(ws[idx + 1]?.w) && !ws[idx + 1].pause) idx += 1;
          yn = 'yes';
        } else if (NO.has(ws[idx]?.w)) {
          yn = 'no';
        } else if (VOCATIVE.has(ws[idx]?.w) && ws[idx + 1]?.pause) {
          idx += 1;
          if (YES.has(ws[idx]?.w)) yn = 'yes';
          else if (NO.has(ws[idx]?.w)) yn = 'no';
        }
        // Reject mixed or qualified answers ("हाँ, पर ये नहीं", "नहीं, हाँ", "सिर्फ नाम").
        const rest = ws.slice(idx + 1);
        const mixed = (yn === 'yes' && (has(rest, NO) || has(ws, THUMB_OR_ONLY)))
          || (yn === 'no' && has(rest, set(['हाँ', 'हां', 'yes', 'ಹೌದು'])));
        const mentionsOther = persons.some((p) => p.id !== target.id && p.name && ws.some((w) => nameKey(roman(w.raw)) === nameKey(p.name)));
        if (yn && !mixed && !mentionsOther && (yn !== 'yes' || ws[idx].w !== 'जी' || ws[idx + 1]?.pause || !ws[idx + 1])) {
          const endIdx = VOCATIVE.has(ws[idx + 1]?.w) && !ws[idx + 1].pause ? idx + 1 : idx;
          add(target, ynField, yn, text.slice(ws[0].start, ws[endIdx].end), `yesno: ${ynField}`);
        }
      }
    }
  }

  return { updates: updates(), speakers };
}
