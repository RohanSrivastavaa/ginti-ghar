// Ginti Ghar server: serves the app and three stateless endpoints.
// Nothing a family says is stored or logged here.
import express from 'express';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { extractChanges, describeError, hasKey, warmUp } from './src/extract.js';
import { transcribeWithVoices } from './src/voices.js';
import { hasVoiceprints, turnsOf, piecesForWords } from './src/voiceprint.js';
import { createLimits, capsFromEnv, clipSeconds, createRate, createTally, speechRoom } from './src/limits.js';
import { hasLocalSpeech, transcribeLocally } from './src/speech.js';
import { toSarvam, openSarvam, addWords, usable, blank, BLANK_AGAIN_MS } from './src/sarvam.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;
const SARVAM_KEY = process.env.SARVAM_API_KEY || '';

// On a public copy with keys, how much of each paid service a day and a visitor may use.
// With no caps set, as on an enumerator's own copy, there is no limit.
const limits = createLimits(capsFromEnv(process.env));
const LIMIT_REACHED = { error: 'limit_reached', message: 'Today\'s limit for live use of this copy has been reached.' };

// Against scripts on a public copy: a speed limit per visitor for each endpoint that does
// work, set by VISITOR_REQUESTS_PER_MINUTE (unset: no limit). A real visit sends a clip every
// few seconds at most, so a limit of 40 never touches one.
const PER_MINUTE = Math.max(0, Number(process.env.VISITOR_REQUESTS_PER_MINUTE) || 0);
const rate = { voiceprint: createRate(PER_MINUTE), transcribe: createRate(PER_MINUTE), extract: createRate(PER_MINUTE), warm: createRate(PER_MINUTE) };
// A visit needs one warm-up, so each visitor gets at most one a minute, whatever the phone sends.
const warmedLately = createRate(1);
const TOO_FAST = { error: 'too_fast', message: 'Too many requests at once. Wait a moment and try again.' };
const slowDown = (kind) => (req, res, next) => {
  if (rate[kind].allows(req.ip)) return next();
  tally.add('tooFast', req.ip);
  res.status(429).json(TOO_FAST);
};
// What this copy is used for, as numbers, written to the log once an hour (see createTally).
const tally = createTally();
setInterval(() => {
  const line = tally.take();
  if (line) console.log(`${new Date().toISOString()} ${line}`);
}, Number(process.env.USAGE_LOG_MS) || 3600000).unref();
// The most one request may carry: what a real visit sends is far less.
const MAX_UTTERANCE = 4000; // characters of new talk in one stretch
const MAX_CONTEXT = 1500;   // characters of earlier talk (the app sends 700)
const MAX_PERSONS = 25;     // people on one sheet

const app = express();
app.set('trust proxy', 1); // behind a web server such as Caddy, the visitor's address is the one it passes on
app.use(express.static(path.join(here, 'public')));
app.get('/vendor/qrcode.mjs', (req, res) => {
  res.sendFile(path.join(here, 'node_modules/qrcode-generator/dist/qrcode.mjs'));
});

// Tells the browser which features it can use, so it can say "key not set", and whether
// this server can tell voices apart by itself. A key whose budget is used up counts as
// not set, and `limited` names it so the app can say why. Without Sarvam, speech can
// still become text on this server when its own model is there: `localSpeech` says so.
// `voiceWords` says /api/voiceprint can also bring back the words of each turn (below).
app.get('/api/config', (req, res) => {
  const limited = [hasKey() && !limits.allows('claude', req.ip) && 'claude', SARVAM_KEY && !limits.allows('speech', req.ip) && 'speech'].filter(Boolean);
  const sarvam = Boolean(SARVAM_KEY) && !limited.includes('speech');
  const localSpeech = !sarvam && hasLocalSpeech();
  res.json({ llm: hasKey() && !limited.includes('claude'), stt: sarvam || localSpeech, localSpeech, voice: hasVoiceprints(), voiceWords: sarvam && hasVoiceprints(), limited });
});

// Each time audio goes to Sarvam, it is counted against the speech budget first.
function chargeSpeech(visitor, seconds) {
  limits.spend('speech', visitor, seconds);
  tally.add('sarvam', visitor);
  tally.add('sarvamSeconds', null, seconds);
}

