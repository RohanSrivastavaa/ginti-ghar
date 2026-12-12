import test from 'node:test';
import assert from 'node:assert/strict';
import { numberHider, hasMarker, digitsHeard, numberWasHeard, looksWrong, FIELDS } from '../public/schema.js';

test('a long number is hidden and comes back exactly', () => {
  const numbers = numberHider();
  const sent = numbers.hide('[family] मेरा मोबाइल 98765 43210 है, और आधार 1234 5678 9012।');
  assert.equal(sent, '[family] मेरा मोबाइल <number 1: 10 digits> है, और आधार <number 2: 12 digits>।');
  assert.equal(digitsHeard(sent.replace(/<[^>]*>/g, '')), ''); // no digit of either number is left to read
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876543210');
  assert.equal(numbers.restore('<number 2: 12 digits>'), '123456789012');
  assert.equal(numbers.restore(sent, 'said'), '[family] मेरा मोबाइल 98765 43210 है, और आधार 1234 5678 9012।');
});

test('ages, years and counts are left for Claude to read', () => {
  const numbers = numberHider();
  const text = 'उम्र 54 साल, 1990 से यहाँ हैं, 2 बेटे 1 बेटी, 8 km, 25 minute. पिन 2110';
  assert.equal(numbers.hide(text), text);
  assert.equal(numbers.count(), 0);
});

test('digits said as words, in pieces or with a pause are one number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('नौ आठ सात छह पाँच, चार तीन दो एक शून्य'), '<number 1: 10 digits>');
  assert.equal(numbers.hide('एक, चार, सात, दो... छह, शून्य, आठ, तीन... पाँच, नौ, एक, चार।'), '<number 2: 12 digits>।');
  assert.equal(numbers.hide('nine eight double seven, triple zero, one two'), '<number 3: 9 digits>');
  assert.equal(numbers.restore('<number 3: 9 digits>'), '987700012');
});

test('a sentence end or another voice starts a new number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('उम्र 54. मोबाइल 9876543210'), 'उम्र 54. मोबाइल <number 1: 10 digits>');
  assert.equal(numbers.hide('[family] 9876543210 [enumerator] 9876543210?'), '[family] <number 1: 10 digits> [enumerator] <number 1: 10 digits>?'); // the same number keeps its marker
  assert.equal(numbers.hide('[family 2] 98765'), '[family 2] 98765'); // the 2 in a voice label is not part of a number
});

test('a number already on the sheet gets the marker it has in the talk', () => {
  const numbers = numberHider();
  numbers.hide('mobile 9876543210');
  assert.equal(numbers.hide('9876543210'), '<number 1: 10 digits>');
  assert.equal(numbers.hide('none'), 'none');
  assert.equal(numbers.hide('XXXX XXXX 9012'), 'XXXX XXXX 9012');
});

test('a marker Claude made up is left as it is, so it can be dropped', () => {
  const numbers = numberHider();
  numbers.hide('9876543210');
  assert.equal(numbers.restore('<number 7: 10 digits>'), '<number 7: 10 digits>');
  assert.ok(hasMarker(numbers.restore('<number 7: 10 digits>')));
  assert.ok(!hasMarker(numbers.restore('<number 1: 10 digits>')));
});

test('six digits in a row are hidden, and five are not', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('पिन 98765'), 'पिन 98765');
  assert.equal(numbers.hide('987654'), '<number 1: 6 digits>');
  assert.equal(numbers.hide('mobile 98765-43210'), 'mobile <number 2: 10 digits>');
  assert.equal(numbers.hide('९८७६५ ४३२१०'), '<number 2: 10 digits>'); // Devanagari digits are the same number
  assert.equal(numbers.restore('<number 2: 10 digits>'), '9876543210');
});

test('digits said one word at a time are one number, in Hindi, Hinglish or English, and among digits', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('nau aath saat chhe paanch char teen do ek shunya'), '<number 1: 10 digits>');
  assert.equal(numbers.hide('nine eight seven six five four three two one zero'), '<number 1: 10 digits>');
  assert.equal(numbers.hide('98765 चार तीन दो एक शून्य'), '<number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>', 'said'), 'nau aath saat chhe paanch char teen do ek shunya');
  assert.equal(numbers.hide('मेरे पाँच बच्चे हैं'), 'मेरे पाँच बच्चे हैं');
});

test('English tens and teens are read as two digits each, and one by itself is left for Claude', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('ninety eight seventy six fifty four thirty two ten'), '<number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876543210');
  assert.equal(numbers.hide('age fifty four'), 'age fifty four');
});

