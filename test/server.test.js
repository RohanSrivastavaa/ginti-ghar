import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

async function startServer(t, requestsPerMinute = '0') {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  reservation.close();
  await once(reservation, 'close');

  const env = { ...process.env, PORT: String(port), VISITOR_REQUESTS_PER_MINUTE: requestsPerMinute };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.SARVAM_API_KEY;
  // An inherited Node option can load an env file before server.js runs.
  delete env.NODE_OPTIONS;

  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env,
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

  return (path, options) => fetch(`http://127.0.0.1:${port}${path}`, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
}

const emptyAudio = { method: 'POST', headers: { 'Content-Type': 'audio/wav' } };

async function assertError(response, status, error) {
  assert.equal(response.status, status);
  assert.equal((await response.json()).error, error);
}

test('The server handles requests without API keys.', async (t) => {
  const request = await startServer(t);

  await t.test('The main page loads and mentions Ginti.', async () => {
    const response = await request('/');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /\bGinti\b/i);
  });

  await t.test('The configuration reports that the Claude key is missing.', async () => {
    const response = await request('/api/config');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).llm, false);
  });

  await t.test('Extraction reports that the Claude key is missing.', async () => {
    const response = await request('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    await assertError(response, 503, 'key_not_set');
  });

  await t.test('Transcription rejects an empty audio body.', async () => {
    await assertError(await request('/api/transcribe', emptyAudio), 400, 'no_audio');
  });

  await t.test('Voiceprints reject empty audio when available and report missing models otherwise.', async () => {
    const config = await request('/api/config');
    assert.equal(config.status, 200);
    const { voice } = await config.json();
    assert.equal(typeof voice, 'boolean');

    const response = await request('/api/voiceprint', emptyAudio);
    if (voice) {
      await assertError(response, 400, 'no_audio');
    } else {
      await assertError(response, 503, 'no_voiceprints');
    }
  });

  for (const [path, method] of [['/.env', 'HEAD'], ['/server.js', 'GET'], ['/package.json', 'GET']]) {
    await t.test(`The server does not serve ${path}.`, async () => {
      // HEAD checks whether .env is served without requesting its contents.
      const response = await request(path, { method });
      await response.body?.cancel();
      assert.equal(response.status, 404);
    });
  }
});

test('A limit of two requests per minute rejects the third request to the same endpoint.', async (t) => {
  const request = await startServer(t, '2');

  await assertError(await request('/api/transcribe', emptyAudio), 400, 'no_audio');
  await assertError(await request('/api/transcribe', emptyAudio), 400, 'no_audio');
  await assertError(await request('/api/transcribe', emptyAudio), 429, 'too_fast');
});