// A clip in; its turns, each with a voiceprint, out. Open models on this
// server do it, so it needs no key and the audio goes nowhere else.
// With ?words=1, a clip that is one turn of 3 seconds or more also goes to Sarvam from here,
// and the turn comes back with its words as `text` and the language Sarvam heard as `language`
// (piecesForWords: only where the phone is sure to use them). The phone then uploads that clip
// once instead of twice: before, it waited for the turns and sent the same audio again to
// /api/transcribe. The turn counts as one request to /api/transcribe against the visitor's
// speed limit, and goes only if all of it fits in the speech budget, which it is counted
// against before it goes. A turn whose words could not be fetched (Sarvam failing, no room
// left) comes back without them, and the phone sends it to /api/transcribe, as before.
app.post('/api/voiceprint', slowDown('voiceprint'), express.raw({ type: 'audio/*', limit: '6mb' }), async (req, res) => {
  if (!hasVoiceprints()) return res.status(503).json({ error: 'no_voiceprints', message: 'The voiceprint models are not installed.' });
  if (!req.body?.length) return res.status(400).json({ error: 'no_audio', message: 'No audio received.' });
  let turns;
  try {
    tally.add('voiceprint', req.ip);
    turns = turnsOf(req.body);
  } catch {
    return res.status(422).json({ error: 'voiceprint_failed', message: 'Could not read the voices in that clip.' });
  }
  if (req.query.words === '1' && SARVAM_KEY) {
    const room = speechRoom({ limits, rate: rate.transcribe, visitor: req.ip, charge: (seconds) => chargeSpeech(req.ip, seconds) });
    await addWords(turns, piecesForWords(req.body, turns), SARVAM_KEY, room);
  }
  res.json({ turns });
});

// A visit is starting. The connections to Claude and Sarvam are opened now, and Claude's
// instructions made ready in its cache, so the first clip and the first stretch wait for
// neither. The phone does not wait for any of it. At most one warm-up a minute for each
// visitor goes ahead. The request to Claude asks for one token, is never sent again, and
// counts against the Claude budget like any other. The one to Sarvam carries no audio, so it
// costs nothing.
app.post('/api/warm', slowDown('warm'), (req, res) => {
  res.status(204).end();
  if (!warmedLately.allows(req.ip)) return;
  tally.add('warm', req.ip);
  if (SARVAM_KEY && limits.allows('speech', req.ip)) openSarvam(SARVAM_KEY).catch(() => {});
  if (hasKey() && limits.allows('claude', req.ip)) {
    limits.spend('claude', req.ip);
    tally.add('claude', req.ip);
    warmUp().catch(() => {});
  }
});

// Sarvam busy or failing for a moment. The clip is sent once more, and if that fails too, the
// reply says "unreachable", so the app keeps the clip and sends it again later. An account
// whose budget is used up is not busy: sending again cannot help, so that is a plain failure.
const sarvamBusy = (reply, data) => [429, 500, 502, 503].includes(reply.status) && data?.error?.code !== 'seat_budget_exhausted_error';
const SARVAM_MAX_WAIT_MS = 3000; // a longer wait asked for is left to the app, which keeps the clip

// Audio in, transcript out: through Sarvam speech-to-text, or through this server's own
// model when there is no Sarvam key or the clip does not fit in what is left of its budget.
app.post('/api/transcribe', slowDown('transcribe'), express.raw({ type: 'audio/*', limit: '6mb' }), async (req, res) => {
  if (!req.body?.length) return res.status(400).json({ error: 'no_audio', message: 'No audio received.' });
  const seconds = clipSeconds(req.body, req.get('content-type'));
  // Like every sending to Sarvam, the first goes only if all of the clip fits in the budget.
  if (!SARVAM_KEY || !limits.fits('speech', req.ip, seconds)) {
    // Telling voices apart from an introduction is Sarvam's, so that request is turned away here too.
    if (!hasLocalSpeech() || Number(req.query.intro) > 0) {
      if (SARVAM_KEY) tally.add('overBudget', req.ip);
      return SARVAM_KEY ? res.status(429).json(LIMIT_REACHED) : res.status(503).json({ error: 'key_not_set', message: 'Sarvam key not set.' });
    }
    if (req.body.toString('latin1', 0, 4) !== 'RIFF') return res.status(415).json({ error: 'wav_only', message: 'This server reads WAV clips only.' });
    try {
      const transcript = await transcribeLocally(req.body);
      tally.add('local', req.ip);
      return res.json({ transcript, language: 'hi-IN' });
    } catch (error) {
      return error.message === 'busy'
        ? res.status(503).json({ error: 'stt_unreachable', message: 'Speech recognition is busy. Try again in a moment.' })
        : res.status(502).json({ error: 'stt_failed', message: 'Speech recognition failed.' });
    }
  }
  const charge = () => chargeSpeech(req.ip, seconds);
  charge();

  // When the clip arrives with the enumerator's introduction in front, the
  // voices can be told apart. If that fails, the browser sends the clip again
  // without it and gets a plain transcript.
  const introSeconds = Number(req.query.intro);
  if (introSeconds > 0) {
    try {
      const turns = await transcribeWithVoices(req.body, introSeconds, Number(req.query.gap) || 0, SARVAM_KEY);
      return res.json({ transcript: turns.map((turn) => turn.text).join(' '), turns });
    } catch {
      return res.status(502).json({ error: 'voices_failed', message: 'Could not tell the voices apart.' });
    }
  }

  // Browsers label a clip like "audio/webm;codecs=opus". Sarvam accepts only the plain type.
  const type = req.get('content-type').split(';')[0].trim();
  // The browser names the language for a turn too short to tell it from.
  const language = /^[a-z]{2,3}-IN$/.test(req.query.language) ? req.query.language : 'unknown';
  const send = () => toSarvam(req.body, type, language, SARVAM_KEY);
  try {
    let { reply, data } = await send();
    // Sent once more after a moment when Sarvam is only busy, unless it asks for a longer wait.
    const wait = Math.max(1000, (Number(reply.headers.get('retry-after')) || 0) * 1000);
    if (sarvamBusy(reply, data) && wait <= SARVAM_MAX_WAIT_MS) {
      await delay(wait);
      // Only if the whole clip still fits in the speech budget: a clip sent again counts like any other.
      if (limits.fits('speech', req.ip, seconds)) {
        charge();
        ({ reply, data } = await send());
      }
    }
    // Words that come back blank get one more try a second later (see `blank` in src/sarvam.js).
    if (usable(reply, data) && blank(data)) {
      await delay(BLANK_AGAIN_MS);
      if (limits.fits('speech', req.ip, seconds)) {
        charge();
        ({ reply, data } = await send());
      }
    }
    if (sarvamBusy(reply, data)) return res.status(503).json({ error: 'stt_unreachable', message: 'Speech recognition is busy. Try again in a moment.' });
    if (!reply.ok) {
      return res.status(502).json({ error: 'stt_failed', message: data?.error?.message || 'Speech recognition failed.' });
    }
    // A reply that says it worked but has no transcript is a failure: the app keeps the clip.
    if (!usable(reply, data)) throw new Error('Not a reply that can be read.');
    res.json({ transcript: data.transcript, language: data.language_code || null });
  } catch {
    res.status(502).json({ error: 'stt_unreachable', message: 'Could not reach speech recognition.' });
  }
});

