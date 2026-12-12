import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { checkReply, describeError, extractChanges } from '../src/extract.js';
import { KEYS, missingFor, numberHider } from '../public/schema.js';

// Nothing may reach Claude from a test, even if a stub below were missed.
process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';
// Most stubs use the original wire format. The default is tested with its own fixture.
process.env.EXTRACT_FORMAT = 'current';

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
const firstAnswerEnds = (text) => text.indexOf('}', text.indexOf('"set":[')) + 1;

// Stands in for the library's stream: the reply is written out a few characters at a
// time, and `written` keeps how much of it had come when each answer was handed on. With
// `hang`, it writes the reply up to `hang` characters, then waits until it is stopped, and
// fails the way the library does.
const fakeStream = (reply, size, { written, hang, options } = {}) => {
  const text = JSON.stringify(reply);
  let at = 0;
  const listeners = [];
  return {
    on(event, listener) {
      if (event === 'text') listeners.push(listener);
      return this;
    },
    async finalMessage() {
      const end = hang ?? text.length;
      for (; at < end; at += size) for (const listener of listeners) listener(text.slice(at, Math.min(at + size, end)));
      if (hang !== undefined) {
        await new Promise((resolve) => options.signal.addEventListener('abort', resolve));
        throw new Anthropic.APIUserAbortError();
      }
      return { stop_reason: 'end_turn', parsed_output: reply };
    },
    written: () => written?.push(text.slice(0, Math.min(at + size, text.length))),
  };
};
const streamed = async (stretch) => {
  const early = [];
  const result = await extractChanges(stretch, { onAnswer: (answer) => early.push(answer) });
  return { early, result };
};

for (const size of [1, 7, 1000]) {
  test(`the streamed reply ends with the same changes as the plain one, written ${size} characters at a time`, async (t) => {
    t.mock.method(Anthropic.Messages.prototype, 'parse', async () => ({ stop_reason: 'end_turn', parsed_output: streamReply }));
    t.mock.method(Anthropic.Messages.prototype, 'stream', () => fakeStream(streamReply, size));
    const plain = await extractChanges(streamStretch);
    const { early, result } = await streamed(streamStretch);
    assert.deepEqual(result, plain);
    // In a reply that fills each field once, the early answers of each person, put together,
    // are that person's update in the whole reply.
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
  const { early } = await streamed(streamStretch);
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
  t.mock.method(Anthropic.Messages.prototype, 'stream', () => (fake = fakeStream(streamReply, 1, { written })));
  await extractChanges(streamStretch, { onAnswer: () => fake.written() });
  const answers = streamReply.updates.flatMap((u) => u.set).filter((c) => c.value !== 'man');
  assert.equal(written.length, answers.length);
  written.forEach((text, i) => assert.ok(text.endsWith(JSON.stringify(answers[i])), `answer ${i + 1} came before more of the reply was written`));
});

test('the default writes answers before turns and preserves the checked reply on both paths', async (t) => {
  const { updates, ...rest } = streamReply;
  const reply = {
    updates: updates.map(({ id, set }) => ({
      id,
      set: set.map(({ field, quote, value, sure }) => ({ f: field, q: quote, v: value, s: sure })),
    })),
    ...rest,
  };
  reply.updates[0].set[0].d = 'रवि वर्मा';
  const expected = structuredClone(streamReply);
  expected.updates[0].set[0].shown = 'रवि वर्मा';
  const stretch = { ...streamStretch, show: 'hi' };
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => ({ stop_reason: 'end_turn', parsed_output: expected }));
  const old = await extractChanges(stretch);

  const savedFormat = process.env.EXTRACT_FORMAT;
  t.after(() => {
    if (savedFormat === undefined) delete process.env.EXTRACT_FORMAT;
    else process.env.EXTRACT_FORMAT = savedFormat;
  });
  delete process.env.EXTRACT_FORMAT;
  parse.mock.mockImplementation(async () => ({ stop_reason: 'end_turn', parsed_output: reply }));
  assert.deepEqual(await extractChanges(stretch), old);
  const leanRequest = parse.mock.calls[1].arguments[0];
  const schema = leanRequest.output_config.format.schema;
  assert.deepEqual(Object.keys(schema.properties), ['updates', 'enumerator_name', 'turns', 'speakers', 'remove_ids']);
  const item = schema.properties.updates.items.properties.set.items;
  assert.deepEqual(Object.keys(item.properties), ['f', 'q', 'v', 's', 'd']);
  assert.deepEqual(item.required, ['f', 'q', 'v', 's']);

  let fake;
  const written = [];
  const early = [];
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', () => (fake = fakeStream(reply, 1, { written })));
  const result = await extractChanges(stretch, { onAnswer: (answer) => { early.push(answer); fake.written(); } });
  assert.equal(JSON.stringify(stream.mock.calls[0].arguments[0]), JSON.stringify(leanRequest));
  assert.deepEqual(result, old);
  assert.equal(early.length, 6);
  assert.ok(written[0].endsWith(JSON.stringify(reply.updates[0].set[0])));
  assert.ok(written.every((prefix) => !prefix.includes('"turns"')));
  assert.deepEqual(early[0].update.shown, { name: 'रवि वर्मा' });
  assert.deepEqual(early.at(-1).update.unsure, ['mobile']);
});

