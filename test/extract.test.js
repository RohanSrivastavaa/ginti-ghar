import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { checkReply, extractChanges } from '../src/extract.js';
import { KEYS, missingFor, numberHider } from '../public/schema.js';

// Nothing may reach Claude from a test, even if a stub below were missed.
process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';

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

// The requests extractChanges sends, caught by a stub in place of the library's parse, the
// way lab/claude.js catches them. Claude is never called.
const emptyReply = { stop_reason: 'end_turn', parsed_output: { enumerator_name: null, turns: [], speakers: [], updates: [], remove_ids: [] } };
const head = { id: 'p1', name: 'Ravi Verma', relation: 'head', shown: { name: 'रवि वर्मा' }, approved: true };
const firstStretch = { persons: [], context: '', utterance: '[enumerator] Main praganak hoon, mera naam Asha Singh hai.', enumerator: '' };
const laterStretch = { persons: [head], context: 'Main praganak hoon, mera naam Asha Singh hai.', utterance: '[family] Mera naam Ravi Verma hai.', enumerator: 'Asha Singh' };

test('the instructions are one block kept by Claude for an hour, the same at every stretch of a visit', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  await extractChanges(firstStretch);
  await extractChanges(laterStretch);
  const [first, later] = parse.mock.calls.map((call) => call.arguments[0]);
  for (const body of [first, later]) {
    assert.equal(body.tools, undefined);
    assert.equal(body.system.length, 1);
    assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral', ttl: '1h' });
    assert.equal(typeof body.messages[0].content, 'string'); // so the only cache mark is the one on the instructions
  }
  assert.equal(later.system[0].text, first.system[0].text);
  assert.equal(JSON.stringify(later.output_config), JSON.stringify(first.output_config)); // as sent, without the library's own parse function
  assert.equal(later.model, first.model);
  assert.equal(later.speed, first.speed);
});

test('the request keeps its keys, model, token limit, speed, effort, answer fields and message', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  await extractChanges(laterStretch);
  const body = parse.mock.calls[0].arguments[0];
  assert.deepEqual(Object.keys(body), ['model', 'max_tokens', 'system', 'output_config', 'messages', 'speed']);
  assert.equal(body.model, process.env.CLAUDE_MODEL || 'claude-fable-5-2');
  assert.equal(body.max_tokens, 16000);
  assert.equal(body.speed, 'fast');
  assert.equal(body.output_config.effort, 'low');
  // What Claude is asked to return.
  const { schema } = body.output_config.format;
  const answer = schema.properties.updates.items.properties.set.items;
  assert.deepEqual(Object.keys(schema.properties), ['enumerator_name', 'turns', 'speakers', 'updates', 'remove_ids']);
  assert.deepEqual(Object.keys(schema.properties.turns.items.properties), ['who', 'voice', 'text']);
  assert.deepEqual(Object.keys(answer.properties), ['field', 'quote', 'value', 'shown', 'sure']);
  assert.deepEqual(answer.properties.field.enum, KEYS);
  // What is screen-only stays out of the message, and each person carries their missing fields.
  const household = [{ id: 'p1', name: 'Ravi Verma', relation: 'head', missing: missingFor(head).map((f) => f.key) }];
  assert.deepEqual(body.messages, [{ role: 'user', content: JSON.stringify({ enumerator: 'Asha Singh', household, earlier: laterStretch.context, show_in: '', voice_labels: 'stretch', new: laterStretch.utterance }) }]);
});

test('when fast mode is turned away, the same request goes again at standard speed with the same cache mark', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async (body) => {
    if (body.speed === 'fast') throw new Anthropic.APIError(429, undefined, 'fast mode is busy', new Headers());
    return emptyReply;
  });
  const result = await extractChanges(laterStretch);
  assert.equal(parse.mock.callCount(), 2);
  const [fast, standard] = parse.mock.calls.map((call) => call.arguments[0]);
  const { speed, ...rest } = fast;
  assert.equal(speed, 'fast');
  assert.deepEqual(standard, rest);
  assert.equal(result.sent, laterStretch.utterance);
});