// The sheet so far plus a stretch of conversation in; the changes to the sheet out.
app.post('/api/extract', slowDown('extract'), express.json({ limit: '200kb' }), async (req, res) => {
  if (!hasKey()) return res.status(503).json({ error: 'key_not_set', message: 'Claude key not set.' });
  const { persons, context, utterance, enumerator, labels, show } = req.body || {};
  if (!Array.isArray(persons) || typeof utterance !== 'string' || !utterance.trim()) {
    return res.status(400).json({ error: 'bad_request', message: 'Send persons and an utterance.' });
  }
  if (utterance.length > MAX_UTTERANCE || persons.length > MAX_PERSONS) {
    tally.add('tooLarge', req.ip);
    return res.status(413).json({ error: 'too_large', message: 'That is more than one stretch of a visit.' });
  }
  if (!limits.allows('claude', req.ip)) {
    tally.add('overBudget', req.ip);
    return res.status(429).json(LIMIT_REACHED);
  }
  limits.spend('claude', req.ip);
  tally.add('claude', req.ip);
  const stretch = {
    persons,
    context: typeof context === 'string' ? context.slice(-MAX_CONTEXT) : '',
    utterance,
    enumerator: typeof enumerator === 'string' ? enumerator : '',
    labels: labels === 'visit' ? 'visit' : 'stretch',
    show: typeof show === 'string' ? show.slice(0, 40) : '',
  };
  // When the phone goes away, its request to Claude is stopped: nobody is left to read the reply.
  const gone = new AbortController();
  res.on('close', () => { if (!res.writableFinished) gone.abort(); });
  if (req.query.stream === '1') return streamChanges(stretch, res, gone.signal);
  try {
    res.json(await extractChanges(stretch, { signal: gone.signal }));
  } catch (error) {
    if (gone.signal.aborted) return;
    const { status, message } = describeError(error);
    res.status(status).json({ error: 'extract_failed', message });
  }
});

// With ?stream=1 the reply comes one JSON object to a line, as soon as each is ready:
// { answer: { person, update, provisional: true } } for each answer as Claude writes it,
// already checked (see extractChanges), then { done } with exactly what the plain request
// would return. An answer line is only for showing early: Claude can write the same field
// again later in the reply, so `done` is what the phone applies. A failure before the
// first line is the usual error reply; after it, it is a last line { error, status, message }.
async function streamChanges(stretch, res, gone) {
  const line = (data) => {
    if (!res.headersSent) res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); // a proxy in front must pass each line on at once
    res.write(`${JSON.stringify(data)}\n`);
  };
  try {
    const done = await extractChanges(stretch, { onAnswer: (answer) => line({ answer: { ...answer, provisional: true } }), signal: gone });
    line({ done });
  } catch (error) {
    if (gone.aborted) return;
    const { status, message } = describeError(error);
    if (!res.headersSent) return res.status(status).json({ error: 'extract_failed', message });
    line({ error: 'extract_failed', status, message });
  }
  res.end();
}

app.listen(PORT, () => {
  console.log(`Ginti Ghar is running on http://localhost:${PORT}`);
  console.log(`Claude key: ${hasKey() ? 'set' : 'not set'} | Sarvam key: ${SARVAM_KEY ? 'set' : 'not set'} | Voiceprints: ${hasVoiceprints() ? 'on' : 'off'} | Own speech model: ${hasLocalSpeech() ? 'on' : 'off'}`);
});
