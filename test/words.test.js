import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';
import { piecesOf, piecesForWords } from '../src/voiceprint.js';
import { addWords } from '../src/sarvam.js';
import { recognise, labelOf, joinTurns, wordsHeard, transcriptOf, turnsIn } from '../public/voiceprints.js';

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

test('The server fetches words itself only for a clip that is one turn of three seconds or more, which the phone always uses as it is.', () => {
  const sound = phoneWav(Float32Array.from({ length: 8 * RATE }, (_, i) => Math.sin(i / 9) / 2));
  assert.deepEqual(piecesForWords(sound, [{ start: 0.1, end: 3.5 }]).map((piece) => piece.index), [0]);
  assert.deepEqual(piecesForWords(sound, [{ start: 0.1, end: 5 }, { start: 1, end: 2 }]).map((piece) => piece.index), [0]); // a turn inside it changes nothing
  assert.deepEqual(piecesForWords(sound, [{ start: 0.1, end: 2.9 }]), []); // short: the phone may name its voice's language
  assert.deepEqual(piecesForWords(sound, [{ start: 0.1, end: 3.5 }, { start: 4, end: 7.5 }]), []); // two turns: the phone may join them
});

test('A turn whose words come back blank is fetched once more about a second later, and blank twice means nothing was said.', async (t) => {
  const one = [{ start: 0.1, end: 3.5 }];
  const pieces = piecesOf(phoneWav(Float32Array.from({ length: 4 * RATE }, (_, i) => Math.sin(i / 9) / 2)), one);
  let answers = [{ transcript: '', language_code: 'hi-IN' }, { transcript: 'हाँ जी', language_code: 'hi-IN' }];
  const sarvam = standIn(t, () => ({ status: 200, body: answers.shift() }));
  const times = [];
  const room = () => times.push(Date.now()) > 0;
  assert.deepEqual(await addWords(structuredClone(one), pieces, 'made-up-key', room), [{ ...one[0], text: 'हाँ जी', language: 'hi-IN' }]);
  assert.equal(sarvam.sent.length, 2);
  assert.ok(times[1] - times[0] >= 950); // counted again before the second sending

  answers = [{ transcript: ' ', language_code: null }, { transcript: '', language_code: null }, { transcript: 'never sent' }];
  assert.deepEqual(await addWords(structuredClone(one), pieces, 'made-up-key', () => true), [{ ...one[0], text: '', language: null }]);
  assert.equal(sarvam.sent.length, 4);

  // No room for the second sending: the turn is left for the phone.
  answers = [{ transcript: '', language_code: null }];
  let tries = 0;
  assert.deepEqual(await addWords(structuredClone(one), pieces, 'made-up-key', () => (tries += 1) === 1), one);
  assert.equal(sarvam.sent.length, 5);
});

test('A reply from /api/voiceprint is used only when it is a list of turns with times, lengths, voiceprints and, if any, words as text.', () => {
  const turn = { start: 0.05, end: 4.5, seconds: 4.45, print: [0.1, 0.2] };
  assert.deepEqual(turnsIn({ turns: [turn] }), [turn]);
  assert.deepEqual(turnsIn({ turns: [{ ...turn, print: null, text: 'haan', language: null }] }), [{ ...turn, print: null, text: 'haan', language: null }]);
  assert.deepEqual(turnsIn({ turns: [] }), []); // nobody found is a reply too
  for (const bad of [null, {}, { turns: 'nonsense' }, { turns: [null] }, { turns: [{ ...turn, start: '0' }] }, { turns: [{ ...turn, end: 0 }] },
    { turns: [{ ...turn, seconds: undefined }] }, { turns: [{ ...turn, print: 'x' }] }, { turns: [{ ...turn, print: [NaN] }] }, { turns: [{ ...turn, text: 7 }] }, { turns: [{ ...turn, language: 3 }] }]) {
    assert.equal(turnsIn(bad), null, JSON.stringify(bad));
  }
});

