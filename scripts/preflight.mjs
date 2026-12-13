// A health check before a demo: is the app up and current, are its keys and models there,
// do the demo files load, and is the network quick enough. One line each, a tick or a
// cross, and for a cross what to do. Exits 0 only when nothing failed, 2 for a bad address.
//
//   node scripts/preflight.mjs [address] [--live]
//
// The address defaults to http://localhost:8080. Without --live nothing paid is called and
// no request goes anywhere but the server. With --live it sends one made-up sentence to
// Claude and one recorded demo line to Sarvam through the server, and times a round trip
// from this laptop to each of their APIs.
//
// It never reads .env, and it never prints what a server or a provider says: an error from
// either can carry a key, or an address with one in it. What it knows of the keys is what
// /api/config already tells the browser, and every message it prints is its own.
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
// The whole run ends within these, so a hung server or a stalled reply is a cross, not a wait.
// The live run leaves room for the checks before it and the wait for Claude.
const RUN_MS = { quick: 20000, live: 80000 };
// And each request, its reply read in full, within its own.
const REQUEST_MS = 5000;
// How long this waits for Claude's answer: a limit of its own, on this side. Most calls take
// under 5 s, and the slowest in the lab took 39 s. The server can take longer, trying again or
// falling back to standard speed; when this gives up, the server stops its request too.
const CLAUDE_MS = 65000;
const SPEECH_MS = 20000; // the server gives Sarvam 25 s
// Where --live times the trip from this laptop to each provider. Fixed: nothing a run is given
// can point these elsewhere.
const PROVIDERS = [
  ['Claude\'s API', 'https://api.anthropic.com/'],
  ['Sarvam\'s API', 'https://api.sarvam.ai/'],
];

// What the main page imports before it can show anything.
const PAGE_FILES = ['app.js', 'schema.js', 'i18n.js', 'demo.js', 'voiceprints.js', 'style.css', 'vendor/qrcode.mjs'];
// The demo visit: the household in demo.js, a recording for each of its lines, and the questions
// the phone asks aloud in Try it, as GUIDE_ASKS in app.js names them.
const ASK_FILES = [...fs.readFileSync(path.join(root, 'public/app.js'), 'utf8').matchAll(/'(ask-audio\/[\w-]+\.mp3)'/g)].map((found) => found[1]);
const DEMO_FILES = ['demo.js', ...DEMO.map((line, i) => `demo-audio/${String(i + 1).padStart(2, '0')}.mp3`), ...ASK_FILES];
// The shortest demo recording, already in the repo: one line of Hindi.
const SAMPLE_CLIP = 'demo-audio/07.mp3';
// What `npm run models` fetches (scripts/fetch-models.mjs).
const MODEL_FILES = ['turns.onnx', 'voiceprint.onnx', 'speech/vocabularies/hi_vocab.json', 'speech/onnx/swanada_hi_ctc_int8.onnx'];

// What each kind of file must be served as, so an error page or the main page served in its place does not count.
const JS = /^(text|application)\/javascript\b/;
const TYPES = { '.js': JS, '.mjs': JS, '.css': /^text\/css\b/, '.mp3': /^audio\/mpeg\b/ };
const HTML = /^text\/html\b/;
const JSON_TYPE = /^application\/json\b/;

// The address must be a plain http(s) origin: no name or password, path, query or fragment.
// Anything else is turned away without being repeated, in case it holds a secret.
function originOf(text) {
  try {
    const url = new URL(text);
    const plain = ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
    return plain ? url.origin : null;
  } catch {
    return null;
  }
}
let args = null;
try {
  args = parseArgs({ options: { live: { type: 'boolean', default: false } }, allowPositionals: true });
} catch {
  // An unknown option is turned away below, unrepeated, like a bad address.
}
const origin = args && args.positionals.length <= 1 ? originOf(args.positionals[0] || 'http://localhost:8080') : null;
if (!origin) {
  console.log('Usage: node scripts/preflight.mjs [address] [--live]');
  console.log('The address is a plain origin such as http://localhost:8080 or https://gintighar.starksi.dev: no name, password, path or query.');
  process.exit(2);
}
const live = args.values.live;
const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
const runMs = live ? RUN_MS.live : RUN_MS.quick;
const run = AbortSignal.timeout(runMs);
// Every request already ends by then; this is only in case something else hangs.
setTimeout(() => {
  console.log(`\nStopped: the checks ran past ${runMs / 1000} s.`);
  process.exit(1);
}, runMs + 2000).unref();