test('"double" and "triple" repeat the next digit, in English and Hindi, and are hidden with it', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('नौ आठ डबल सात ट्रिपल शून्य एक दो'), '<number 1: 9 digits>');
  assert.equal(numbers.restore('<number 1: 9 digits>'), '987700012');
  assert.equal(numbers.hide('mobile 98 double 7 654321'), 'mobile <number 2: 10 digits>');
  assert.equal(numbers.restore('<number 2: 10 digits>'), '9877654321');
  assert.equal(numbers.hide('double nine eight seven six five four'), '<number 3: 7 digits>'); // the word "double" goes too
  assert.equal(digitsHeard('double room, 2 beds'), '2'); // "double" with no digit after it repeats nothing
});

test('a pause joins the pieces of a number, but a sentence end or another word splits it', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('98765… 43210'), '<number 1: 10 digits>');
  assert.equal(numbers.hide('98765 ... 43210'), '<number 1: 10 digits>');
  for (const text of ['98765. 43210', '98765। 43210', 'नंबर 98765? हाँ, 43210', '98765 और 43210']) assert.equal(numbers.hide(text), text);
  assert.equal(numbers.count(), 1);
});

test('a mobile said as five Hindi pairs is hidden as one 10 digit number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('[family] मोबाइल अठानवे छिहत्तर, चौवन बत्तीस दस है'), '[family] मोबाइल <number 1: 10 digits> है');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876543210');
  assert.equal(numbers.restore('<number 1: 10 digits>', 'said'), 'अठानवे छिहत्तर, चौवन बत्तीस दस');
});

test('an Aadhaar said as six Hindi pairs is hidden as one 12 digit number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('आधार बारह चौंतीस छप्पन अठहत्तर नब्बे बारह।'), 'आधार <number 1: 12 digits>।');
  assert.equal(numbers.restore('<number 1: 12 digits>'), '123456789012');
});

test('Hindi pairs in Roman spelling are hidden too, whatever the capitals', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('mobile Atthanve chhihattar chauvan battis das'), 'mobile <number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876543210');
});

test('Punjabi digit words in Gurmukhi are one number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('[family] ਮੇਰਾ ਨੰਬਰ ਨੌਂ ਅੱਠ ਸੱਤ ਛੇ ਪੰਜ, ਚਾਰ ਤਿੰਨ ਦੋ ਇੱਕ ਸਿਫ਼ਰ ਹੈ'), '[family] ਮੇਰਾ ਨੰਬਰ <number 1: 10 digits> ਹੈ');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876543210');
});

test('an age said as one pair word, or a count said as one Punjabi word, is left for Claude', () => {
  const numbers = numberHider();
  for (const text of ['उम्र चौवन साल', 'umar chauvan saal', 'उम्र 54 साल, बेटा बत्तीस का', 'ਦੋ ਬੱਚੇ']) assert.equal(numbers.hide(text), text);
  assert.equal(numbers.count(), 0);
});

test('pairs, single digit words and digits said together are one number', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('नौ आठ छिहत्तर पचपन चार तीन दो एक'), '<number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9876554321');
  assert.equal(numbers.hide('98 छिहत्तर 54, बत्तीस दस'), '<number 2: 10 digits>');
  assert.equal(numbers.restore('<number 2: 10 digits>'), '9876543210');
  assert.equal(numbers.hide('nau aath chhihattar chauvan teen do das'), '<number 2: 10 digits>'); // the same number keeps its marker
});

test('every Hindi word from 10 to 99 is read as its two digits', () => {
  const devanagari = `दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस
    बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस
    तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस
    चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास
    पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ
    साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर
    सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी
    अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी
    नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे`;
  const roman = `das gyarah barah terah chaudah pandrah solah satrah atharah unnis
    bees ikkis bais teis chaubis pachchis chhabbis sattais atthais untis
    tees iktis battis taintis chauntis paintis chhattis saintis adtis untalis
    chalis iktalis bayalis taintalis chavalis paintalis chhiyalis saintalis adtalis unchas
    pachas ikyavan bavan tirpan chauvan pachpan chhappan sattavan atthavan unsath
    - iksath basath tirsath chaunsath painsath chhiyasath sadsath adsath unhattar
    sattar ikhattar bahattar tihattar chauhattar pachhattar chhihattar sathattar athhattar unyasi
    assi ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi atthasi navasi
    nabbe ikyanve banve tiranve chauranve panchanve chhiyanve sattanve atthanve ninyanve`; // "saath" (60) is also "with", so it has no Roman spelling
  for (const words of [devanagari, roman]) {
    words.split(/\s+/).forEach((word, i) => {
      if (word !== '-') assert.equal(digitsHeard(word), String(10 + i), word);
    });
  }
});

