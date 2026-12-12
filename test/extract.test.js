import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { checkReply, describeError, extractChanges } from '../src/extract.js';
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

// A stretch and a hand-written reply to it for the streamed reply. Its words hold quotes,
// braces and brackets, so the reader has to tell what is inside a string from what is not.
const streamStretch = {
  persons: [],
  context: 'नमस्ते जी।',
  utterance: '[family] मेरा नाम रवि वर्मा है। मैं "घर {का} [मुखिया]" हूँ। मैं खेती करता हूँ। यह मेरी पत्नी सुनीता है, उसका मोबाइल 98765 4321 है।',
  enumerator: 'Asha Singh',
};
const streamReply = {
  enumerator_name: null,
  turns: [{ who: 'family', voice: 'family', text: 'मेरा नाम रवि वर्मा है। मैं "घर {का} [मुखिया]" हूँ। मैं खेती करता हूँ। यह मेरी पत्नी सुनीता है, उसका मोबाइल <number 1: 9 digits> है।' }],
  speakers: [],
  updates: [
    { id: null, set: [answer('name', 'Ravi Verma', 'मेरा नाम रवि वर्मा है'), answer('relation', 'head', 'मैं "घर {का} [मुखिया]" हूँ'), answer('occupation', 'farmer', 'मैं किसान हूँ'), answer('sex', 'man', 'मेरा नाम रवि वर्मा')] },
    { id: null, set: [answer('name', 'Sunita', 'मेरी पत्नी सुनीता'), answer('relation', 'wife', 'मेरी पत्नी'), answer('mobile', '<number 1: 9 digits>', 'मोबाइल <number 1: 9 digits>')] },
  ],
  remove_ids: [],
};

// Stands in for the library's stream: the reply is written out a few characters at a
// time, and `written` keeps how much of it had come when each answer was handed on.
const fakeStream = (reply, size, written) => {
  const text = JSON.stringify(reply);
  let at = 0;
  const listeners = [];
  return {
    on(event, listener) {
      if (event === 'text') listeners.push(listener);
      return this;
    },
    async finalMessage() {
      for (; at < text.length; at += size) for (const listener of listeners) listener(text.slice(at, at + size));
      return { stop_reason: 'end_turn', parsed_output: reply };
    },
    written: () => written?.push(text.slice(0, Math.min(at + size, text.length))),
  };
};

for (const size of [1, 7, 1000]) {
  test(`the streamed reply ends with the same changes as the plain one, written ${size} characters at a time`, async (t) => {
    t.mock.method(Anthropic.Messages.prototype, 'parse', async () => ({ stop_reason: 'end_turn', parsed_output: streamReply }));
    t.mock.method(Anthropic.Messages.prototype, 'stream', () => fakeStream(streamReply, size));
    const plain = await extractChanges(streamStretch);
    const early = [];
    const streamed = await extractChanges(streamStretch, (answer) => early.push(answer));
    assert.deepEqual(streamed, plain);
    // The early answers of each person, put together, are that person's update in the whole reply.
    const together = plain.updates.map(() => ({ unsure: [], quotes: {}, shown: {}, checks: {} }));
    for (const { person, update: { id, unsure, quotes, shown, checks, ...fields } } of early) {
      const into = together[person];
      Object.assign(into, { id, ...fields, unsure: [...into.unsure, ...unsure], quotes: { ...into.quotes, ...quotes }, shown: { ...into.shown, ...shown }, checks: { ...into.checks, ...checks } });
    }
    assert.deepEqual(together.map(({ id, unsure, quotes, shown, checks, ...fields }) => ({ id, ...fields, unsure, quotes, shown, checks })), plain.updates);
  });
}

test('each streamed answer has been through the checks, and one they drop is never streamed', async (t) => {
  t.mock.method(Anthropic.Messages.prototype, 'stream', () => fakeStream(streamReply, 3));
  const early = [];
  await extractChanges(streamStretch, (answer) => early.push(answer));
  assert.deepEqual(early.map(({ person, update }) => [person, Object.keys(update.checks)]), [[0, ['name']], [0, ['relation']], [0, ['occupation']], [1, ['name']], [1, ['relation']], [1, ['mobile']]]);
  const [name, relation, occupation, , , mobile] = early.map(({ update }) => update);
  assert.deepEqual(name, { id: null, name: 'Ravi Verma', unsure: [], quotes: { name: 'मेरा नाम रवि वर्मा है' }, shown: {}, checks: { name: { sure: true, quoted: true } } });
  assert.deepEqual(relation.quotes, { relation: 'मैं "घर {का} [मुखिया]" हूँ' });
  // Words that were never said turn the answer red, and are not shown.
  assert.deepEqual(occupation, { id: null, occupation: 'farmer', unsure: ['occupation'], quotes: {}, shown: {}, checks: { occupation: { sure: true, quoted: false } } });
  // A hidden number comes back as digits, and a 9-digit mobile number fails its length check.
  assert.equal(mobile.mobile, '987654321');
  assert.equal(mobile.quotes.mobile, 'मोबाइल 98765 4321');
  assert.deepEqual(mobile.unsure, ['mobile']);
  assert.deepEqual(mobile.checks.mobile, { sure: true, quoted: true, heard: true, length: false });
});