// The fixes, worded for where the server runs. None of them deletes or reinstalls anything.
const RESTART = local ? 'Restart the server: npm start, or docker compose up --build if it runs in Docker.' : 'Redeploy the public copy from the latest main.';
const START = local ? 'Start the server: npm start, or docker compose up --build to run it in Docker.' : 'Check the public copy is running; if not, redeploy it from the latest main.';
const UPDATE = local ? 'This copy is older than main: update it to the latest main, then restart (npm start, or docker compose up --build).' : 'Deploy the latest main to the public copy, then run this again.';
const MODELS = 'Run npm run models (about 220 MB), then restart: npm start. In Docker, docker compose up --build fetches them.';
const WIFI = 'Check the Wi-Fi, or switch to a phone hotspot.';
const AGAIN = 'Wait a minute, then run this again.';
const keyFix = (name) => local
  ? `grep -c '^${name}=.' .env should print 1 (it never shows the key); then restart: npm start, or docker compose up --build.`
  : `Set ${name} in the public copy's .env, then redeploy it.`;
const budgetFix = (kind) => `Raise DAILY_${kind} or VISITOR_${kind} in ${local ? '.env and restart' : 'the public copy\'s .env and redeploy'}, or wait for midnight UTC.`;

const MARK = { pass: styleText('green', '✓'), fail: styleText('red', '✗'), warn: styleText('yellow', '!'), note: styleText('dim', '·') };
const line = (kind, text, fix) => ({ kind, text, fix });
let failed = 0;
let warned = 0;
function show(lines) {
  for (const { kind, text, fix } of [lines].flat()) {
    if (kind === 'fail') failed += 1;
    if (kind === 'warn') warned += 1;
    console.log(`${MARK[kind]} ${text}`);
    if (fix) console.log(`  → ${fix}`);
  }
}

// One request, its reply read in full. It never throws, and never waits past its own time or
// the run's. `read` is 'text', 'bytes' or 'none'. A request that got no answer has status 0,
// and `why` says so in our own words: the error itself can repeat the address.
async function call(url, { read = 'text', ms = REQUEST_MS, ...options } = {}) {
  try {
    const reply = await fetch(url, { redirect: 'manual', ...options, signal: AbortSignal.any([AbortSignal.timeout(ms), run]) });
    const type = reply.headers.get('content-type') || '';
    let body = null;
    if (read === 'text') body = await reply.text();
    else if (read === 'bytes') body = await reply.arrayBuffer();
    else await reply.body?.cancel();
    return { status: reply.status, type, body };
  } catch (error) {
    if (run.aborted) return { status: 0, why: `no answer before the ${runMs / 1000} s limit` };
    return { status: 0, why: error.name === 'TimeoutError' ? `no answer within ${ms / 1000} s` : 'no connection' };
  }
}
const at = (file) => `${origin}/${file}`;
// A reply's JSON, whatever its status, or undefined when it is not JSON.
function parsed(reply) {
  if (!reply.status || !JSON_TYPE.test(reply.type)) return undefined;
  try {
    return JSON.parse(reply.body);
  } catch {
    return undefined;
  }
}
const jsonOf = (reply) => (reply.status === 200 ? parsed(reply) : undefined);
// What went wrong with a reply, in words of our own: only its status code is repeated.
const trouble = (reply) => (reply.status ? `an unexpected answer (HTTP ${reply.status})` : reply.why);

