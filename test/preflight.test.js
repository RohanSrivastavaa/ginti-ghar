import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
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

// Runs the preflight without --live, so it calls nothing but the server at `url`.
function preflight(url) {
  return new Promise((resolve) => {
    execFile(process.execPath, ['scripts/preflight.mjs', url], { cwd: root, env: keylessEnv(), timeout: 30000 }, (error, stdout) => {
      resolve({ code: error ? error.code : 0, stdout });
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
  const { voice } = await (await fetch(`${url}/api/config`)).json();
  const { code, stdout } = await preflight(url);

  assert.equal(code, 1);
  assert.match(stdout, /^✓ Server answers and the main page loads$/m);
  assert.match(stdout, /^✗ Claude key not set/m);
  assert.match(stdout, /^✗ Speech key not set/m);
  assert.match(stdout, voice ? /^✓ Voiceprints on$/m : /^✗ Voiceprints off/m);
  const models = MODEL_FILES.every((file) => fs.existsSync(new URL(`../models/${file}`, import.meta.url)));
  assert.match(stdout, models ? /^✓ Models folder/m : /^✗ Models folder: missing/m);
  assert.match(stdout, /^✓ Demo visit: the household, its 22 recorded lines and 2 questions load$/m);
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
  const { code, stdout } = await preflight(`http://127.0.0.1:${await freePort()}`);

  assert.equal(code, 1);
  assert.match(stdout, /^✗ Server: no answer from http:\/\/127\.0\.0\.1:\d+$/m);
  assert.match(stdout, /→ Start it: npm start/);
  assert.doesNotMatch(stdout, /Claude key|Demo visit|Network/);
  assertEachCrossHasAFix(stdout);
});
