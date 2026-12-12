// A health check before a demo: is the app up, are its keys and models there, do the demo
// files load, and is the network quick enough. One line each, a tick or a cross, and for
// a cross what to do. Exits 0 only when nothing failed.
//
//   node scripts/preflight.mjs [url] [--live]
//
// The url defaults to http://localhost:8080. Without --live nothing paid is called and no
// request leaves for anywhere but the server. With --live it sends one made-up sentence to
// Claude and one recorded demo line to Sarvam through the server (a few cents), and times a
// round trip from this laptop to each of their APIs. It never reads .env: what it knows of
// the keys is what /api/config already tells the browser.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, styleText } from 'node:util';
import { DEMO } from '../public/demo.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// An answer needs about three round trips: the clip to the server, the server to Sarvam,
// and the server to Claude. At 500 ms each that is 1.5 s on top of the 3.4 s a Claude call
// takes at the median (docs/cost.md), and the sheet starts to fall behind the talk.
const SLOW_TRIP_MS = 500;
// About twice the average Claude call (4.2 s). Past this a mentor sits and waits.
const SLOW_CLAUDE_MS = 8000;

// What the main page needs before it can show anything.
const PAGE_FILES = ['app.js', 'schema.js', 'i18n.js', 'demo.js', 'voiceprints.js', 'style.css', 'vendor/qrcode.mjs'];
// The demo visit: the household in demo.js, a recording for each of its lines, and the two questions the phone asks aloud.
const DEMO_FILES = ['demo.js', ...DEMO.map((line, i) => `demo-audio/${String(i + 1).padStart(2, '0')}.mp3`), 'ask-audio/start.mp3', 'ask-audio/others.mp3'];
// The shortest demo recording, already in the repo: one line of Hindi.
const SAMPLE_CLIP = 'demo-audio/07.mp3';
// What `npm run models` fetches (scripts/fetch-models.mjs).
const MODEL_FILES = ['turns.onnx', 'voiceprint.onnx', 'speech/vocabularies/hi_vocab.json', 'speech/onnx/swanada_hi_ctc_int8.onnx'];

const { values, positionals } = parseArgs({ options: { live: { type: 'boolean', default: false } }, allowPositionals: true });
const base = (positionals[0] || 'http://localhost:8080').replace(/\/+$/, '');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname);

const MARK = { pass: styleText('green', '✓'), fail: styleText('red', '✗'), warn: styleText('yellow', '!'), note: styleText('dim', '·') };
let failed = 0;
let slow = 0;
function say(kind, text, fix) {
  if (kind === 'fail') failed += 1;
  if (kind === 'warn') slow += 1;
  console.log(`${MARK[kind]} ${text}`);
  if (fix) console.log(`  → ${fix}`);
}

const get = (file, options = {}) => fetch(`${base}/${file}`, { redirect: 'manual', signal: AbortSignal.timeout(10000), ...options });
async function timed(work) {
  const start = performance.now();
  const result = await work();
  return [result, Math.round(performance.now() - start)];
}
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
// The middle of three round trips: the first pays for opening the connection, and one
// stray slow trip does not make the network look bad.
async function tripMs(url) {
  const times = [];
  for (let i = 0; i < 3; i += 1) {
    const [reply, ms] = await timed(() => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) }));
    await reply.body?.cancel();
    times.push(ms);
  }
  return median(times);
}

console.log(`Ginti घर preflight: ${base}${values.live ? ' (live)' : ''}\n`);

// On this laptop, the models the server loads when it starts.
function checkModels() {
  const missing = MODEL_FILES.filter((file) => !fs.existsSync(path.join(root, 'models', file)));
  if (!missing.length) return say('pass', 'Models folder: voice and speech models present');
  say('fail', `Models folder: missing ${missing.join(', ')}`, 'Run npm run models (about 220 MB), then restart the server.');
}

async function checkPage() {
  let page;
  try {
    page = await get('');
  } catch {
    say('fail', `Server: no answer from ${base}`, local ? 'Start it: npm start (or docker compose up), then run this again.' : 'Check the server is running and the address is right.');
    return false;
  }
  const text = await page.text();
  if (!page.ok || !/\bGinti\b/i.test(text)) {
    say('fail', `Server answers, but the main page did not load (HTTP ${page.status})`, 'Check that this is the Ginti घर server, and restart it.');
    return false;
  }
  const broken = await missingOf(PAGE_FILES);
  if (broken.length) say('fail', `Main page loads, but not ${broken.join(', ')}`, 'Run npm install, then restart the server.');
  else say('pass', 'Server answers and the main page loads');
  return true;
}

// The files that do not answer 200. HEAD asks for each without downloading it.
async function missingOf(files) {
  const replies = await Promise.all(files.map((file) => get(file, { method: 'HEAD' }).then((reply) => reply.status, () => 0)));
  return files.filter((file, i) => replies[i] !== 200);
}

