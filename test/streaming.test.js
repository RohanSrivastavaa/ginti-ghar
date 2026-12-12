import test from 'node:test';
import assert from 'node:assert/strict';
import { addAnswer, jsonLines } from '../public/voiceprints.js';
import { applyUpdates } from '../public/schema.js';

// One answer line as the server streams it, for a made-up household.
const line = (person, id, field, value, { unsure = false, quote = null } = {}) => ({
  person,
  update: { id, [field]: value, unsure: unsure ? [field] : [], quotes: quote ? { [field]: quote } : {}, shown: {}, checks: { [field]: { sure: !unsure, quoted: Boolean(quote) } } },
});

test('the answers of one person come together as one update, as in the whole reply', () => {
  const merged = [];
  addAnswer(merged, line(0, 'p1', 'age', '69', { quote: '69 के हो गईली' }));
  addAnswer(merged, line(0, 'p1', 'marital_status', 'currently married', { unsure: true }));
  addAnswer(merged, line(1, null, 'name', 'Sunita', { quote: 'मेरी पत्नी सुनीता' }));
  assert.deepEqual(merged, [
    { id: 'p1', age: '69', marital_status: 'currently married', unsure: ['marital_status'], quotes: { age: '69 के हो गईली' }, shown: {}, checks: { age: { sure: true, quoted: true }, marital_status: { sure: false, quoted: false } } },
    { id: null, name: 'Sunita', unsure: [], quotes: { name: 'मेरी पत्नी सुनीता' }, shown: {}, checks: { name: { sure: true, quoted: true } } },
  ]);
});

test('an answer Claude writes again takes the place of the earlier one, with its own red mark, words and checks', () => {
  const merged = [];
  addAnswer(merged, line(0, 'p1', 'relation', 'son', { unsure: true, quote: 'मेरा बेटा' }));
  addAnswer(merged, line(0, 'p1', 'relation', 'head'));
  assert.deepEqual(merged[0], { id: 'p1', relation: 'head', unsure: [], quotes: {}, shown: {}, checks: { relation: { sure: true, quoted: false } } });
});

test('a new person gets one row on the sheet however many of their answers come', () => {
  const persons = [{ id: 'p1', name: 'Jagdish Prasad', relation: 'head' }];
  const merged = [];
  addAnswer(merged, line(0, null, 'name', 'Kamla Devi'));
  addAnswer(merged, line(0, null, 'age', '63'));
  addAnswer(merged, line(0, null, 'relation', 'wife'));
  const preview = applyUpdates(persons, merged.filter(Boolean));
  assert.equal(preview.persons.length, 2);
  assert.deepEqual([preview.persons[1].name, preview.persons[1].age, preview.persons[1].relation], ['Kamla Devi', '63', 'wife']);
  assert.deepEqual(persons, [{ id: 'p1', name: 'Jagdish Prasad', relation: 'head' }]); // the sheet itself is left as it was
});

// The reply as bytes, cut into pieces of `size` bytes, as a network might deliver it.
const bodyOf = (text, size) => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
};

test('a streamed reply is read one object to a line without TextDecoderStream, even when a letter is split between pieces', async (t) => {
  t.mock.method(globalThis, 'TextDecoderStream', () => { throw new Error('TextDecoderStream is unavailable'); });
  const objects = [{ answer: line(0, null, 'name', 'रवि वर्मा') }, { answer: line(0, null, 'age', '38') }, { done: { updates: [], turns: [{ text: 'मैं रवि' }] } }];
  const text = `${objects.map((o) => JSON.stringify(o)).join('\n')}\n\n`;
  for (const size of [1, 2, 5, 1000]) {
    const read = [];
    for await (const object of jsonLines(bodyOf(text, size))) read.push(object);
    assert.deepEqual(read, objects, `in pieces of ${size} bytes`);
  }
  // A last line with no line end after it is read too.
  const read = [];
  for await (const object of jsonLines(bodyOf(JSON.stringify({ error: 'extract_failed', status: 504 }), 3))) read.push(object);
  assert.deepEqual(read, [{ error: 'extract_failed', status: 504 }]);
});

test('leaving the stream after the final line cancels the rest of its body', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"done":{"updates":[]}}\n'));
    },
    cancel() { cancelled = true; },
  });
  for await (const line of jsonLines(body)) {
    assert.deepEqual(line, { done: { updates: [] } });
    break;
  }
  assert.equal(cancelled, true);
});
