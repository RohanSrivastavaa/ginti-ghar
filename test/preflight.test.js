import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const MODEL_FILES = ['turns.onnx', 'voiceprint.onnx', 'speech/vocabularies/hi_vocab.json', 'speech/onnx/swanada_hi_ctc_int8.onnx'];

// The environment for both the server and the preflight: no keys, and nothing that could load an env file or force colour.
function keylessEnv(extra = {}) {
  const env = { ...process.env, NO_COLOR: '1', ...extra };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.SARVAM_API_KEY;
  delete env.NODE_OPTIONS;
  delete env.FORCE_COLOR;
  return env;
}

async function freePort() {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  reservation.close();
  await once(reservation, 'close');
  return port;
}

async function startServer(t) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: keylessEnv({ PORT: String(port), VISITOR_REQUESTS_PER_MINUTE: '0' }),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  t.after(async () => {
    child.kill('SIGKILL');
    await closed;
  });

  const ready = new Promise((resolve, reject) => {
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      if (output.includes(`Ginti Ghar is running on http://localhost:${port}\n`)) resolve();
    });
    child.once('error', reject);
    child.once('close', (code) => reject(new Error(`Server exited before listening (code ${code}).\n${output}`)));
  });
  await Promise.race([
    ready,
    delay(10000, undefined, { ref: false }).then(() => {
      throw new Error('The server did not start within 10 seconds.');
    }),
  ]);
  return `http://127.0.0.1:${port}`;
}

