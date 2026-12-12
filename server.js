// Ginti Ghar server: serves the app and three stateless endpoints.
// Nothing a family says is stored or logged here.
import express from 'express';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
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
const rate = { voiceprint: createRate(PER_MINUTE), transcribe: createRate(PER_MINUTE), extract: createRate(PER_MINUTE), warm: createRate(PER_MINUTE), live: createRate(PER_MINUTE) };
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

// Each time audio goes to Sarvam, it is counted against the speech budget first. `clips` is how
// many clips it counts as in the usage log: a piece of live audio (/api/live) is none.
function chargeSpeech(visitor, seconds, clips = 1) {
  limits.spend('speech', visitor, seconds);
  tally.add('sarvam', visitor, clips);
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

// Live words while people talk, for the app opened with ?stt=live (see docs/live.md). The phone
// opens a WebSocket at /api/live and, once told { event: 'ready' }, sends its microphone as it
// records: binary pieces of about 100 ms, 16 kHz, 16-bit, one channel. Each piece is counted
// against the speech budgets and passed on to Sarvam's real-time speech to text, so the key stays
// here. What Sarvam hears comes back as { event: 'partial', utterance, text } while someone talks
// and { event: 'final', utterance, text, language, start, end } once they stop, `start` and `end`
// being where in this socket's audio the final lies, in seconds. The phone says where a sentence ends
// with { event: 'flush' }, at the pauses it hears itself (see `endpointing` below). It ends with
// { event: 'end' }: the last words come, then the socket closes. A failure is { event: 'error', error, message,
// retry } before the close; `retry` false means opening the socket again cannot help.
// Nothing said is kept or logged.
const LIVE_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';
const LIVE_LANGUAGES = new Set(['en-IN', 'hi-IN', 'bn-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'or-IN', 'pa-IN', 'ta-IN', 'te-IN', 'gu-IN', 'as-IN', 'ur-IN', 'ne-IN', 'kok-IN', 'ks-IN', 'sd-IN', 'sa-IN', 'sat-IN', 'mni-IN', 'brx-IN', 'mai-IN', 'doi-IN']);
const LIVE_BYTES_PER_SECOND = 16000 * 2;
const LIVE_IDLE_MS = Number(process.env.LIVE_IDLE_MS) || 20000; // a phone that sends no audio this long is let go, well before Sarvam's own 60 seconds
const LIVE_OPEN_MS = 10000; // Sarvam not open by then counts as unreachable
const LIVE_END_MS = 5000;   // after the phone's { event: 'end' }, the longest wait for the last words
// Limits that hold on every copy, whether or not the speech caps above are set; each can be
// raised in the environment. A visit is 10 to 20 minutes, so a session that reaches its limit
// is let go and the phone opens a new one, sending again the audio no final covered.
const LIVE_SESSION_MS = (Number(process.env.LIVE_SESSION_MINUTES) || 30) * 60000; // a socket's longest life, and the most audio one session may send
const LIVE_VISITOR_SECONDS = (Number(process.env.LIVE_VISITOR_MINUTES) || 120) * 60; // live audio one visitor may send in a day
const LIVE_SOCKETS = Number(process.env.LIVE_SOCKETS) || 20;                       // open at once, for everyone
const LIVE_SOCKETS_PER_VISITOR = Number(process.env.LIVE_SOCKETS_PER_VISITOR) || 2; // one, and one more while a broken one is noticed
// The pages that may open a live socket, exactly as a browser names them (such as
// https://ginti.example.in), separated by commas. Unset, only pages from this server's own address.
const LIVE_ORIGINS = new Set((process.env.LIVE_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean));
// Bounds on what waits in memory. Audio for Sarvam: past a second of it, the phone is read no
// further until Sarvam has taken it, so a phone sending again many seconds at once waits its turn.
// If none of it goes for 3 seconds, the connection has stalled without closing; that is looked at
// on a timer of its own, so a stall is noticed even when no more audio comes. Words for the phone:
// past 256 KB of them waiting, the phone has stopped reading and is let go.
const LIVE_QUEUE_BYTES = LIVE_BYTES_PER_SECOND * 4 / 3;
const LIVE_STALL_MS = 3000;
const LIVE_PHONE_QUEUE_BYTES = 256 * 1024;
const LIVE_WATCH_MS = 250;
// Sarvam's reasons that opening the socket again cannot fix. It closes with 1003 for a bad key
// and for an account over its rate or out of credit, and with 4000 for a request it will not take.
const LIVE_FATAL = new Set(['invalid_subscription_key', 'invalid_request', 'invalid_model']);
const LIVE = {
  keyNotSet: { error: 'key_not_set', message: 'Sarvam key not set.', retry: false },
  limit: { ...LIMIT_REACHED, retry: false },
  tooFast: { ...TOO_FAST, retry: false },
  busy: { error: 'busy', message: 'Too many live sessions at once. Words come the usual way for now.', retry: false },
  tooMany: { error: 'too_many', message: 'This phone already has live words open.', retry: false },
  sessionOver: { error: 'session_over', message: 'The live session reached its longest length.', retry: true },
  failed: { error: 'stt_failed', message: 'Speech recognition failed.', retry: false },
  unreachable: { error: 'stt_unreachable', message: 'Could not reach speech recognition.', retry: true },
  idle: { error: 'idle', message: 'No audio arrived for a while.', retry: true },
};
// Sarvam takes at most half a second of audio in one piece; a bigger one closes the phone's socket.
const live = new WebSocketServer({ noServer: true, maxPayload: LIVE_BYTES_PER_SECOND / 2 });
// Live audio a visitor has sent today, against LIVE_VISITOR_MINUTES. Kept apart from `limits`,
// which holds the speech caps set for a public copy, so this applies when those are unset.
const liveLimits = createLimits({ speech: { day: 0, visitor: LIVE_VISITOR_SECONDS }, claude: { day: 0, visitor: 0 } });
const liveOpen = new Map(); // visitor -> live sockets open now
let liveOpenAll = 0;

// One event from Sarvam, checked before anything of it goes to the phone: the message for the
// phone, or null for anything that is not a partial or final as Sarvam describes them. `sent` is
// the seconds of audio this socket has sent, the furthest a final can reach.
function forPhone(heard, sent) {
  if (!Number.isInteger(heard.utterance_idx) || heard.utterance_idx < 0 || typeof heard.text !== 'string') return null;
  if (heard.event === 'transcript.partial') return { event: 'partial', utterance: heard.utterance_idx, text: heard.text };
  if (heard.event !== 'transcript.final') return null;
  // Sarvam writes its times as numbers or as text. A time that is not one, or lies outside the
  // audio sent, is left out, so the phone keeps the audio it would have let go.
  const time = (value) => {
    const seconds = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    return Number.isFinite(seconds) && seconds >= 0 && seconds <= sent + 0.05 ? seconds : null;
  };
  const end = time(heard.end_s);
  const start = end === null ? null : time(heard.start_s);
  return {
    event: 'final',
    utterance: heard.utterance_idx,
    text: heard.text,
    language: typeof heard.language === 'string' && /^[a-z]{2,3}-IN$/.test(heard.language) ? heard.language : null,
    start: start !== null && start <= end ? start : null,
    end,
  };
}

function liveWords(phone, visitor, language) {
  let sarvam = null;
  let ending = false;
  let failure = null; // the code of a fatal error Sarvam sent before closing
  let counted = false; // this socket is in liveOpen
  let sent = 0;        // seconds of audio this session has passed on
  let waiting = 0;     // audio for Sarvam not yet gone out, when last looked at
  let movedAt = Date.now(); // when that last went down, or was small
  let opening;
  let idle;
  let lifetime;
  let watch;
  const tell = (message) => {
    if (phone.readyState !== phone.OPEN) return;
    if (phone.bufferedAmount > LIVE_PHONE_QUEUE_BYTES) return phone.terminate(); // it has stopped reading: 'close' follows
    phone.send(JSON.stringify(message));
  };
  // Closes both sockets, first telling the phone why when something went wrong.
  const finish = (why) => {
    clearTimeout(opening);
    clearTimeout(idle);
    clearTimeout(lifetime);
    clearInterval(watch);
    if (counted) {
      counted = false;
      liveOpenAll -= 1;
      const left = liveOpen.get(visitor) - 1;
      if (left) liveOpen.set(visitor, left);
      else liveOpen.delete(visitor);
    }
    if (why) tell({ event: 'error', ...why });
    phone.close(1000);
    phone.resume(); // a phone held back must be read again to hear its side of the close; its audio is left unused
    if (sarvam && sarvam.readyState < WebSocket.CLOSING) sarvam.close(1000);
  };
  const waitForAudio = () => {
    clearTimeout(idle);
    idle = setTimeout(() => finish(LIVE.idle), LIVE_IDLE_MS);
  };
  // Sarvam's session is over: after the phone's 'end' that is the plan, otherwise it went wrong.
  const sarvamGone = (code) => {
    if (ending && !failure) return finish();
    finish(LIVE_FATAL.has(failure) || code === 1003 || code === 4000 ? LIVE.failed : LIVE.unreachable);
  };
  phone.on('error', () => {}); // a piece too big or a broken connection: 'close' follows
  phone.on('close', () => finish());
  if (!SARVAM_KEY) return finish(LIVE.keyNotSet);
  if (!rate.live.allows(visitor)) {
    tally.add('tooFast', visitor);
    return finish(LIVE.tooFast);
  }
  if (!limits.allows('speech', visitor) || !liveLimits.allows('speech', visitor)) {
    tally.add('overBudget', visitor);
    return finish(LIVE.limit);
  }
  if (liveOpenAll >= LIVE_SOCKETS) return finish(LIVE.busy);
  if ((liveOpen.get(visitor) || 0) >= LIVE_SOCKETS_PER_VISITOR) return finish(LIVE.tooMany);
  counted = true;
  liveOpenAll += 1;
  liveOpen.set(visitor, (liveOpen.get(visitor) || 0) + 1);

  // As the clip path asks: words in the script they were said in, English words in English.
  // Partials come sooner with `fast` than `balanced`. Where a sentence ends is the phone's to say,
  // at the same pauses that end its clips (docs/live.md): Sarvam's own ear did not end a long reply
  // at its short pauses, so every answer in it waited for the end, and its `flush` works only with
  // endpointing=manual. The server opens a turn at the start, ends it and opens the next at each
  // flush, and ends the last at the end.
  const query = new URLSearchParams({
    language_code: LIVE_LANGUAGES.has(language) ? language : 'auto',
    model: 'saaras:v4',
    mode: 'codemix',
    stream_type: 'fast',
    endpointing: 'manual',
    return_timestamps: 'true', // gives `end`, so the phone knows which of its audio a final covers
    sample_rate: '16000',
    encoding: 'linear16',
  });
  sarvam = new WebSocket(`${LIVE_URL}?${query}`, { headers: { 'api-subscription-key': SARVAM_KEY } });
  opening = setTimeout(() => finish(LIVE.unreachable), LIVE_OPEN_MS);
  lifetime = setTimeout(() => finish(LIVE.sessionOver), LIVE_SESSION_MS);
  waitForAudio();
  watch = setInterval(() => {
    if (sarvam.readyState !== WebSocket.OPEN) return;
    const queued = sarvam.bufferedAmount;
    if (queued <= LIVE_QUEUE_BYTES || queued < waiting) movedAt = Date.now();
    waiting = queued;
    if (Date.now() - movedAt > LIVE_STALL_MS) return finish(LIVE.unreachable);
    if (phone.isPaused) {
      if (queued <= LIVE_QUEUE_BYTES / 2) phone.resume();
      waitForAudio(); // held back, it is not idle
    }
  }, LIVE_WATCH_MS);
  const toSarvam = (...events) => { for (const event of events) sarvam.send(JSON.stringify({ event })); };
  // A flush ends a sentence only when audio came since the last: the phone's marks stand as it
  // sends them, a burst of them sent again on a new socket included, and an empty one is let pass.
  let sinceFlush = 0;
  sarvam.addEventListener('open', () => {
    clearTimeout(opening);
    toSarvam('speech_start');
    tell({ event: 'ready' });
  });
  sarvam.addEventListener('message', ({ data }) => {
    let heard;
    try {
      heard = JSON.parse(data);
    } catch {
      return;
    }
    if (!heard || typeof heard !== 'object') return;
    if (heard.event === 'error' && heard.is_fatal === true && typeof heard.code === 'string') failure = heard.code;
    // Sarvam says its session is over but leaves the socket open, so it is closed here.
    if (heard.event === 'session.end') return sarvamGone();
    const message = forPhone(heard, sent);
    if (message) tell(message);
  });
  sarvam.addEventListener('error', () => {}); // 'close' follows
  sarvam.addEventListener('close', ({ code }) => sarvamGone(code));

  phone.on('message', (data, binary) => {
    if (!binary) {
      let said;
      try {
        said = JSON.parse(data);
      } catch {
        return;
      }
      if (ending) return;
      if (sarvam.readyState !== WebSocket.OPEN) return said?.event === 'end' && finish();
      if (said?.event === 'flush' && sinceFlush > 0) {
        sinceFlush = 0;
        toSarvam('flush', 'speech_start');
      }
      if (said?.event !== 'end') return;
      ending = true;
      toSarvam('speech_end', 'end');
      clearTimeout(idle);
      idle = setTimeout(() => finish(), LIVE_END_MS);
      return;
    }
    if (ending || sarvam.readyState !== WebSocket.OPEN) return; // the phone sends audio only after 'ready'
    const seconds = data.length / LIVE_BYTES_PER_SECOND;
    if (sent + seconds > LIVE_SESSION_MS / 1000) return finish(LIVE.sessionOver);
    if (!limits.fits('speech', visitor, seconds) || !liveLimits.fits('speech', visitor, seconds)) {
      tally.add('overBudget', visitor);
      return finish(LIVE.limit);
    }
    chargeSpeech(visitor, seconds, 0);
    liveLimits.spend('speech', visitor, seconds);
    sarvam.send(JSON.stringify({ event: 'audio_input', audio: data.toString('base64') }));
    sent += seconds;
    sinceFlush += data.length;
    if (sarvam.bufferedAmount > LIVE_QUEUE_BYTES) phone.pause();
    waitForAudio();
  });
}

// Whether a page may open a live socket: the Origin a browser sends must be exactly one of
// LIVE_ORIGINS, or with none set, this server's own address as Express works it out for every
// request (behind Caddy, from the scheme and host it passes on). Another site cannot then spend
// this copy's speech budget through its visitors' browsers. A request with no Origin is not from
// a page, and is turned away too.
function allowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  return LIVE_ORIGINS.size ? LIVE_ORIGINS.has(origin) : origin === `${req.protocol}://${req.host}`;
}

const server = app.listen(PORT, () => {
  console.log(`Ginti Ghar is running on http://localhost:${PORT}`);
  console.log(`Claude key: ${hasKey() ? 'set' : 'not set'} | Sarvam key: ${SARVAM_KEY ? 'set' : 'not set'} | Voiceprints: ${hasVoiceprints() ? 'on' : 'off'} | Own speech model: ${hasLocalSpeech() ? 'on' : 'off'}`);
});
// Only /api/live speaks WebSocket. Its request is made Express's own, so the visitor, the scheme
// and the host are worked out exactly as for every other request, the visitor by the same
// 'trust proxy' setting. A request whose address cannot be read is turned away.
server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return socket.destroy();
  }
  if (url.pathname !== '/api/live') return socket.destroy();
  Object.setPrototypeOf(req, app.request);
  if (!allowedOrigin(req)) return socket.destroy();
  live.handleUpgrade(req, socket, head, (phone) => liveWords(phone, req.ip, url.searchParams.get('language')));
});