async function timed(work) {
  const start = performance.now();
  const result = await work();
  return [result, Math.round(performance.now() - start)];
}
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''}`;

// The files among `files` that do not answer 200 with the right type. HEAD skips the download.
async function brokenOf(files) {
  const replies = await Promise.all(files.map((file) => call(at(file), { method: 'HEAD', read: 'none' })));
  return files.filter((file, i) => replies[i].status !== 200 || !TYPES[path.extname(file)].test(replies[i].type));
}

async function checkPage() {
  const page = await call(at(''));
  if (!page.status) return { up: false, lines: line('fail', `Server: ${page.why}`, START) };
  if (page.status !== 200 || !HTML.test(page.type) || !/\bGinti\b/.test(page.body) || !/src="app\.js"/.test(page.body)) {
    return { up: false, lines: line('fail', `Server: ${trouble(page)} instead of the Ginti घर page`, local ? `Check nothing else is on this port. ${RESTART}` : RESTART) };
  }
  const broken = await brokenOf(PAGE_FILES);
  if (broken.length) return { up: true, lines: line('fail', `Main page loads, but not ${some(broken)}`, UPDATE) };
  return { up: true, lines: line('pass', 'Server answers and the main page loads') };
}

// On this laptop, the models the server loads when it starts.
function checkModels() {
  const missing = MODEL_FILES.filter((file) => !fs.existsSync(path.join(root, 'models', file)));
  if (!missing.length) return line('pass', 'Models folder: voice and speech models present');
  return line('fail', `Models folder: missing ${some(missing)}`, MODELS);
}

// The keys as the browser sees them. Each value /api/config returns must be a real boolean:
// anything else means this is not the server it should be.
async function checkConfig() {
  const reply = await call(at('api/config'));
  const config = jsonOf(reply);
  const valid = config && ['llm', 'stt', 'localSpeech', 'voice'].every((key) => typeof config[key] === 'boolean')
    && Array.isArray(config.limited) && config.limited.every((kind) => typeof kind === 'string');
  if (!valid) return { config: null, lines: line('fail', `Keys: /api/config gave ${reply.status === 200 ? 'an answer in the wrong shape' : trouble(reply)}`, RESTART) };

  const lines = [];
  const untested = live ? '' : ' (not tested)';
  // A key whose budget is used up, for the day or for this visitor, is reported as not set and named in `limited`.
  if (config.llm) lines.push(line('pass', `Claude key set${untested}`));
  else if (config.limited.includes('claude')) lines.push(line('fail', 'Claude key set, but its budget is used up', budgetFix('CLAUDE_REQUESTS')));
  else lines.push(line('fail', 'Claude key not set: only the recorded demo visit will play', keyFix('ANTHROPIC_API_KEY')));

  // Live speech is Sarvam. Without it, the server's own model still turns Hindi alone into text.
  const sarvam = config.stt && !config.localSpeech;
  if (sarvam) lines.push(line('pass', `Speech key (Sarvam) set${untested}`));
  else if (config.limited.includes('speech')) lines.push(line('fail', 'Speech key (Sarvam) set, but its budget is used up: no live speech', budgetFix('SPEECH_MINUTES')));
  else lines.push(line('fail', 'Speech key (Sarvam) not set: no live speech for mixed languages', keyFix('SARVAM_API_KEY')));
  if (!sarvam) {
    lines.push(config.localSpeech
      ? line('note', 'Own Hindi speech model on: Hindi alone still becomes text')
      : line('warn', 'Own Hindi speech model off too: no speech becomes text on the server', MODELS));
  }

  if (config.voice) lines.push(line('pass', 'Voiceprints on'));
  else lines.push(line('fail', 'Voiceprints off: voices will not be told apart', MODELS));
  return { config: { ...config, sarvam }, lines };
}

async function checkDemo() {
  const broken = await brokenOf(DEMO_FILES);
  if (!broken.length) return line('pass', `Demo visit: the household, its ${DEMO.length} recorded lines and ${ASK_FILES.length} Try it lines load`);
  return line('fail', `Demo visit: ${broken.length} of ${DEMO_FILES.length} files do not load (${some(broken)})`, UPDATE);
}

// The sample household, which a copy older than main does not have: its module loads, the
// app imports it, and ?showcase=1 serves the app.
async function checkSample() {
  const [module, app, page] = await Promise.all([call(at('showcase.js')), call(at('app.js')), call(at('?showcase=1'))]);
  const loads = module.status === 200 && JS.test(module.type) && /\bexport const SHOWCASE\b/.test(module.body);
  const opens = app.status === 200 && JS.test(app.type) && app.body.includes('./showcase.js');
  const served = page.status === 200 && HTML.test(page.type) && /src="app\.js"/.test(page.body);
  if (loads && opens && served) return line('pass', 'Sample household: showcase.js loads and /?showcase=1 opens it');
  const missing = [!loads && 'showcase.js does not load', !opens && 'the app does not open it', !served && '/?showcase=1 does not serve the app'];
  return line('fail', `Sample household: ${missing.filter(Boolean).join(', ')}`, UPDATE);
}

// The middle of three round trips: the first pays for opening the connection, and one stray
// slow trip does not make the network look bad. `good` says whether a reply is a proper one.
async function tripOf(url, read, good) {
  const times = [];
  for (let i = 0; i < 3; i += 1) {
    const [reply, ms] = await timed(() => call(url, { read }));
    if (!good(reply)) return { bad: !reply.status ? reply.why : reply.status === 200 ? 'a wrong answer' : `HTTP ${reply.status}` };
    times.push(ms);
  }
  return { ms: times.sort((a, b) => a - b)[1] };
}

async function checkServerTrip() {
  const trip = await tripOf(at('api/config'), 'text', (reply) => jsonOf(reply) !== undefined);
  if (trip.bad) return line('fail', `Network: ${trip.bad} when timing the server`, local ? RESTART : `${WIFI} If it repeats, redeploy the public copy.`);
  if (trip.ms > SLOW_TRIP_MS) return line('warn', `Network: ${trip.ms} ms to the server (slow above ${SLOW_TRIP_MS} ms)`, `Answers will lag. ${WIFI}`);
  return line('pass', `Network: ${trip.ms} ms to the server`);
}

// From this laptop to a provider's API, with no key: any answer short of a server error means
// it is reachable. Only a copy on this laptop goes this way, so a problem is a warning.
async function checkProviderTrip(name, url) {
  const trip = await tripOf(url, 'none', (reply) => reply.status > 0 && reply.status < 500);
  if (trip.bad) return line('warn', `Network: ${trip.bad} when timing ${name} from this laptop`, WIFI);
  if (trip.ms > SLOW_TRIP_MS) return line('warn', `Network: ${trip.ms} ms to ${name} (slow above ${SLOW_TRIP_MS} ms)`, `Answers will lag. ${WIFI}`);
  return line('pass', `Network: ${trip.ms} ms to ${name}`);
}

// What a failed live call means, by the server's status and error code, in fixed words.
const CLAUDE_TROUBLE = {
  '503 key_not_set': ['the Claude key is not set', keyFix('ANTHROPIC_API_KEY')],
  '429 limit_reached': ['today\'s Claude budget is used up', budgetFix('CLAUDE_REQUESTS')],
  '429 too_fast': ['too many requests from this laptop this minute', AGAIN],
  '401 extract_failed': ['the Claude key was turned down', `Check the key is the current one. ${RESTART}`],
  '429 extract_failed': ['Claude is busy', AGAIN],
  // Either the server could not reach Claude, or Claude took too long: both are 504.
  '504 extract_failed': ['Claude did not answer in time, or could not be reached', `${AGAIN} If it repeats, check the server's internet connection.`],
  '502 extract_failed': ['Claude answered with an error', `${AGAIN} If it repeats, check CLAUDE_MODEL in .env.`],
  // Claude refused the request as it stands (400, 403, 404): the app does not send such a stretch again either.
  '422 extract_failed': ['Claude turned the request down as it stands, so running this again will not help', `Check CLAUDE_MODEL in .env names a model this Claude key may use. ${RESTART}`],
};
const SPEECH_TROUBLE = {
  '503 key_not_set': ['the Sarvam key is not set', keyFix('SARVAM_API_KEY')],
  '429 limit_reached': ['today\'s speech budget is used up', budgetFix('SPEECH_MINUTES')],
  '429 too_fast': ['too many requests from this laptop this minute', AGAIN],
  '502 stt_failed': ['Sarvam turned the clip down', `Check the Sarvam key is the current one. ${RESTART}`],
  '502 stt_unreachable': ['the server could not reach Sarvam', 'Check the server\'s internet connection, then run this again.'],
  // Sarvam busy or failing, after a second try or when one would not fit the speech budget.
  '503 stt_unreachable': ['Speech is busy or over its budget right now', `${AGAIN} If it repeats, the speech budget may be nearly used up (DAILY_SPEECH_MINUTES, VISITOR_SPEECH_MINUTES).`],
};
function failedCall(name, reply, table) {
  const known = table[`${reply.status} ${parsed(reply)?.error}`];
  if (known) return line('fail', `${name}: ${known[0]}`, known[1]);
  return line('fail', `${name}: ${trouble(reply)}`, reply.status ? `${AGAIN} If it repeats: ${RESTART}` : 'Check the network, then run this again.');
}

