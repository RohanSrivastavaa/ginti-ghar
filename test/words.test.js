import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { piecesOf } from '../src/voiceprint.js';
import { addWords } from '../src/sarvam.js';
import { joinTurns, wordsHeard, transcriptOf } from '../public/voiceprints.js';

const RATE = 16000;
const PAD_SECONDS = 0.15;

// toWav in public/app.js, as a Buffer: what the phone sends.
function phoneWav(samples) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
  return Buffer.from(view.buffer);
}

// What byVoiceprint in public/app.js sends for a joined turn, cut from the clip's samples.
const phonePiece = (samples, turn) => phoneWav(samples.subarray(
  Math.max(0, Math.round((turn.start - PAD_SECONDS) * RATE)),
  Math.min(samples.length, Math.round((turn.end + PAD_SECONDS) * RATE)),
));

// Four seconds of made-up sound, and turns as the turn cutter gives them: the first starts too
// early to be padded in front, the second and fourth lie inside the turn before them, and the
// third ends too late to be padded behind.
const samples = Float32Array.from({ length: 4 * RATE }, (_, i) => 0.6 * Math.sin(i / 7) + 0.3 * Math.sin(i / 131));
const turns = [
  { start: 0.05, end: 1.2 },
  { start: 0.5, end: 1 },
  { start: 1.5, end: 3.95 },
  { start: 2, end: 3.9 },
];

test('Each turn sent from the server is the same WAV file, sample for sample, that the phone would send for it.', () => {
  const pieces = piecesOf(phoneWav(samples), turns);
  // Two voices: the phone joins each inner turn to the turn around it and sends two pieces.
  const joined = joinTurns(turns, [0, 1, 1, 0]);
  assert.deepEqual(pieces.map((piece) => piece.index), [0, 2]);
  assert.equal(pieces.length, joined.length);
  pieces.forEach((piece, i) => assert.ok(piece.wav.equals(phonePiece(samples, joined[i])), `piece ${i} differs`));
});

test('A turn wholly inside the turns before it is not sent for its words, as its sound is already in them.', () => {
  const nested = [{ start: 0.49, end: 6.6 }, { start: 0.49, end: 1.1 }, { start: 3, end: 6.6 }];
  const long = Float32Array.from({ length: 7 * RATE }, (_, i) => Math.sin(i / 9) / 2);
  assert.deepEqual(piecesOf(phoneWav(long), nested).map((piece) => piece.index), [0]);
});

// A stand-in for fetch, as Sarvam: it answers each request from `answer(language, audio)`
// after a short wait, and keeps what was sent and how many requests were open at once.
function standIn(t, answer) {
  const sarvam = { sent: [], open: 0, most: 0 };
  const sent = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const audio = Buffer.from(await init.body.get('file').arrayBuffer());
    sarvam.sent.push({ url: String(url), language: init.body.get('language_code'), model: init.body.get('model'), mode: init.body.get('mode'), audio });
    sarvam.open += 1;
    sarvam.most = Math.max(sarvam.most, sarvam.open);
    await delay(20);
    sarvam.open -= 1;
    const { status, body } = answer(audio);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = sent; });
  return sarvam;
}

test('Each turn goes to Sarvam at once, as the phone would send it with no language, and comes back with its words and language.', async (t) => {
  const pieces = piecesOf(phoneWav(samples), turns);
  const words = new Map([[pieces[0].wav.length, 'मेरा नाम रवि वर्मा है'], [pieces[1].wav.length, 'हाँ जी']]);
  const sarvam = standIn(t, (audio) => ({ status: 200, body: { transcript: words.get(audio.length), language_code: 'hi-IN' } }));
  const spent = [];
  const heard = await addWords(structuredClone(turns), pieces, 'made-up-key', (seconds) => spent.push(seconds));
  assert.equal(sarvam.sent.length, 2);
  assert.equal(sarvam.most, 2); // both were open together
  for (const [i, request] of sarvam.sent.entries()) {
    assert.equal(request.url, 'https://api.sarvam.ai/speech-to-text');
    assert.deepEqual([request.language, request.model, request.mode], ['unknown', 'saaras:v4', 'codemix']);
    assert.ok(request.audio.equals(pieces[i].wav));
  }
  assert.deepEqual(heard, [
    { ...turns[0], text: 'मेरा नाम रवि वर्मा है', language: 'hi-IN' },
    turns[1],
    { ...turns[2], text: 'हाँ जी', language: 'hi-IN' },
    turns[3],
  ]);
  // Each piece was counted against the speech budget for its own length.
  assert.deepEqual(spent, pieces.map((piece) => (piece.wav.length - 44) / (RATE * 2)));
});

test('At most four turns of a clip are with Sarvam at once, and each is counted just before it goes.', async (t) => {
  const long = Float32Array.from({ length: 20 * RATE }, (_, i) => Math.sin(i / 9) / 2);
  const many = Array.from({ length: 9 }, (_, i) => ({ start: i * 2, end: i * 2 + 1.5 }));
  const pieces = piecesOf(phoneWav(long), many);
  const events = [];
  const sarvam = standIn(t, () => {
    events.push('sent');
    return { status: 200, body: { transcript: 'haan', language_code: 'hi-IN' } };
  });
  const heard = await addWords(structuredClone(many), pieces, 'made-up-key', () => events.push('counted') > 0);
  assert.equal(sarvam.sent.length, 9);
  assert.equal(sarvam.most, 4);
  assert.equal(events.filter((event) => event === 'counted').length, 9);
  // Every sending was counted before it went.
  let ahead = 0;
  for (const event of events) {
    ahead += event === 'counted' ? 1 : -1;
    assert.ok(ahead >= 0);
  }
  assert.ok(heard.every((turn) => turn.text === 'haan'));
});

