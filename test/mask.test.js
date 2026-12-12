import test from 'node:test';
import assert from 'node:assert/strict';
import { numberHider, hasMarker, digitsHeard } from '../public/schema.js';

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