test('the other common spellings of a pair word, and either way of typing a dotted letter, are read the same', () => {
  for (const word of ['अट्ठानवे', 'अठानवे', 'अट्ठानबे', 'athanve', 'atthaanve']) assert.equal(digitsHeard(word), '98', word);
  assert.equal(digitsHeard('अड़तीस'), '38'); // अड़तीस with ड़ as one letter
  assert.equal(digitsHeard('अड़तीस'), '38'); // and as ड with a dot
  assert.equal(digitsHeard('ज़ीरो'), '0'); // ज़ीरो with ज़ as one letter
  assert.equal(digitsHeard('ਸਿਫ਼ਰ ਸਿਫ਼ਰ'), '00'); // ਸਿਫ਼ਰ both ways
});

test('Roman words that are also everyday words are not read as numbers', () => {
  assert.equal(digitsHeard('mere saath bara beta rehta hai, tera naam?'), '');
  const numbers = numberHider();
  assert.equal(numbers.hide('mere saath 9876543210'), 'mere saath <number 1: 10 digits>');
});

test('a number said in pairs or in Punjabi can be checked against the sheet', () => {
  const heard = '[family] मोबाइल अठानवे छिहत्तर, चौवन बत्तीस दस';
  assert.ok(numberWasHeard('9876543210', heard));
  assert.ok(!numberWasHeard('9876543211', heard)); // one digit nobody said
  assert.ok(numberWasHeard('9876543210', 'ਨੌਂ ਅੱਠ ਸੱਤ ਛੇ ਪੰਜ ਚਾਰ ਤਿੰਨ ਦੋ ਇੱਕ ਸਿਫ਼ਰ'));
});

// Kept on purpose: "oh" is always a zero, so a number is never shown because an "oh" was left out.
// The price is that an "Oh," just before a number joins it, and the number turns red for its length.
test('"oh" is always read as a zero, so "Oh, 9876543210" is hidden whole and turns red for its eleven digits', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('Oh, 9876543210'), '<number 1: 11 digits>');
  assert.ok(looksWrong(FIELDS.find((f) => f.key === 'mobile'), numbers.restore('<number 1: 11 digits>')));
  assert.equal(digitsHeard('nine eight seven six five four three two one oh'), '9876543210');
  assert.equal(digitsHeard('nine eight double oh one'), '98001');
});

test('digits written in any Indian script are read as the same digits', () => {
  const scripts = {
    Gurmukhi: '੯੮੭੬੫੪੩੨੧੦',
    Bengali: '৯৮৭৬৫৪৩২১০',
    Gujarati: '૯૮૭૬૫૪૩૨૧૦',
    Odia: '୯୮୭୬୫୪୩୨୧୦',
    Tamil: '௯௮௭௬௫௪௩௨௧௦',
    Telugu: '౯౮౭౬౫౪౩౨౧౦',
    Kannada: '೯೮೭೬೫೪೩೨೧೦',
    Malayalam: '൯൮൭൬൫൪൩൨൧൦',
    'Ol Chiki': '᱙᱘᱗᱖᱕᱔᱓᱒᱑᱐',
    'Meetei Mayek': '꯹꯸꯷꯶꯵꯴꯳꯲꯱꯰',
    Urdu: '۹۸۷۶۵۴۳۲۱۰',
  };
  for (const [script, number] of Object.entries(scripts)) {
    assert.equal(digitsHeard(number), '9876543210', script);
    assert.ok(numberWasHeard('9876543210', `[family] ${number}`), script);
    assert.equal(numberHider().hide(number), '<number 1: 10 digits>', script);
  }
});

// Kept as it is on purpose: a comma can be a pause inside one number, and code cannot tell it from
// a comma between two numbers. This test only records today's rule.
test('numbers with only commas between them are joined, so three ages listed together are hidden as six digits', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('बच्चों की उम्र 10, 12, 14'), 'बच्चों की उम्र <number 1: 6 digits>');
  assert.equal(numbers.restore('<number 1: 6 digits>'), '101214');
});

test('a mobile said digit by digit in Kannada is hidden as one number, and its digits count as heard', () => {
  const heard = '[family] ನನ್ನ ಮೊಬೈಲ್ ಒಂಬತ್ತು ಎಂಟು ನಾಲ್ಕು ಐದು ಸೊನ್ನೆ, ಒಂದು ಎರಡು ಮೂರು ಆರು ಏಳು';
  const numbers = numberHider();
  assert.equal(numbers.hide(heard), '[family] ನನ್ನ ಮೊಬೈಲ್ <number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9845012367');
  assert.ok(numberWasHeard('9845012367', heard));
  assert.equal(digitsHeard('ಸೊನ್ನೆ ಶೂನ್ಯ ನಾಕು ಅಯ್ದು ಒಂಭತ್ತು'), '00459'); // other common spellings
});