// A stand-in for a broken or wrong server. Every path gets the main page, as a server that
// falls back to it would, except what `handle` answers itself (it returns true when it has).
const PAGE = '<!doctype html><title>Ginti घर</title><script type="module" src="app.js"></script>';
async function fakeServer(t, handle = () => false) {
  const server = http.createServer((req, res) => {
    if (handle(req, res)) return;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PAGE);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}
// A fake /api/config: `answer(n)` gives the status and body for its nth request.
const config = (answer) => {
  let n = 0;
  return (req, res) => {
    if (req.url !== '/api/config') return false;
    const [status, body] = answer((n += 1));
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
    return true;
  };
};
const KEYS_SET = { llm: true, stt: true, localSpeech: false, voice: true, limited: [] };

// Runs the preflight. Without --live it calls nothing but the address it is given. With --live,
// `providers` is a stand-in on this machine for Claude's and Sarvam's APIs: this run's fetch is
// wrapped, before the script starts, to send the probes meant for them there instead. The
// script itself always aims at the real ones.
function preflight(args, { providers } = {}) {
  const redirect = `const real = globalThis.fetch;
globalThis.fetch = (url, options) => real(String(url).replace(/^https:\\/\\/api\\.(anthropic\\.com|sarvam\\.ai)\\//, ${JSON.stringify(`${providers}/`)}), options);`;
  const hook = providers ? ['--import', `data:text/javascript,${encodeURIComponent(redirect)}`] : [];
  return new Promise((resolve) => {
    execFile(process.execPath, [...hook, 'scripts/preflight.mjs', ...args], { cwd: root, env: keylessEnv(), timeout: 60000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

// Every cross comes with a line under it that says what to do.
function assertEachCrossHasAFix(stdout) {
  const lines = stdout.split('\n');
  lines.forEach((line, i) => {
    if (line.startsWith('✗')) assert.match(lines[i + 1], /^ {2}→ \S/, `no fix under "${line}"`);
  });
}

test('Against a server with no keys, the preflight crosses both keys, passes the rest, and exits with 1.', async (t) => {
  const url = await startServer(t);
  const { voice, localSpeech } = await (await fetch(`${url}/api/config`)).json();
  const { code, stdout } = await preflight([url]);

  assert.equal(code, 1);
  assert.match(stdout, /^✓ Server answers and the main page loads$/m);
  assert.match(stdout, /^✗ Claude key not set/m);
  assert.match(stdout, /^✗ Speech key \(Sarvam\) not set/m);
  assert.match(stdout, localSpeech ? /^· Own Hindi speech model on/m : /^! Own Hindi speech model off too/m);
  assert.match(stdout, voice ? /^✓ Voiceprints on$/m : /^✗ Voiceprints off/m);
  const models = MODEL_FILES.every((file) => fs.existsSync(new URL(`../models/${file}`, import.meta.url)));
  assert.match(stdout, models ? /^✓ Models folder/m : /^✗ Models folder: missing/m);
  assert.match(stdout, /^✓ Demo visit: the household, its 22 recorded lines and 7 Try it lines load$/m);
  assert.match(stdout, /^✓ Sample household: showcase\.js loads and \/\?showcase=1 opens it$/m);
  assert.match(stdout, /^[✓!] Network: \d+ ms to the server/m);
  assert.match(stdout, /^· Limits: the server does not report its caps or what is left; nothing is used up for this laptop$/m);
  assert.match(stdout, /^· Live checks skipped/m);
  assert.doesNotMatch(stdout, /Claude's API|Sarvam's API|Claude answered|Speech answered/);

  const crosses = stdout.split('\n').filter((line) => line.startsWith('✗')).length;
  assert.equal(crosses, 2 + (voice ? 0 : 1) + (models ? 0 : 1));
  assert.match(stdout, new RegExp(`^Not ready: ${crosses} checks failed\\.$`, 'm'));
  assertEachCrossHasAFix(stdout);
});

test('With no server at the address, the preflight says to start one and exits with 1.', async () => {
  const { code, stdout } = await preflight([`http://127.0.0.1:${await freePort()}`]);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Server: no connection$/m);
  assert.match(stdout, /→ Start the server: npm start, or docker compose up --build/);
  assert.doesNotMatch(stdout, /Claude key|Demo visit|Network/);
  assertEachCrossHasAFix(stdout);
});

test('An address that is not a plain http origin is turned away with 2, and not repeated.', async () => {
  for (const args of [['http://someone:hunter2@127.0.0.1:1'], ['http://127.0.0.1:1/?key=hunter2'], ['http://127.0.0.1:1/hunter2'], ['ftp://127.0.0.1/'], ['--key=hunter2'], ['http://127.0.0.1:1', 'http://127.0.0.1:2']]) {
    const { code, stdout } = await preflight(args);
    assert.equal(code, 2, args.join(' '));
    assert.match(stdout, /^Usage: /);
    assert.doesNotMatch(stdout, /hunter2/);
  }
});

test('A server that answers every path with the main page fails the files, the keys, the sample and the timing.', async (t) => {
  const { code, stdout } = await preflight([await fakeServer(t)]);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Main page loads, but not app\.js, schema\.js, i18n\.js, …$/m);
  assert.match(stdout, /^✗ Keys: \/api\/config gave an answer in the wrong shape$/m);
  assert.match(stdout, /^✗ Demo visit: (\d+) of \1 files do not load/m);
  assert.match(stdout, /^✗ Sample household: showcase\.js does not load, the app does not open it$/m);
  assert.match(stdout, /latest main/);
  assert.match(stdout, /^✗ Network: a wrong answer when timing the server$/m);
  assertEachCrossHasAFix(stdout);
});

test('A configuration that fails with 503 is a cross, and what the server said is not repeated.', async (t) => {
  const url = await fakeServer(t, config(() => [503, { error: 'broken', message: 'sk-ant-made-up-secret' }]));
  const { code, stdout } = await preflight([url]);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Keys: \/api\/config gave an unexpected answer \(HTTP 503\)$/m);
  assert.match(stdout, /^✗ Network: HTTP 503 when timing the server$/m);
  assert.doesNotMatch(stdout, /sk-ant|made-up-secret|broken/);
});

test('A configuration that says "true" as a string instead of a boolean is a cross.', async (t) => {
  const url = await fakeServer(t, config(() => [200, { ...KEYS_SET, llm: 'true', voice: 'true' }]));
  const { code, stdout } = await preflight([url]);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Keys: \/api\/config gave an answer in the wrong shape$/m);
  assert.doesNotMatch(stdout, /Claude key set/);
});

test('Without --live, keys that are set are marked as not tested, and a 502 while timing is a cross.', async (t) => {
  const url = await fakeServer(t, config((n) => (n === 1 ? [200, KEYS_SET] : [502, {}])));
  const { code, stdout } = await preflight([url]);

  assert.equal(code, 1);
  assert.match(stdout, /^✓ Claude key set \(not tested\)$/m);
  assert.match(stdout, /^✓ Speech key \(Sarvam\) set \(not tested\)$/m);
  assert.doesNotMatch(stdout, /Own Hindi speech model/);
  assert.match(stdout, /^✗ Network: HTTP 502 when timing the server$/m);
});

test('A main page whose body stalls ends as a cross within its own time, with nothing thrown.', async (t) => {
  const url = await fakeServer(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<!doctype html><title>Ginti'); // and never the rest
    return true;
  });
  const started = Date.now();
  const { code, stdout, stderr } = await preflight([url]);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Server: no answer within 5 s$/m);
  assert.equal(stderr, '');
  assert.ok(Date.now() - started < 15000);
});