test('only lean and current are accepted and invalid formats warn and use lean', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  const warn = t.mock.method(console, 'warn', () => {});
  const savedFormat = process.env.EXTRACT_FORMAT;
  t.after(() => { process.env.EXTRACT_FORMAT = savedFormat; });

  for (const format of ['lean', 'current', '', 'Lean', 'typo']) {
    process.env.EXTRACT_FORMAT = format;
    await extractChanges(firstStretch);
    const [request] = parse.mock.calls.at(-1).arguments;
    const { properties } = request.output_config.format.schema;
    assert.equal(Object.keys(properties)[0], format === 'current' ? 'enumerator_name' : 'updates');
  }
  assert.equal(warn.mock.callCount(), 3);
  for (const { arguments: [message] } of warn.mock.calls) assert.match(message, /Invalid EXTRACT_FORMAT/);
});

test('a field Claude writes twice is streamed twice, as it is written, and the whole reply keeps the second', async (t) => {
  const reply = { ...streamReply, updates: [{ id: null, set: [answer('name', 'Ravi Verma', 'मेरा नाम रवि वर्मा है'), answer('relation', 'son', 'मैं खेती करता हूँ', false), answer('relation', 'head', 'मैं "घर {का} [मुखिया]" हूँ')] }] };
  t.mock.method(Anthropic.Messages.prototype, 'stream', () => fakeStream(reply, 5));
  const { early, result } = await streamed(streamStretch);
  // The first early answer for relation is not what the sheet keeps: only the whole reply counts.
  assert.deepEqual(early.map(({ update }) => update.relation).filter(Boolean), ['son', 'head']);
  assert.equal(result.updates[0].relation, 'head');
});

test('the plain request keeps the library\'s own limits of a minute and one more try, and goes with only a signal', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  await extractChanges(laterStretch);
  const [call] = parse.mock.calls;
  assert.deepEqual(Object.keys(call.arguments[1]), ['signal']);
  assert.equal(call.this._client.timeout, 60000);
  assert.equal(call.this._client.maxRetries, 1);
});

for (const status of [400, 403, 429, 529]) {
  test(`a fast request turned away with ${status} goes again at standard speed`, async (t) => {
    const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async (body) => {
      if (body.speed === 'fast') throw new Anthropic.APIError(status, undefined, `status ${status}`, new Headers());
      return emptyReply;
    });
    await extractChanges(laterStretch);
    assert.equal(parse.mock.callCount(), 2);
    assert.equal(parse.mock.calls[1].arguments[0].speed, undefined);
  });
}

const notAgain = {
  'a rejected key (401)': new Anthropic.APIError(401, undefined, 'status 401', new Headers()),
  'a failure (500)': new Anthropic.APIError(500, undefined, 'status 500', new Headers()),
  'an outage (503)': new Anthropic.APIError(503, undefined, 'status 503', new Headers()),
  'no connection': new Anthropic.APIConnectionError({ message: 'no route' }),
};
for (const [why, failure] of Object.entries(notAgain)) {
  test(`a fast request that meets ${why} is not sent again at standard speed`, async (t) => {
    const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => { throw failure; });
    await assert.rejects(extractChanges(laterStretch), failure.constructor);
    assert.equal(parse.mock.callCount(), 1);
  });
}

test('the streamed request is the plain request, with a stop signal of its own', async (t) => {
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async () => emptyReply);
  await extractChanges(streamStretch);
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', () => fakeStream(streamReply, 5));
  await streamed(streamStretch);
  const [body, options] = stream.mock.calls[0].arguments;
  assert.equal(JSON.stringify(body), JSON.stringify(parse.mock.calls[0].arguments[0]));
  assert.deepEqual(Object.keys(options), ['signal']);
  assert.ok(options.signal instanceof AbortSignal);
});

// Runs a stretch whose fast try writes the reply up to `hang` characters and then never
// finishes, with the clock under the test's control. The standard try answers in full.
async function slowFastTry(t, hang) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', (body, options) => fakeStream(streamReply, 5, body.speed === 'fast' ? { hang, options } : {}));
  const early = [];
  const running = extractChanges(streamStretch, { onAnswer: (answer) => early.push(answer) }).then((result) => ({ result }), (error) => ({ error }));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  t.mock.timers.tick(59999);
  await settle();
  const stillWaiting = stream.mock.callCount() === 1 && !stream.mock.calls[0].arguments[1].signal.aborted;
  t.mock.timers.tick(1);
  return { stillWaiting, stream, early, ...(await running) };
}