// The clip path of public/app.js (byVoiceprint and transcribe), run with a stand-in for fetch.
// `answer(path)` gives each request's reply, as { status, body }, or throws as a network failure
// would. `during(path)` runs while a request is out, so a test can change the visit then.
function clipPath({ answer, during = () => {}, voiceWords = true }) {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const code = src.slice(src.indexOf('const PAD_SECONDS = 0.15;'), src.indexOf('// A clip that has just been recorded.'));
  const sent = [];
  const ctx = {
    visitRun: 1,
    state: { config: { voice: true, voiceWords, stt: true }, voices: [], filling: true },
    RATE,
    SPEECH_MS: 60000,
    timeout: () => undefined,
    toSamples: async () => new Float32Array(5 * RATE),
    toWav: () => 'a WAV file',
    setStage: () => {},
    t: (key) => key,
    transcribeWithVoices: async () => null,
    recognise, labelOf, joinTurns, wordsHeard, transcriptOf, turnsIn,
    fetch: async (path) => {
      sent.push(path);
      await during(path);
      const { status, body } = answer(path);
      return { ok: status < 300, status, json: async () => body };
    },
  };
  vm.runInNewContext(`${code}\nthis.transcribe = transcribe;`, ctx);
  return { ctx, sent, transcribe: () => ctx.transcribe(new Blob(['a recorded clip'], { type: 'audio/webm' }), false) };
}
const oneTurn = { start: 0.05, end: 4.5, seconds: 4.45, print: [1, 0, 0] };
const heardAgain = { status: 200, body: { transcript: 'मेरा नाम रवि है', language: 'hi-IN' } };

test('Words that came back with the turns are used, and nothing more is sent.', async () => {
  const path = clipPath({ answer: () => ({ status: 200, body: { turns: [{ ...oneTurn, text: 'मेरा नाम रवि है', language: 'hi-IN' }] } }) });
  const said = await path.transcribe();
  assert.deepEqual(path.sent, ['/api/voiceprint?words=1']);
  assert.equal(said[0].text, 'मेरा नाम रवि है');
});

for (const [why, combined] of [
  ['cannot be read', () => ({ status: 200, body: { turns: [{ start: 'soon' }] } })],
  ['fails', () => ({ status: 500, body: { error: 'made-up' } })],
  ['runs out of time', () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }],
]) {
  test(`When the combined reply ${why}, the clip goes up for its turns alone and each turn for its words, keeping the voices.`, async () => {
    const path = clipPath({ answer: (p) => (p === '/api/voiceprint?words=1' ? combined() : p === '/api/voiceprint' ? { status: 200, body: { turns: [oneTurn] } } : heardAgain) });
    const said = await path.transcribe();
    assert.deepEqual(path.sent, ['/api/voiceprint?words=1', '/api/voiceprint', '/api/transcribe']);
    assert.equal(said[0].text, 'मेरा नाम रवि है');
    assert.equal(said[0].speaker, 0); // heard in a voice, not as a whole clip without voices
  });
}

for (const [when, changing] of [['combined request', '/api/voiceprint?words=1'], ['request for the turns alone', '/api/voiceprint']]) {
  test(`A clip whose visit changed during the ${when} sends nothing more and stays held, not taken as heard.`, async () => {
    const path = clipPath({
      answer: (p) => (p === '/api/voiceprint?words=1' ? { status: 500, body: {} } : p === '/api/voiceprint' ? { status: 500, body: {} } : heardAgain),
      during: (p) => { if (p === changing) path.ctx.visitRun += 1; },
    });
    await assert.rejects(path.transcribe(), (error) => error.later === true);
    assert.deepEqual(path.sent, changing === '/api/voiceprint' ? ['/api/voiceprint?words=1', '/api/voiceprint'] : ['/api/voiceprint?words=1']);
  });
}

test('A transcript reply that says it worked but has no transcript fails as one to send again later, so a held clip is kept.', async () => {
  const path = clipPath({ voiceWords: false, answer: (p) => (p === '/api/voiceprint' ? { status: 200, body: { turns: [oneTurn] } } : { status: 200, body: {} }) });
  await assert.rejects(path.transcribe(), (error) => error.later === true);
  assert.deepEqual(path.sent, ['/api/voiceprint', '/api/transcribe']);
});
