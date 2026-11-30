// Ginti Ghar server: serves the app and three stateless endpoints.
// Nothing a family says is stored or logged here.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractChanges, describeError, hasKey } from './src/extract.js';
import { transcribeWithVoices } from './src/voices.js';
import { hasVoiceprints, turnsOf } from './src/voiceprint.js';
import { createLimits, capsFromEnv, clipSeconds } from './src/limits.js';
import { hasLocalSpeech, transcribeLocally } from './src/speech.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;
const SARVAM_KEY = process.env.SARVAM_API_KEY || '';

// On a public copy with keys, how much of each paid service a day and a visitor may use.
// With no caps set, as on an enumerator's own copy, there is no limit.
const limits = createLimits(capsFromEnv(process.env));
const LIMIT_REACHED = { error: 'limit_reached', message: 'Today\'s limit for live use of this copy has been reached.' };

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
app.get('/api/config', (req, res) => {
  const limited = [hasKey() && !limits.allows('claude', req.ip) && 'claude', SARVAM_KEY && !limits.allows('speech', req.ip) && 'speech'].filter(Boolean);
  const sarvam = Boolean(SARVAM_KEY) && !limited.includes('speech');
  const localSpeech = !sarvam && hasLocalSpeech();
  res.json({ llm: hasKey() && !limited.includes('claude'), stt: sarvam || localSpeech, localSpeech, voice: hasVoiceprints(), limited });
});

// A clip in; its turns, each with a voiceprint, out. Open models on this
// server do it, so it needs no key and the audio goes nowhere else.
app.post('/api/voiceprint', express.raw({ type: 'audio/*', limit: '6mb' }), (req, res) => {
  if (!hasVoiceprints()) return res.status(503).json({ error: 'no_voiceprints', message: 'The voiceprint models are not installed.' });
  if (!req.body?.length) return res.status(400).json({ error: 'no_audio', message: 'No audio received.' });
  try {
    res.json({ turns: turnsOf(req.body) });
  } catch {
    res.status(422).json({ error: 'voiceprint_failed', message: 'Could not read the voices in that clip.' });
  }
});

// Audio in, transcript out: through Sarvam speech-to-text, or through this server's own
// model when there is no Sarvam key or its budget is used up.
app.post('/api/transcribe', express.raw({ type: 'audio/*', limit: '6mb' }), async (req, res) => {
  if (!req.body?.length) return res.status(400).json({ error: 'no_audio', message: 'No audio received.' });
  if (!SARVAM_KEY || !limits.allows('speech', req.ip)) {
    // Telling voices apart from an introduction is Sarvam's, so that request is turned away here too.
    if (!hasLocalSpeech() || Number(req.query.intro) > 0) {
      return SARVAM_KEY ? res.status(429).json(LIMIT_REACHED) : res.status(503).json({ error: 'key_not_set', message: 'Sarvam key not set.' });
    }
    if (req.body.toString('latin1', 0, 4) !== 'RIFF') return res.status(415).json({ error: 'wav_only', message: 'This server reads WAV clips only.' });
    try {
      return res.json({ transcript: await transcribeLocally(req.body), language: 'hi-IN' });
    } catch (error) {
      return error.message === 'busy'
        ? res.status(503).json({ error: 'stt_unreachable', message: 'Speech recognition is busy. Try again in a moment.' })
        : res.status(502).json({ error: 'stt_failed', message: 'Speech recognition failed.' });
    }
  }
  limits.spend('speech', req.ip, clipSeconds(req.body, req.get('content-type')));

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
  const extension = type.split('/')[1];
  const form = new FormData();
  form.append('file', new Blob([req.body], { type }), `speech.${extension}`);
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  // The browser names the language for a turn too short to tell it from.
  form.append('language_code', /^[a-z]{2,3}-IN$/.test(req.query.language) ? req.query.language : 'unknown');

  try {
    const reply = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': SARVAM_KEY },
      body: form,
    });
    const data = await reply.json();
    if (!reply.ok) {
      return res.status(502).json({ error: 'stt_failed', message: data?.error?.message || 'Speech recognition failed.' });
    }
    res.json({ transcript: data.transcript || '', language: data.language_code || null });
  } catch {
    res.status(502).json({ error: 'stt_unreachable', message: 'Could not reach speech recognition.' });
  }
});

// The sheet so far plus a stretch of conversation in; the changes to the sheet out.
app.post('/api/extract', express.json({ limit: '200kb' }), async (req, res) => {
  if (!hasKey()) return res.status(503).json({ error: 'key_not_set', message: 'Claude key not set.' });
  const { persons, context, utterance, enumerator, labels, show } = req.body || {};
  if (!Array.isArray(persons) || typeof utterance !== 'string' || !utterance.trim()) {
    return res.status(400).json({ error: 'bad_request', message: 'Send persons and an utterance.' });
  }
  if (!limits.allows('claude', req.ip)) return res.status(429).json(LIMIT_REACHED);
  limits.spend('claude', req.ip);
  try {
    res.json(await extractChanges({
      persons,
      context: typeof context === 'string' ? context : '',
      utterance,
      enumerator: typeof enumerator === 'string' ? enumerator : '',
      labels: labels === 'visit' ? 'visit' : 'stretch',
      show: typeof show === 'string' ? show.slice(0, 40) : '',
    }));
  } catch (error) {
    const { status, message } = describeError(error);
    res.status(status).json({ error: 'extract_failed', message });
  }
});

app.listen(PORT, () => {
  console.log(`Ginti Ghar is running on http://localhost:${PORT}`);
  console.log(`Claude key: ${hasKey() ? 'set' : 'not set'} | Sarvam key: ${SARVAM_KEY ? 'set' : 'not set'} | Voiceprints: ${hasVoiceprints() ? 'on' : 'off'} | Own speech model: ${hasLocalSpeech() ? 'on' : 'off'}`);
});