test('an answer is handed on as soon as its closing brace has been written', async (t) => {
  const written = [];
  let fake;
  t.mock.method(Anthropic.Messages.prototype, 'stream', () => (fake = fakeStream(streamReply, 1, written)));
  await extractChanges(streamStretch, () => fake.written());
  const answers = streamReply.updates.flatMap((u) => u.set).filter((c) => c.value !== 'man');
  assert.equal(written.length, answers.length);
  written.forEach((text, i) => assert.ok(text.endsWith(JSON.stringify(answers[i])), `answer ${i + 1} came before more of the reply was written`));
});

test('the streamed request is the plain request, and when fast mode is turned away it goes again at standard speed', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  await extractChanges(streamStretch);
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', (body) => {
    if (body.speed === 'fast') return { on() { return this; }, finalMessage: async () => { throw new Anthropic.APIError(429, undefined, 'fast mode is busy', new Headers()); } };
    return fakeStream(streamReply, 5);
  });
  const early = [];
  await extractChanges(streamStretch, (answer) => early.push(answer));
  assert.equal(stream.mock.callCount(), 2);
  const [fast, standard] = stream.mock.calls.map((call) => call.arguments[0]);
  assert.equal(JSON.stringify(fast), JSON.stringify(parse.mock.calls[0].arguments[0]));
  const { speed, ...rest } = fast;
  assert.equal(JSON.stringify(standard), JSON.stringify(rest));
  assert.equal(early.length, 6); // each answer once, from the request that was answered
});

const turnedAway = (status) => new Anthropic.APIError(status, undefined, `status ${status}`, new Headers());
const failures = {
  'busy (429)': turnedAway(429),
  'failing (500)': turnedAway(500),
  'unavailable (503)': turnedAway(503),
  'over capacity (529)': turnedAway(529),
  'unreachable': new Anthropic.APIConnectionError({ message: 'no route' }),
  'too slow': new Anthropic.APIUserAbortError(),
};
for (const [why, failure] of Object.entries(failures)) {
  test(`a fast request that is ${why} goes again at once at standard speed, each try with no retries of its own and a 30-second limit`, async (t) => {
    const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async (body) => {
      if (body.speed === 'fast') throw failure;
      return emptyReply;
    });
    await extractChanges(laterStretch);
    assert.equal(parse.mock.callCount(), 2);
    assert.equal(parse.mock.calls[1].arguments[0].speed, undefined);
    for (const call of parse.mock.calls) {
      const { maxRetries, timeout, signal } = call.arguments[1];
      assert.deepEqual({ maxRetries, timeout }, { maxRetries: 0, timeout: 30000 });
      assert.ok(signal instanceof AbortSignal);
    }
  });
}

for (const status of [401, 404, 413, 422]) {
  test(`a request turned away with ${status}, which standard speed would meet too, is not sent again`, async (t) => {
    const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => { throw turnedAway(status); });
    await assert.rejects(extractChanges(laterStretch), Anthropic.APIError);
    assert.equal(parse.mock.callCount(), 1);
  });
}

test('once an early answer has gone to the phone, a reply that breaks off is not sent again', async (t) => {
  const text = JSON.stringify(streamReply);
  const firstAnswer = text.indexOf('}', text.indexOf('"set":[')) + 1;
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', () => {
    const listeners = [];
    return {
      on(event, listener) { if (event === 'text') listeners.push(listener); return this; },
      async finalMessage() {
        for (const listener of listeners) listener(text.slice(0, firstAnswer));
        throw new Anthropic.APIError(undefined, { type: 'overloaded_error' }, 'overloaded', new Headers());
      },
    };
  });
  const early = [];
  await assert.rejects(extractChanges(streamStretch, (answer) => early.push(answer)), Anthropic.APIError);
  assert.equal(early.length, 1);
  assert.equal(stream.mock.callCount(), 1);
});

test('a try given up for taking too long is reported as Claude taking too long', () => {
  assert.deepEqual(describeError(new Anthropic.APIUserAbortError()), { status: 504, message: 'Claude took too long to answer. Try again in a moment.' });
});
