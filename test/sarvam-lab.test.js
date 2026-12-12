import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalise, numbersSaid, wordErrors, onlyScript, score, summarise, interval, withinBudget, roundUp, charge, refund, spent, OverBudget, ttsRupees, sttRupees, cutClips, languageOf } from '../lab/sarvam.js';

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

test('a number said as a whole word, in Hindi, Bhojpuri, Punjabi or English, compares equal to its digits', () => {
  assert.deepEqual(normalise('बावन साल, अड़तीस साल'), normalise('52 साल, 38 साल'));
  assert.deepEqual(normalise('सात दू, ਨੌਂ ਅੱਠ ਜ਼ੀਰੋ'), ['7', '2', '9', '8', '0']);
  assert.deepEqual(normalise('Rohit, twenty-four'), normalise('Rohit24'));
  assert.deepEqual(normalise('twenty'), ['2', '0']);
});

test('word errors count swapped, dropped and added words', () => {
  const said = ['मेरा', 'नाम', 'सुनीता', 'है'];
  assert.equal(wordErrors(said, said).errors, 0);
  const e = wordErrors(said, ['मेरा', 'नाम', 'सुमिता', 'है', 'जी']);
  assert.deepEqual([e.errors, e.swapped, e.dropped, e.added], [2, 1, 0, 1]);
  assert.deepEqual(e.heard, [true, true, false, true]);
  assert.deepEqual(e.pairs, [[0, 0], [1, 1], [2, 2], [3, 3], [-1, 4]]);
  assert.equal(wordErrors(said, []).dropped, 4);
});

test('of the alignments with the fewest errors, the one pairing the most words said with the same word heard is taken', () => {
  // Two swaps, or a drop and an add with one word paired: both are two errors.
  const e = wordErrors(['राम', 'आया'], ['आया', 'राम']);
  assert.equal(e.errors, 2);
  assert.deepEqual(e.heard.filter(Boolean).length, 1);
});

test('the word error rate and 1 minus it are taken after the same normalisation of both sides', () => {
  assert.equal(score('मेरा नाम सुनीता है।', 'मेरा नाम, सुनीता है').wer, 0);
  assert.equal(score('मेरा नाम सुनीता है।', 'मेरा नाम सुमिता है').accuracy, 0.75);
});

test('words added from elsewhere can take 1 minus the word error rate below zero, but not the aligned recall', () => {
  const result = score('मेरा नाम सुनीता है', 'मेरा नाम सुनीता है आज मौसम साफ़ रहा, कल बारिश');
  assert.equal(result.wer, 1.5);
  assert.equal(result.accuracy, -0.5);
  assert.equal(result.recall, 1);
});

test('an ID or phone number is ten or more digits in one line, said singly or in pairs, without a start given up', () => {
  const lines = ['नौ आठ सात... नहीं, फिर से। नौ आठ सात छह, पाँच चार, तीन दो एक शून्य।', 'बारह चौंतीस, छप्पन अठहत्तर, नब्बे बारह।', 'पचास-पचपन के आस-पास, 1975 में।'];
  assert.deepEqual(numbersSaid(lines).map((n) => n.digits), ['9876543210', '123456789012']);
});

test('a number said again, as when the enumerator reads it back, is marked and left out of the count', () => {
  const lines = ['मोबाइल नौ आठ सात छह पाँच चार तीन दो एक शून्य।', '9876543210, सही?'];
  assert.deepEqual(numbersSaid(lines).map((n) => n.again), [false, true]);
  const result = score(lines, 'मोबाइल 9876543210 9876543210 सही');
  assert.equal(result.numbers.count, 1);
  assert.deepEqual(result.readBacks, { count: 1, exact: 1 });
});

test('a number is heard exactly only with every digit right and none added', () => {
  const line = 'मोबाइल 98765 01234 है';
  assert.deepEqual(score(line, 'मोबाइल 9876501234 है').numbers, { count: 1, exact: 1, digits: 10, right: 10, added: 0, heard: ['9876501234'] });
  const wrong = score(line, 'मोबाइल 9876501284 है').numbers;
  assert.deepEqual([wrong.exact, wrong.right, wrong.added], [0, 9, 0]);
  const longer = score(line, 'मोबाइल 98765501234 है').numbers; // eleven digits heard for ten
  assert.deepEqual([longer.exact, longer.right, longer.added], [0, 10, 1]);
  const missed = score(line, 'मोबाइल है').numbers;
  assert.deepEqual([missed.exact, missed.right, missed.heard], [0, 0, ['']]);
});