test('a streamed fast try with no answer after 60 seconds is given up and goes again at standard speed', async (t) => {
  const { stillWaiting, stream, early, result } = await slowFastTry(t, 0);
  assert.ok(stillWaiting, 'the try was given up before 60 seconds');
  assert.equal(stream.mock.callCount(), 2);
  assert.equal(stream.mock.calls[1].arguments[0].speed, undefined);
  assert.equal(early.length, 6); // each answer once, from the standard try
  assert.equal(result.updates.length, 2);
});

test('a streamed try that runs out of time after an answer has gone out is not sent again, and says Claude did not answer in time', async (t) => {
  const { stillWaiting, stream, early, error } = await slowFastTry(t, firstAnswerEnds(JSON.stringify(streamReply)));
  assert.ok(stillWaiting, 'the try was given up before 60 seconds');
  assert.equal(stream.mock.callCount(), 1);
  assert.equal(early.length, 1);
  assert.deepEqual(describeError(error), { status: 504, message: 'Claude did not answer in time.' });
});

test('once an early answer has gone out, a reply that breaks off is not sent again, even with a status that would send it', async (t) => {
  const text = JSON.stringify(streamReply);
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', () => {
    const listeners = [];
    return {
      on(event, listener) { if (event === 'text') listeners.push(listener); return this; },
      async finalMessage() {
        for (const listener of listeners) listener(text.slice(0, firstAnswerEnds(text)));
        throw new Anthropic.APIError(529, undefined, 'overloaded', new Headers());
      },
    };
  });
  const early = [];
  await assert.rejects(extractChanges(streamStretch, { onAnswer: (answer) => early.push(answer) }), Anthropic.APIError);
  assert.equal(early.length, 1);
  assert.equal(stream.mock.callCount(), 1);
});

test('a stop signal stops a plain request to Claude, and it is not sent again', async (t) => {
  const stop = new AbortController();
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', (body, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()));
  }));
  const running = extractChanges(laterStretch, { signal: stop.signal });
  stop.abort();
  await assert.rejects(running, Anthropic.APIUserAbortError);
  assert.equal(parse.mock.callCount(), 1);
  assert.equal(parse.mock.calls[0].arguments[1].signal.aborted, true);
});

test('a stop signal stops a streamed request to Claude, and it is not sent again', async (t) => {
  const stop = new AbortController();
  const stream = t.mock.method(Anthropic.Messages.prototype, 'stream', (body, options) => fakeStream(streamReply, 5, { hang: 0, options }));
  const running = extractChanges(streamStretch, { onAnswer: () => {}, signal: stop.signal });
  await new Promise((resolve) => setImmediate(resolve));
  stop.abort();
  await assert.rejects(running, Anthropic.APIUserAbortError);
  assert.equal(stream.mock.callCount(), 1);
});

// A plain try that never answers until it is stopped, as the library's call ends when its signal fires.
const neverAnswers = (body, options) => new Promise((resolve, fail) => options.signal.addEventListener('abort', () => fail(new Anthropic.APIUserAbortError())));

test('a stretch whose first try runs past the 110-second deadline is not tried again, and says Claude did not answer in time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', neverAnswers);
  const running = extractChanges(laterStretch);
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(109999);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(parse.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await assert.rejects(running, (error) => assert.deepEqual(describeError(error), { status: 504, message: 'Claude did not answer in time.' }) ?? true);
  assert.equal(parse.mock.callCount(), 1);
});

test('when fast mode is turned away, the standard try still ends by the same deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', async (body, options) => {
    if (body.speed === 'fast') throw new Anthropic.APIError(429, undefined, 'fast mode is busy', new Headers());
    return neverAnswers(body, options);
  });
  const running = extractChanges(laterStretch);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(parse.mock.callCount(), 2);
  t.mock.timers.tick(110000);
  await assert.rejects(running, (error) => describeError(error).status === 504);
});

test('a streamed stretch is stopped at the same deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let options;
  t.mock.method(Anthropic.Messages.prototype, 'stream', (body, given) => {
    options = given;
    return fakeStream(streamReply, 5, { hang: 0, options: given });
  });
  const running = extractChanges(streamStretch, { onAnswer: () => {} });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(110000);
  await assert.rejects(running, (error) => describeError(error).status === 504);
  assert.equal(options.signal.aborted, true);
});

test('a stretch past its deadline stops the plain call too, so no paid work goes on after the phone has its answer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const parse = t.mock.method(Anthropic.Messages.prototype, 'parse', neverAnswers);
  const running = extractChanges(laterStretch);
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(110000);
  await assert.rejects(running, (error) => describeError(error).status === 504);
  assert.equal(parse.mock.calls[0].arguments[1].signal.aborted, true);
});

test('only a failure on Claude\'s side is answered as one worth sending again', () => {
  for (const status of [500, 529]) assert.equal(describeError(new Anthropic.APIError(status, undefined, 'failed', new Headers())).status, 502, status);
  for (const status of [400, 403, 404]) assert.deepEqual(describeError(new Anthropic.APIError(status, undefined, 'refused', new Headers())), { status: 422, message: `Claude would not take this stretch (${status}).` });
});