async function checkConfig() {
  let config;
  try {
    const reply = await get('api/config');
    config = await reply.json();
  } catch {
    say('fail', 'Keys: /api/config did not answer', 'Restart the server.');
    return null;
  }
  // A key whose budget is used up for the day or for this visitor is reported as not set, and named in `limited`.
  const limited = config.limited || [];
  if (config.llm) say('pass', 'Claude key set');
  else if (limited.includes('claude')) say('fail', 'Claude key set, but its budget is used up', 'Raise DAILY_CLAUDE_REQUESTS or VISITOR_CLAUDE_REQUESTS in the server\'s .env and restart, or wait for midnight UTC.');
  else say('fail', 'Claude key not set: only the recorded demo visit will play', 'Put ANTHROPIC_API_KEY in the server\'s .env and restart it.');

  const sarvam = config.stt && !config.localSpeech;
  const fallback = config.localSpeech ? ' (the own Hindi model stands in)' : '';
  if (sarvam) say('pass', 'Speech key set');
  else if (limited.includes('speech')) say('fail', `Speech key set, but its budget is used up${fallback}`, 'Raise DAILY_SPEECH_MINUTES or VISITOR_SPEECH_MINUTES in the server\'s .env and restart, or wait for midnight UTC.');
  else say('fail', `Speech key not set${fallback}`, 'Put SARVAM_API_KEY in the server\'s .env and restart it.');

  if (config.voice) say('pass', 'Voiceprints on');
  else say('fail', 'Voiceprints off: voices will not be told apart', 'Run npm run models on the server, then restart it.');
  return { ...config, sarvam };
}

async function checkDemo() {
  const broken = await missingOf(DEMO_FILES);
  if (!broken.length) return say('pass', `Demo visit: the household, its ${DEMO.length} recorded lines and 2 questions load`);
  say('fail', `Demo visit: ${broken.length} of ${DEMO_FILES.length} files do not load (${broken.slice(0, 3).join(', ')}${broken.length > 3 ? ', …' : ''})`, 'Restore public/ on the server (git checkout -- public), then restart it.');
}

async function checkTrip(name, url) {
  let ms;
  try {
    ms = await tripMs(url);
  } catch {
    return say('fail', `Network: no answer from ${name}`, 'Check the Wi-Fi, or switch to a phone hotspot.');
  }
  if (ms > SLOW_TRIP_MS) say('warn', `Network: ${ms} ms to ${name} (slow above ${SLOW_TRIP_MS} ms)`, 'Answers will lag. Move nearer the Wi-Fi, or switch to a phone hotspot.');
  else say('pass', `Network: ${ms} ms to ${name}`);
}

// One made-up sentence through the server to Claude and back.
async function checkClaude() {
  try {
    const [reply, ms] = await timed(() => get('api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ persons: [], utterance: 'My name is Test Kumar, I am 30' }),
      signal: AbortSignal.timeout(45000), // the slowest call in the lab took 39 s
    }));
    const data = await reply.json();
    if (!reply.ok) return say('fail', `Claude: ${data.message || `HTTP ${reply.status}`}`, 'Fix what it says, then run this again.');
    const person = (data.updates || []).find((update) => /test kumar/i.test(update.name || ''));
    const got = person && String(person.age).trim() === '30';
    if (!got) return say('fail', `Claude answered in ${seconds(ms)}, but the name and age did not come back`, 'Run this again. If it repeats, check CLAUDE_MODEL in the server\'s .env.');
    if (ms > SLOW_CLAUDE_MS) say('warn', `Claude answered in ${seconds(ms)} with the name and age (slow above ${seconds(SLOW_CLAUDE_MS)})`, 'Check the network lines below; a slow minute often passes.');
    else say('pass', `Claude answered in ${seconds(ms)} with the name and age`);
  } catch {
    say('fail', 'Claude: no answer within 45 s', 'Check the network, then run this again.');
  }
}

// One recorded demo line through the server to Sarvam and back. The server's own model
// reads WAV only, and the clip is MP3, so without Sarvam there is nothing to send it to.
async function checkSpeech(config) {
  if (!config?.sarvam) return say('note', 'Speech clip skipped: no Sarvam key to send it to');
  try {
    const clip = await (await get(SAMPLE_CLIP)).arrayBuffer();
    const [reply, ms] = await timed(() => get('api/transcribe', {
      method: 'POST',
      headers: { 'content-type': 'audio/mpeg' },
      body: clip,
      signal: AbortSignal.timeout(30000), // the server gives Sarvam 25 s
    }));
    const data = await reply.json();
    if (!reply.ok) return say('fail', `Speech: ${data.message || `HTTP ${reply.status}`}`, 'Fix what it says, then run this again.');
    if (!data.transcript?.trim()) return say('fail', `Speech answered in ${seconds(ms)}, but with no words`, 'Run this again. If it repeats, check SARVAM_API_KEY.');
    say('pass', `Speech answered in ${seconds(ms)} with words`);
  } catch {
    say('fail', 'Speech: no answer within 30 s', 'Check the network, then run this again.');
  }
}

const up = await checkPage();
// The models matter even when the server is not up yet.
if (local) checkModels();
if (up) {
  const config = await checkConfig();
  await checkDemo();
  if (values.live) {
    await checkClaude();
    await checkSpeech(config);
  }
  await checkTrip('the server', `${base}/api/config`);
  if (values.live) {
    await checkTrip('Claude\'s API', 'https://api.anthropic.com/');
    await checkTrip('Sarvam\'s API', 'https://api.sarvam.ai/');
  }
  // The server keeps its budgets to itself; /api/config only names a key whose budget is used up (above).
  if (config) say('note', `Limits: the server does not report its caps or what is left${config.limited?.length ? '' : '; nothing is used up for this laptop'}`);
  if (!values.live) say('note', 'Live checks skipped: add --live to try Claude and speech once (a few cents)');
}

console.log(failed ? `\nNot ready: ${failed} ${failed === 1 ? 'check' : 'checks'} failed.` : `\nReady${slow ? `, but ${slow} slow` : ''}.`);
process.exitCode = failed ? 1 : 0;