test('A reply from Sarvam that says it worked but has no transcript leaves the turn for the phone, which keeps the clip.', async (t) => {
  const pieces = piecesOf(phoneWav(samples), turns);
  standIn(t, (audio) => ({ status: 200, body: audio.length === pieces[0].wav.length ? {} : { transcript: null, language_code: 'hi-IN' } }));
  const heard = await addWords(structuredClone(turns), pieces, 'made-up-key', () => true);
  assert.ok(heard.every((turn) => !('text' in turn)));
});

test('A turn Sarvam fails on, or the speech budget has no room for, comes back without words, for the phone to send itself.', async (t) => {
  const pieces = piecesOf(phoneWav(samples), turns);
  const sarvam = standIn(t, () => ({ status: 503, body: { error: { code: 'internal_server_error' } } }));
  const failed = await addWords(structuredClone(turns), pieces, 'made-up-key', () => true);
  assert.equal(sarvam.sent.length, 2);
  assert.ok(failed.every((turn) => !('text' in turn)));

  const none = await addWords(structuredClone(turns), pieces, 'made-up-key', () => false);
  assert.equal(sarvam.sent.length, 2); // nothing more was sent
  assert.ok(none.every((turn) => !('text' in turn)));
});

test('Turns joined on the phone keep the words of each turn in them, leaving out a turn inside the one before.', () => {
  const said = [
    { start: 0, end: 4, text: 'aapka naam?', language: 'hi-IN' },
    { start: 1, end: 2 }, // inside the first: the server sends no words for it
    { start: 4.5, end: 6, text: 'Kamla', language: 'bho-IN' },
    { start: 6, end: 7, text: 'Devi', language: 'bho-IN' },
  ];
  assert.deepEqual(joinTurns(said, [0, 0, 1, 1]), [
    { start: 0, end: 4, voice: 0, heard: [{ text: 'aapka naam?', language: 'hi-IN', seconds: 4 }] },
    { start: 4.5, end: 7, voice: 1, heard: [{ text: 'Kamla', language: 'bho-IN', seconds: 1.5 }, { text: 'Devi', language: 'bho-IN', seconds: 1 }] },
  ]);
});

test('A joined turn missing the words of any turn in it has to be sent for its words by itself.', () => {
  const said = [
    { start: 0, end: 2, text: 'haan', language: 'hi-IN' },
    { start: 2.5, end: 4 }, // Sarvam failed on this one
    { start: 5, end: 6 },
    { start: 6.5, end: 8, text: 'ji', language: 'hi-IN' },
  ];
  const [first, second] = joinTurns(said, [0, 0, 1, 1]);
  assert.equal(first.heard, null);
  assert.equal('heard' in second, false);
  assert.equal(wordsHeard(first.heard, null, 3), null);
  assert.equal(wordsHeard(second.heard, null, 3), null);
});

test('Words fetched by the server stand for a joined turn only when it is one turn as the server cut it, so they are what the phone would have fetched.', () => {
  const one = joinTurns([{ start: 0, end: 4, text: 'aapka naam?', language: 'hi-IN' }, { start: 1, end: 2 }], [0, 1]);
  assert.deepEqual(wordsHeard(one[0].heard, null, 3), { text: 'aapka naam?', language: 'hi-IN' });
  // Two turns of one voice go up as one WAV file, gaps and all, as before.
  const two = joinTurns([{ start: 0, end: 4, text: 'hum', language: 'bho-IN' }, { start: 4.4, end: 8, text: 'kheti karila', language: 'bho-IN' }], [0, 0]);
  assert.equal(wordsHeard(two[0].heard, null, 3), null);
  assert.equal(wordsHeard(two[0].heard, 'bho-IN', 3), null);
});

test('A short turn of a voice whose language is known is sent again naming that language, as before.', () => {
  const short = [{ text: 'હા', language: 'gu-IN', seconds: 1.2 }];
  assert.equal(wordsHeard(short, 'bho-IN', 3), null);
  assert.equal(wordsHeard([{ text: 'haan', language: 'bho-IN', seconds: 1.2 }], 'bho-IN', 3), null);
  // The phone names no language for a voice it has not heard at length yet, and learns none from a short turn.
  assert.deepEqual(wordsHeard(short, undefined, 3), { text: 'હા', language: null });
});

test('A long turn stands whatever language was known for its voice and teaches the voice what Sarvam heard.', () => {
  assert.deepEqual(wordsHeard([{ text: 'mera naam Ravi hai', language: 'hi-IN', seconds: 5 }], 'bho-IN', 3), { text: 'mera naam Ravi hai', language: 'hi-IN' });
  assert.deepEqual(wordsHeard([{ text: '', language: null, seconds: 4 }], null, 3), { text: '', language: null });
});

test('Words that are not text never stand.', () => {
  assert.equal(wordsHeard([{ text: undefined, language: 'hi-IN', seconds: 5 }], null, 3), null);
  assert.equal(wordsHeard([{ text: null, language: 'hi-IN', seconds: 5 }], null, 3), null);
});

test('A transcript reply that says it worked but carries no transcript is a failure, so its clip is kept.', () => {
  assert.equal(transcriptOf({ ok: true }, { transcript: 'मेरा नाम रवि है' }), 'मेरा नाम रवि है');
  assert.equal(transcriptOf({ ok: true }, { transcript: '' }), ''); // silence is a usable answer
  assert.equal(transcriptOf({ ok: true }, {}), null);
  assert.equal(transcriptOf({ ok: true }, { transcript: 42 }), null);
  assert.equal(transcriptOf({ ok: true }, null), null);
  assert.equal(transcriptOf({ ok: false }, { transcript: 'मेरा नाम रवि है' }), null);
});