// One made-up sentence through the server to Claude and back.
async function checkClaude(config) {
  if (!config?.llm) return line('note', 'Claude call skipped: no Claude key to send it to');
  const [reply, ms] = await timed(() => call(at('api/extract'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ persons: [], utterance: 'My name is Test Kumar, I am 30' }),
    ms: CLAUDE_MS,
  }));
  const data = jsonOf(reply);
  if (!data) return failedCall('Claude', reply, CLAUDE_TROUBLE);
  const person = Array.isArray(data.updates) && data.updates.find((update) => typeof update?.name === 'string' && /test kumar/i.test(update.name));
  if (!person || !['30', 30].includes(person.age)) return line('fail', `Claude answered in ${seconds(ms)}, but the name and age did not come back`, `Run this again. If it repeats, check CLAUDE_MODEL in .env.`);
  if (ms > SLOW_CLAUDE_MS) return line('warn', `Claude answered in ${seconds(ms)} with the name and age (slow above ${seconds(SLOW_CLAUDE_MS)})`, 'Check the network lines below; a slow minute often passes.');
  return line('pass', `Claude answered in ${seconds(ms)} with the name and age`);
}

// One recorded demo line through the server to Sarvam and back. The server's own model
// reads WAV only, and the clip is MP3, so without Sarvam there is nothing to send it to.
async function checkSpeech(config) {
  if (!config?.sarvam) return line('note', 'Speech clip skipped: no Sarvam key to send it to');
  const clip = await call(at(SAMPLE_CLIP), { read: 'bytes' });
  if (clip.status !== 200 || !TYPES['.mp3'].test(clip.type)) return line('fail', `Speech: the sample clip gave ${trouble(clip)}`, clip.status ? UPDATE : 'Check the network, then run this again.');
  const [reply, ms] = await timed(() => call(at('api/transcribe'), {
    method: 'POST',
    headers: { 'content-type': 'audio/mpeg' },
    body: clip.body,
    ms: SPEECH_MS,
  }));
  const data = jsonOf(reply);
  if (!data) return failedCall('Speech', reply, SPEECH_TROUBLE);
  if (typeof data.transcript !== 'string' || !data.transcript.trim()) return line('fail', `Speech answered in ${seconds(ms)}, but with no words`, 'Run this again. If it repeats, check the Sarvam key is the current one.');
  return line('pass', `Speech answered in ${seconds(ms)} with words`);
}

