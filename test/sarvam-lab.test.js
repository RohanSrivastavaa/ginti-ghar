import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, longNumbers, wordErrors, onlyScript, score, summarise, interval, withinBudget, ttsRupees, sttRupees, cutClips, languageOf } from '../lab/sarvam.js';

test('punctuation, dandas and case are ignored, and a hyphen splits two words', () => {
  assert.deepEqual(normalise('Mobile मेरा लिख लो। आस-पास, OK?'), ['mobile', 'मेरा', 'लिख', 'लो', 'आस', 'पास', 'ok']);
});

test('a word spelled with or without a nukta, chandrabindu or final halant is the same word', () => {
  assert.deepEqual(normalise('ज़रूर हूँ सन्'), normalise('जरूर हूं सन'));
});

test('a number compares equal whether written in digits, Devanagari digits, groups or digit words', () => {
  const said = normalise('98765 01234');
  assert.deepEqual(said, ['9', '8', '7', '6', '5', '0', '1', '2', '3', '4']);
  assert.deepEqual(normalise('9876501234'), said);
  assert.deepEqual(normalise('९८७६५ ०१२३४'), said);
  assert.deepEqual(normalise('नौ आठ सात छह पाँच ज़ीरो one two three चार'), said);
});

test('a number said as a whole word, in Hindi or English, compares equal to its digits', () => {
  assert.deepEqual(normalise('बावन साल, अड़तीस साल'), normalise('52 साल, 38 साल'));
  assert.deepEqual(normalise('Rohit, twenty-four'), normalise('Rohit24'));
  assert.deepEqual(normalise('twenty'), ['2', '0']);
});

test('word errors count swapped, dropped and added words', () => {
  const said = ['मेरा', 'नाम', 'सुनीता', 'है'];
  assert.equal(wordErrors(said, said).errors, 0);
  const e = wordErrors(said, ['मेरा', 'नाम', 'सुमिता', 'है', 'जी']);
  assert.deepEqual([e.errors, e.swapped, e.dropped, e.added], [2, 1, 0, 1]);
  assert.deepEqual(e.heard, [true, true, false, true]);
  assert.equal(wordErrors(said, []).dropped, 4);
});

test('words heard right is one minus the word error rate, after the same normalisation of both sides', () => {
  assert.equal(score('मेरा नाम सुनीता है।', 'मेरा नाम, सुनीता है').wordsRight, 1);
  assert.equal(score('मेरा नाम सुनीता है।', 'मेरा नाम सुमिता है').wordsRight, 0.75);
});

test('a long number is four or more digits given one by one, not an age or a range said in words', () => {
  assert.equal(longNumbers('पचास-पचपन, mobile 98765 01234').map(Number).join(''), '000001111111111');
  assert.equal(longNumbers('आधार एक दो तीन चार').map(Number).join(''), '01111');
  assert.equal(longNumbers('उम्र 45 साल').some(Boolean), false);
});

test('only the digits of a long number count as digits heard, and only where they were said', () => {
  assert.deepEqual(score('एक mobile number 98765 01234 है', 'एक mobile number 98765 01284 है').digits, { right: 9, total: 10 });
  assert.deepEqual(score('उम्र 45 साल', 'उम्र 45 साल').digits, { right: 0, total: 0 });
});

test('words added from elsewhere lower words heard right but not the share of words said that were heard', () => {
  const result = score('मेरा नाम सुनीता है', 'मेरा नाम सुनीता है आज मौसम साफ़ रहा');
  assert.equal(result.wordsRight, 0);
  assert.equal(result.saidHeard, 1);
});

test('the same word in Latin letters and in Devanagari is only a difference of script', () => {
  assert.equal(onlyScript('अंकित', 'ankit'), true);
  assert.equal(onlyScript('school', 'स्कूल'), true);
  assert.equal(onlyScript('नंबर', 'number'), true);
  assert.equal(onlyScript('पीहू', 'tihu'), false); // misheard, and in the other script
  assert.equal(onlyScript('आइए', 'iia'), false); // no consonants to go by
  assert.equal(onlyScript('मेरा', 'मेरी'), false); // one script
});

test('word errors count the swaps that are only script', () => {
  assert.equal(score('राजेश वर्मा', 'Rajesh वर्मा').onlyScript, 1);
  assert.equal(score('राजेश वर्मा', 'रमेश वर्मा').onlyScript, 0);
});

test('words heard in letters other than Devanagari or Latin are counted', () => {
  assert.equal(score('मोहित बोल दे', 'મોહિત બોલ दे').otherLetters, 2);
  assert.equal(score('मोहित, mobile 98765', 'मोहित, mobile 98765').otherLetters, 0);
});

test('headline numbers count all households words and digits together, with an interval from resampling households', () => {
  const row = (errors, onlyScript, right) => ({ words: 100, errors, wordsHeard: 100 - errors, onlyScript, otherLetters: 0, digits: { right, total: 10 } });
  const homes = [{ versions: { clean: row(4, 2, 10) } }, { versions: { clean: row(8, 2, 9), home: row(20, 5, 9) } }];
  const s = summarise(homes, () => 0.5);
  assert.equal(s.clean.households, 2);
  assert.deepEqual(s.clean.digits, { right: 19, total: 20 });
  assert.equal(s.clean['Words heard right (1 minus word error rate)'].value, 0.94);
  assert.equal(s.clean['Word errors that are only script'].value, 4 / 12);
  assert.equal(s.home.households, 1);
  assert.deepEqual(interval([1, 1, 1], (rows) => rows.length), [3, 3]);
});

test('a paid call is allowed up to the limit and refused past it', () => {
  assert.equal(withinBudget(49, 1, 50), true);
  assert.equal(withinBudget(49.5, 0.6, 50), false);
  assert.equal(withinBudget(0, 50.01, 50), false);
});

test('prices follow Sarvam: characters for speech, whole seconds of audio for text', () => {
  assert.equal(ttsRupees('a'.repeat(1000)), 2);
  assert.equal(ttsRupees('नमस्ते'), 0.012); // six characters
  assert.equal(sttRupees(60), 0.49);
  assert.equal(sttRupees(59.2), 0.49);
  assert.equal(sttRupees(120), 0.98);
});

test('a line is voiced in the language of its letters', () => {
  assert.equal(languageOf('Mobile मेरा लिख लो'), 'hi-IN');
  assert.equal(languageOf('ਸਤ ਸ੍ਰੀ ਅਕਾਲ'), 'pa-IN');
  assert.equal(languageOf('Okay, thank you.'), 'en-IN');
  assert.equal(languageOf('9876500012.'), 'hi-IN');
});

test('a recording is cut into clips at pauses as the app cuts it, the first one at a longer pause', () => {
  const rate = 16000;
  const sound = (seconds) => Float32Array.from({ length: seconds * rate }, (_, i) => 0.1 * Math.sin(i / 3));
  const quiet = (seconds) => new Float32Array(seconds * rate);
  const parts = [sound(3), quiet(1.2), sound(3), quiet(1)];
  const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (samples.set(p, at), at + p.length), 0);
  // The first clip waits for a second of quiet; the next cuts after half a second; the quiet end is dropped.
  assert.deepEqual(cutClips(samples, rate), [{ start: 0, end: 4 }, { start: 4, end: 7.7 }]);
});

test('a clip is cut at 25 seconds when nobody pauses', () => {
  const samples = Float32Array.from({ length: 30 * 16000 }, (_, i) => 0.1 * Math.sin(i / 3));
  assert.deepEqual(cutClips(samples), [{ start: 0, end: 25 }, { start: 25, end: 30 }]);
});
