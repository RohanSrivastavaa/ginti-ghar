import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReply } from '../src/extract.js';
import { numberHider } from '../public/schema.js';

// The stretch is hidden the way extractChanges hides it before the call, and `set` is the
// answers a hand-written reply gives for one person. Claude is never called.
const check = (utterance, set, { context = '', show = '' } = {}) => {
  const numbers = numberHider();
  numbers.hide(context);
  numbers.hide(utterance);
  const reply = { enumerator_name: null, turns: [], speakers: [], updates: [{ id: 'p1', set }], remove_ids: [] };
  return checkReply(reply, { numbers, context, utterance, show }).updates[0];
};
const answer = (field, value, quote) => ({ field, quote, value, shown: null, sure: true });

test('a sure answer whose words were heard is not marked', () => {
  const person = check('[family] मेरा नाम रवि वर्मा है।', [answer('name', 'Ravi Verma', 'मेरा नाम रवि वर्मा है')]);
  assert.equal(person.name, 'Ravi Verma');
  assert.deepEqual(person.unsure, []);
  assert.deepEqual(person.quotes, { name: 'मेरा नाम रवि वर्मा है' });
  assert.deepEqual(person.checks, { name: { sure: true, quoted: true } });
});

test('an answer whose quote is not in what was heard goes unsure, and its quote is not shown', () => {
  const person = check('[family] मैं खेती करता हूँ।', [answer('occupation', 'farmer', 'मैं किसान हूँ')]);
  assert.equal(person.occupation, 'farmer');
  assert.deepEqual(person.unsure, ['occupation']);
  assert.deepEqual(person.quotes, {});
  assert.deepEqual(person.checks, { occupation: { sure: true, quoted: false } });
});

test('a mobile number with 9 digits goes unsure and fails its length check', () => {
  const person = check('[family] मोबाइल 98765 4321 है।', [answer('mobile', '<number 1: 9 digits>', 'मोबाइल <number 1: 9 digits>')]);
  assert.equal(person.mobile, '987654321');
  assert.deepEqual(person.unsure, ['mobile']);
  assert.deepEqual(person.checks.mobile, { sure: true, quoted: true, heard: true, length: false });
});

test('an Aadhaar number with a bad check digit fails its check digit check', () => {
  const person = check('[family] आधार 2345 6789 0123 है।', [answer('aadhaar', '<number 1: 12 digits>', 'आधार <number 1: 12 digits>')]);
  assert.equal(person.aadhaar, '234567890123');
  assert.deepEqual(person.unsure, ['aadhaar']);
  assert.deepEqual(person.checks.aadhaar, { sure: true, quoted: true, heard: true, length: true, checkDigit: false });
});

test('a number whose digits were never said goes unsure', () => {
  const person = check('[family] हाँ, मोबाइल है।', [answer('mobile', '9876543210', 'मोबाइल है')]);
  assert.equal(person.mobile, '9876543210');
  assert.deepEqual(person.unsure, ['mobile']);
  assert.deepEqual(person.checks.mobile, { sure: true, quoted: true, heard: false, length: true });
});

test('a value outside a field\'s fixed options is dropped, and the other answers stay', () => {
  const person = check('[family] मैं रवि, आदमी हूँ।', [answer('name', 'Ravi', 'मैं रवि'), answer('sex', 'man', 'आदमी हूँ')]);
  assert.equal(person.name, 'Ravi');
  assert.ok(!('sex' in person));
  assert.deepEqual(person.unsure, []);
  assert.deepEqual(Object.keys(person.quotes), ['name']);
  assert.deepEqual(Object.keys(person.checks), ['name']);
});

test('an answer whose value is a marker that was never issued is dropped', () => {
  const person = check('[family] मोबाइल 98765 43210 है।', [answer('mobile', '<number 2: 10 digits>', 'मोबाइल <number 1: 10 digits>')]);
  assert.ok(!('mobile' in person));
  assert.deepEqual(person.unsure, []);
  assert.deepEqual(person.quotes, {});
  assert.deepEqual(person.checks, {});
});

test('a hidden number comes back as digits in the value and as the spoken words in the quote', () => {
  const person = check('[family] मोबाइल है नौ आठ सात छह पाँच, चार तीन दो एक शून्य।', [answer('mobile', '<number 1: 10 digits>', 'मोबाइल है <number 1: 10 digits>')]);
  assert.equal(person.mobile, '9876543210');
  assert.equal(person.quotes.mobile, 'मोबाइल है नौ आठ सात छह पाँच, चार तीन दो एक शून्य');
  assert.deepEqual(person.unsure, []);
  assert.deepEqual(person.checks.mobile, { sure: true, quoted: true, heard: true, length: true });
});