test('the same word in Latin letters and in Devanagari is taken as only a difference of script', () => {
  assert.equal(onlyScript('अंकित', 'ankit'), true);
  assert.equal(onlyScript('school', 'स्कूल'), true);
  assert.equal(onlyScript('नंबर', 'number'), true);
  assert.equal(onlyScript('पीहू', 'tihu'), false); // misheard, and in the other script
  assert.equal(onlyScript('आइए', 'iia'), false); // no consonants to go by
  assert.equal(onlyScript('मेरा', 'मेरी'), false); // one script
  assert.equal(onlyScript('राम', 'rome'), true); // the same consonants: why it is only an estimate
});

test('word errors count the swaps that are only script', () => {
  assert.equal(score('राजेश वर्मा', 'Rajesh वर्मा').onlyScript, 1);
  assert.equal(score('राजेश वर्मा', 'रमेश वर्मा').onlyScript, 0);
});

test('words heard in letters other than Devanagari or Latin are counted', () => {
  assert.equal(score('मोहित बोल दे', 'મોહિત બોલ दे').otherLetters, 2);
  assert.equal(score('मोहित, mobile 98765', 'मोहित, mobile 98765').otherLetters, 0);
});

test('headline numbers count all households words, numbers and digits together, with an interval from resampling households', () => {
  const row = (errors, onlyScript, exact) => ({ words: 100, errors, matched: 100 - errors, onlyScript, otherLetters: 0,
    numbers: { count: 2, exact, digits: 20, right: 18 + exact, added: 2 - exact }, readBacks: { count: 1, exact: 1 } });
  const homes = [{ versions: { clean: row(4, 2, 2) } }, { versions: { clean: row(8, 2, 1), home: row(20, 5, 1) } }];
  const s = summarise(homes, () => 0.5);
  assert.equal(s.clean.households, 2);
  assert.deepEqual(s.clean.numbers, { count: 4, exact: 3, digits: 40, right: 39, added: 1 });
  assert.deepEqual(s.clean.readBacks, { count: 2, exact: 2 });
  assert.equal(s.clean['ID and phone numbers heard exactly (every digit right, none added)'].value, 0.75);
  assert.equal(s.clean['Normalised word error rate (WER)'].value, 0.06);
  assert.equal(s.clean['Word errors that look like only a change of script (estimate)'].value, 4 / 12);
  assert.equal(s.home.households, 1);
  assert.deepEqual(interval([1, 1, 1], (rows) => rows.length), [3, 3]);
});

test('a paid call is allowed up to the limit and refused past it', () => {
  assert.equal(withinBudget(49, 1, 50), true);
  assert.equal(withinBudget(49.5, 0.6, 50), false);
  assert.equal(withinBudget(0, 50.01, 50), false);
});

test('a price is rounded up to the next paisa', () => {
  assert.equal(roundUp(0.012), 0.02);
  assert.equal(roundUp(0.1), 0.1);
  assert.equal(roundUp(0.49), 0.49);
  assert.equal(roundUp(0.0001), 0.01);
});

test('a call is written down before it is sent, refused past the limit, and taken back out only when turned away', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sarvam-ledger-')), 'ledger.jsonl');
  const first = charge(file, 1, 0.6, { what: 'tts', household: 'h900' });
  assert.equal(spent(file), 0.6); // counted while it is still out, whatever comes back
  assert.throws(() => charge(file, 1, 0.6, { what: 'tts', household: 'h900' }), OverBudget);
  refund(file, first, 0.6, { what: 'tts', household: 'h900' });
  assert.equal(spent(file), 0);
  charge(file, 1, 0.6, { what: 'tts', household: 'h900' });
  assert.equal(spent(file, 'h900'), 0.6);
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