test('a mobile said digit by digit in Roman Kannada is hidden as one number, and its digits count as heard', () => {
  const heard = 'nanna mobile Ombattu entu naalku aidu sonne, ondu eradu mooru nalku ombattu';
  const numbers = numberHider();
  assert.equal(numbers.hide(heard), 'nanna mobile <number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9845012349');
  assert.ok(numberWasHeard('9845012349', heard));
});

test('a mobile written in Kannada numerals is hidden as one number, and its digits count as heard', () => {
  const heard = '[family] ನನ್ನ ಮೊಬೈಲ್ ೯೮೪೫೦ ೧೨೩೪೫';
  const numbers = numberHider();
  assert.equal(numbers.hide(heard), '[family] ನನ್ನ ಮೊಬೈಲ್ <number 1: 10 digits>');
  assert.equal(numbers.restore('<number 1: 10 digits>'), '9845012345');
  assert.ok(numberWasHeard('9845012345', heard));
});

test('a Kannada sentence with one small number in it is left for Claude', () => {
  const numbers = numberHider();
  for (const text of ['ನನಗೆ ಮೂರು ಮಕ್ಕಳು', 'ಅವರ ವಯಸ್ಸು 54 ವರ್ಷ', 'ಅವರ ವಯಸ್ಸು ೫೪ ವರ್ಷ', 'nanage eradu makkalu']) assert.equal(numbers.hide(text), text);
  assert.equal(numbers.count(), 0);
});

test('Roman words that mean six or seven in Kannada but are everyday words elsewhere are not read as numbers', () => {
  assert.equal(digitsHeard('aaru vannu? deuta aru maa. elu, yelu'), '');
});

test('a number that starts with a spoken "oh" keeps it as a zero, so a six digit number said that way is still hidden', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('oh one two three four five'), '<number 1: 6 digits>');
  assert.equal(numbers.restore('<number 1: 6 digits>'), '012345');
  assert.equal(numbers.hide('ration card oh 12345'), 'ration card <number 1: 6 digits>');
  assert.equal(numbers.hide('Oh, one, two, three, four, five'), '<number 1: 6 digits>'); // without the "oh" it would be too short to hide
  assert.equal(numbers.hide('Oh, one two three four five six'), '<number 2: 7 digits>');
  assert.equal(numbers.restore('<number 2: 7 digits>'), '0123456');
});

// ಏಳು also means "get up". It is read as seven wherever it is: a stray seven next to a number can
// only hide that number or turn it red, while a seven left out could show a number to Claude.
test('ಏಳು is always read as seven, so a number said with it is hidden whole', () => {
  const numbers = numberHider();
  assert.equal(numbers.hide('98765 ಏಳು'), '<number 1: 6 digits>');
  assert.equal(numbers.hide('ಮೊಬೈಲ್ ಏಳು 987654321'), 'ಮೊಬೈಲ್ <number 2: 10 digits>');
  assert.equal(numbers.restore('<number 2: 10 digits>'), '7987654321');
  assert.equal(numbers.hide('ಮನೆ 12345, ಏಳು ಬೇಗ'), 'ಮನೆ <number 3: 6 digits> ಬೇಗ'); // "get up" beside a house number hides it too
  assert.equal(digitsHeard('ಆರು ಏಳು'), '67');
});

test('an English tens word never pairs with a Roman Kannada unit', () => {
  assert.equal(digitsHeard('ninety ondu'), '901');
  assert.equal(digitsHeard('ninety. ondu'), '901');
  assert.equal(digitsHeard('ninety-eight'), '98');
});

test('an English tens word pairs with the English or Hindi unit after it, whatever is between them, as on main', () => {
  assert.equal(digitsHeard('ninety ek'), '91');
  assert.equal(digitsHeard('ninety. ek'), '91');
  assert.equal(digitsHeard('ninety. one'), '91');
  const numbers = numberHider();
  assert.equal(numbers.hide('ID ninety – one two three four five'), 'ID <number 1: 6 digits>');
  assert.equal(numbers.restore('<number 1: 6 digits>'), '912345');
});

// Kept as it is on purpose, the same in every script: numbers with only spaces, commas or hyphens
// between them are one number, so a house number said just before a year is hidden with it.
test('a house number followed by a year is joined and hidden the same way in every script', () => {
  for (const text of ['house 12 1990', 'घर १२ १९९०', 'ਘਰ ੧੨ ੧੯੯੦', 'ಮನೆ ೧೨ ೧೯೯೦']) {
    assert.equal(numberHider().hide(text).split(' ').slice(1).join(' '), '<number 1: 6 digits>', text);
  }
});