console.log(`Ginti घर preflight: ${origin}${live ? ' (live)' : ''}\n`);
if (live) {
  show(line('note', 'Live: one Claude call (up to about $0.20 on a cold cache in fast mode, more if it is retried) and one speech clip (counted as 30 s of the speech budget)'));
  show(line('note', `Live: this waits up to ${CLAUDE_MS / 1000} s for Claude, and the whole run stops within ${RUN_MS.live / 1000} s`));
}

const page = await checkPage();
show(page.lines);
// The models matter even when the server is not up yet.
if (local) show(checkModels());
if (page.up) {
  const { config, lines } = await checkConfig();
  show(lines);
  show(await Promise.all([checkDemo(), checkSample()]));
  show(await checkServerTrip());
  if (live) {
    // Side by side, so the slowest sets the time; each is shown once those above it are.
    const checks = [checkClaude(config), checkSpeech(config), ...PROVIDERS.map(([name, url]) => checkProviderTrip(name, url))];
    for (const check of checks) show(await check);
  }
  // The server keeps its budgets to itself; /api/config only names a key whose budget is used up (above).
  if (config) show(line('note', `Limits: the server does not report its caps or what is left${config.limited.length ? '' : '; nothing is used up for this laptop'}`));
  if (!live) show(line('note', 'Live checks skipped: add --live to try Claude and speech once (it costs; see the README)'));
}

console.log(failed ? `\nNot ready: ${failed} ${failed === 1 ? 'check' : 'checks'} failed.` : `\nReady${warned ? `, with ${warned} ${warned === 1 ? 'warning' : 'warnings'}` : ''}.`);
process.exitCode = failed ? 1 : 0;