test('The preflight reads nothing from the environment, so no variable can point its probes elsewhere.', () => {
  assert.doesNotMatch(fs.readFileSync(new URL('../scripts/preflight.mjs', import.meta.url), 'utf8'), /process\.env/);
});

test('With --live, a Claude call that ran out of time and a busy Sarvam each get their own words.', async (t) => {
  const replies = {
    '/api/config': [200, 'application/json', JSON.stringify(KEYS_SET)],
    '/api/extract': [504, 'application/json', JSON.stringify({ error: 'extract_failed', message: 'Claude took too long to answer. Try again in a moment.' })],
    '/demo-audio/07.mp3': [200, 'audio/mpeg', 'ID3'],
    '/api/transcribe': [503, 'application/json', JSON.stringify({ error: 'stt_unreachable', message: 'Speech recognition is busy. Try again in a moment.' })],
  };
  const url = await fakeServer(t, (req, res) => {
    const reply = replies[req.url];
    if (!reply) return false;
    res.writeHead(reply[0], { 'content-type': reply[1] });
    res.end(reply[2]);
    return true;
  });
  let probes = 0;
  const providers = await fakeServer(t, () => {
    probes += 1;
    return false; // any answer short of a server error counts as reachable
  });
  const { code, stdout } = await preflight([url, '--live'], { providers });

  assert.equal(code, 1);
  assert.match(stdout, /^· Live: this waits up to 65 s for Claude, and the whole run stops within 80 s$/m);
  assert.match(stdout, /^✗ Claude: Claude did not answer in time, or could not be reached$/m);
  assert.match(stdout, /^✗ Speech: Speech is busy or over its budget right now$/m);
  assert.match(stdout, /^✓ Network: \d+ ms to Claude's API$/m);
  assert.match(stdout, /^✓ Network: \d+ ms to Sarvam's API$/m);
  assert.equal(probes, 6); // three round trips to each, all to the stand-in and none to the internet
  assert.doesNotMatch(stdout, /could not reach Claude|took too long|Speech recognition is busy/);
  assertEachCrossHasAFix(stdout);
});

test('With --live, a Claude call turned down as it stands says so, and says that running it again will not help.', async (t) => {
  const replies = {
    '/api/config': [200, 'application/json', JSON.stringify(KEYS_SET)],
    '/api/extract': [422, 'application/json', JSON.stringify({ error: 'extract_failed', message: 'Claude would not take this stretch (404).' })],
    '/demo-audio/07.mp3': [200, 'audio/mpeg', 'ID3'],
    '/api/transcribe': [200, 'application/json', JSON.stringify({ transcript: 'नमस्ते' })],
  };
  const url = await fakeServer(t, (req, res) => {
    const reply = replies[req.url];
    if (!reply) return false;
    res.writeHead(reply[0], { 'content-type': reply[1] });
    res.end(reply[2]);
    return true;
  });
  const providers = await fakeServer(t, () => false);
  const { code, stdout } = await preflight([url, '--live'], { providers });

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Claude: Claude turned the request down as it stands, so running this again will not help$/m);
  assert.match(stdout, /^ {2}→ Check CLAUDE_MODEL in \.env names a model this Claude key may use\. /m);
  assert.doesNotMatch(stdout, /would not take this stretch/);
  assertEachCrossHasAFix(stdout);
});
