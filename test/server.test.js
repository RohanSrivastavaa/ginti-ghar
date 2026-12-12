import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// Loaded into the server before it starts: its requests to Sarvam go to a stand-in on this
// machine instead, named by SARVAM_STAND_IN.
const toSarvamStandIn = `data:text/javascript,${encodeURIComponent("const sent = globalThis.fetch; globalThis.fetch = (url, init) => sent(String(url).replace('https://api.sarvam.ai', process.env.SARVAM_STAND_IN), init);")}`;

async function startServer(t, requestsPerMinute = '0', claude = null, sarvam = null, extraEnv = {}) {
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
  delete env.EXTRACT_FORMAT;
  // An inherited Node option can load an env file before server.js runs.
  delete env.NODE_OPTIONS;
  // A stand-in for Claude on this machine, with a made-up key, when a test gives one.
  if (claude) Object.assign(env, { ANTHROPIC_API_KEY: 'made-up-key', ANTHROPIC_BASE_URL: claude, CLAUDE_MODEL: 'claude-fable-5-2' });
  // The same for Sarvam.
  if (sarvam) Object.assign(env, { SARVAM_API_KEY: 'made-up-key', SARVAM_STAND_IN: sarvam });
  Object.assign(env, extraEnv);

  const child = spawn(process.execPath, [...(sarvam ? ['--import', toSarvamStandIn] : []), 'server.js'], {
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

  const request = (path, options) => fetch(`http://127.0.0.1:${port}${path}`, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  request.origin = `http://127.0.0.1:${port}`;
  return request;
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

// A stand-in for Claude's messages endpoint. It gives `reply` as Claude would: in one
// piece, or as a stream of small pieces when asked to stream. The stream stops after the
// first answer until `release` is called, so a test can see that answer arrive on its own.
// With `holdPlain`, a reply in one piece waits for `release` too. With `refuse` set it turns
// every request away, as Claude does a key it does not know. `cancelled` counts the requests
// stopped by the server before their reply was done.
async function startClaude(t, reply, { holdPlain = false } = {}) {
  const claude = { refuse: false, requests: [], cancelled: 0 };
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  claude.release = release;
  const text = JSON.stringify(reply);
  const firstAnswer = text.indexOf('}', text.indexOf('"set":[')) + 1;
  const server = createHttpServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    body = JSON.parse(body);
    claude.requests.push(body);
    res.on('close', () => { if (!res.writableFinished) claude.cancelled += 1; });
    if (claude.refuse) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
    }
    const message = { id: 'msg_made_up', type: 'message', role: 'assistant', model: body.model, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
    if (!body.stream) {
      if (holdPlain) await held;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ...message, content: [{ type: 'text', text }], stop_reason: 'end_turn' }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    event('message_start', { message: { ...message, content: [], stop_reason: null } });
    event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    for (let at = 0; at < text.length; at += 9) {
      if (at >= firstAnswer && at - 9 < firstAnswer) await held;
      event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(at, at + 9) } });
    }
    event('content_block_stop', { index: 0 });
    event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } });
    event('message_stop', {});
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { release(); server.closeAllConnections(); server.close(); });
  claude.url = `http://127.0.0.1:${server.address().port}`;
  return claude;
}

const said = (field, value, quote, sure = true) => ({ field, quote, value, shown: null, sure });
const stretch = { persons: [], context: '', utterance: '[family] मेरा नाम रवि वर्मा है। मैं खेती करता हूँ।', enumerator: 'Asha Singh' };
const currentReply = {
  enumerator_name: null,
  turns: [{ who: 'family', voice: 'family', text: 'मेरा नाम रवि वर्मा है। मैं खेती करता हूँ।' }],
  speakers: [],
  updates: [{ id: null, set: [said('name', 'Ravi Verma', 'मेरा नाम रवि वर्मा है'), said('occupation', 'farmer', 'मैं खेती करता हूँ'), said('sex', 'man', 'मेरा नाम')] }],
  remove_ids: [],
};
const { updates, ...otherReplyFields } = currentReply;
const claudeReply = {
  updates: updates.map(({ id, set }) => ({ id, set: set.map(({ field, quote, value, sure }) => ({ f: field, q: quote, v: value, s: sure })) })),
  ...otherReplyFields,
};
const asJson = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function checkExtractStream(t, reply, extraEnv, firstKey) {
  const claude = await startClaude(t, reply);
  const request = await startServer(t, '0', claude.url, null, extraEnv);

  const plain = await request('/api/extract', asJson(stretch));
  assert.equal(plain.status, 200);
  assert.match(plain.headers.get('content-type'), /^application\/json/);
  const plainBody = await plain.text();
  assert.deepEqual(Object.keys(JSON.parse(plainBody)), ['enumerator_name', 'turns', 'speakers', 'updates', 'remove_ids', 'sent']);

  const response = await request('/api/extract?stream=1', asJson(stretch));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/x-ndjson/);
  const lines = [];
  let rest = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    rest += chunk;
    while (rest.includes('\n')) {
      lines.push(rest.slice(0, rest.indexOf('\n')));
      rest = rest.slice(rest.indexOf('\n') + 1);
      // Claude is still holding back the rest of its reply, so this line can only be the first answer.
      if (lines.length === 1) claude.release();
    }
  }
  assert.equal(rest, '');
  assert.deepEqual(JSON.parse(lines[0]), { answer: { person: 0, update: { id: null, name: 'Ravi Verma', unsure: [], quotes: { name: 'मेरा नाम रवि वर्मा है' }, shown: {}, checks: { name: { sure: true, quoted: true } } }, provisional: true } });
  assert.deepEqual(JSON.parse(lines[1]).answer.update.occupation, 'farmer');
  assert.equal(JSON.parse(lines[1]).answer.provisional, true);
  assert.equal(lines.length, 3); // the answer outside the fixed options was dropped, never streamed
  assert.equal(lines[2], `{"done":${plainBody}}`);
  const [plainRequest, streamRequest] = claude.requests;
  assert.equal(Object.keys(plainRequest.output_config.format.schema.properties)[0], firstKey);
  assert.equal(plainRequest.stream, undefined);
  assert.equal(streamRequest.stream, true);
  const { stream, ...sameRequest } = streamRequest;
  assert.deepEqual(sameRequest, plainRequest);
}

test('With ?stream=1, each checked answer arrives on its own line before the rest, and the last line is the plain reply.', async (t) => {
  await checkExtractStream(t, claudeReply, {}, 'updates');
});

test('With EXTRACT_FORMAT=current, the original format works for plain and streamed extraction.', async (t) => {
  await checkExtractStream(t, currentReply, { EXTRACT_FORMAT: 'current' }, 'enumerator_name');
});

test('With ?stream=1, a request Claude turns away gets the same error reply as without it.', async (t) => {
  const claude = await startClaude(t, claudeReply);
  claude.refuse = true;
  const request = await startServer(t, '0', claude.url);
  const plain = await request('/api/extract', asJson(stretch));
  const streamed = await request('/api/extract?stream=1', asJson(stretch));
  assert.equal(plain.status, 401);
  assert.equal(streamed.status, 401);
  assert.equal(await streamed.text(), await plain.text());
});

// Sends a stretch over a plain connection the test can cut, as a phone losing its network would.
const sendStretch = (request, path) => new Promise((resolve, reject) => {
  const sending = httpRequest(`${request.origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, resolve);
  sending.on('error', reject);
  sending.end(JSON.stringify(stretch));
});
const until = async (check, what) => {
  for (let i = 0; i < 60 && !check(); i += 1) await delay(50);
  assert.ok(check(), what);
};

test('With ?stream=1, a phone that goes away in the middle of a reply stops the request to Claude, and the server keeps running.', async (t) => {
  const claude = await startClaude(t, claudeReply);
  const request = await startServer(t, '0', claude.url);
  const reply = await sendStretch(request, '/api/extract?stream=1');
  await once(reply, 'data'); // the first answer, while Claude holds back the rest
  reply.destroy(); // the connection is gone
  await until(() => claude.cancelled === 1, 'the request to Claude was not stopped');
  claude.release();
  const after = await request('/api/config');
  assert.equal(after.status, 200);
});

test('A phone that goes away while it waits for the plain reply stops the request to Claude, and the server keeps running.', async (t) => {
  const claude = await startClaude(t, claudeReply, { holdPlain: true });
  const request = await startServer(t, '0', claude.url);
  const sending = httpRequest(`${request.origin}/api/extract`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  sending.on('error', () => {}); // the test cuts it
  sending.end(JSON.stringify(stretch));
  await until(() => claude.requests.length === 1, 'the request never reached Claude');
  sending.destroy();
  await until(() => claude.cancelled === 1, 'the request to Claude was not stopped');
  claude.release();
  assert.equal(claude.requests.length, 1); // and it was not sent again
  const after = await request('/api/config');
  assert.equal(after.status, 200);
});

// A stand-in for Sarvam's speech to text. It gives the replies in `plan` in order, one to a
// request, each as { status, body, headers }, and keeps when each request came.
async function startSarvam(t, plan) {
  const sarvam = { requests: [] };
  const server = createHttpServer(async (req, res) => {
    for await (const chunk of req); // the clip itself does not matter here
    sarvam.requests.push(Date.now());
    const { status, body, headers = {} } = plan[sarvam.requests.length - 1] ?? plan.at(-1);
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  sarvam.url = `http://127.0.0.1:${server.address().port}`;
  return sarvam;
}

// Half a second of silence as the app sends it: 16-bit, one channel, 16 kHz.
const silence = Buffer.alloc(44 + 16000);
silence.write('RIFF', 0);
silence.writeUInt32LE(36 + 16000, 4);
silence.write('WAVEfmt ', 8);
silence.writeUInt32LE(16, 16);
silence.writeUInt16LE(1, 20);
silence.writeUInt16LE(1, 22);
silence.writeUInt32LE(16000, 24);
silence.writeUInt32LE(32000, 28);
silence.writeUInt16LE(2, 32);
silence.writeUInt16LE(16, 34);
silence.write('data', 36);
silence.writeUInt32LE(16000, 40);
const clip = { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: silence };
const sarvamError = (code) => ({ error: { message: `made-up ${code}`, code, request_id: 'made-up' } });
const heardWords = { status: 200, body: { transcript: 'मेरा नाम रवि है', language_code: 'hi-IN' } };

test('When Sarvam is busy for a moment, the clip goes once more a second later and its words come back.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 503, body: sarvamError('internal_server_error') }, heardWords]);
  const request = await startServer(t, '0', null, sarvam.url);
  const response = await request('/api/transcribe', clip);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { transcript: 'मेरा नाम रवि है', language: 'hi-IN' });
  assert.equal(sarvam.requests.length, 2);
  assert.ok(sarvam.requests[1] - sarvam.requests[0] >= 950);
});

for (const status of [429, 500, 502, 503]) {
  test(`When Sarvam answers ${status} twice, the reply tells the app to keep the clip and send it again later.`, async (t) => {
    const sarvam = await startSarvam(t, [{ status, body: sarvamError('rate_limit_exceeded_error') }]);
    const request = await startServer(t, '0', null, sarvam.url);
    await assertError(await request('/api/transcribe', clip), 503, 'stt_unreachable');
    assert.equal(sarvam.requests.length, 2);
  });
}

test('When the Sarvam budget is used up, the clip is not sent again and the failure is final.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 429, body: sarvamError('seat_budget_exhausted_error') }]);
  const request = await startServer(t, '0', null, sarvam.url);
  await assertError(await request('/api/transcribe', clip), 502, 'stt_failed');
  assert.equal(sarvam.requests.length, 1);
});

test('When Sarvam asks for a wait of more than a few seconds, the app is told to keep the clip at once.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 503, body: sarvamError('internal_server_error'), headers: { 'retry-after': '30' } }]);
  const request = await startServer(t, '0', null, sarvam.url);
  await assertError(await request('/api/transcribe', clip), 503, 'stt_unreachable');
  assert.equal(sarvam.requests.length, 1);
});

// Half a second of speech counts as 0.5 s against the speech budget, and a cap is given in minutes.
test('When Sarvam is busy and the speech budget has no room for the clip again, it is not sent again.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 503, body: sarvamError('internal_server_error') }, heardWords]);
  // 0.6 s: room for the 0.5 s clip once, not twice.
  const request = await startServer(t, '0', null, sarvam.url, { VISITOR_SPEECH_MINUTES: String(0.6 / 60) });
  await assertError(await request('/api/transcribe', clip), 503, 'stt_unreachable');
  assert.equal(sarvam.requests.length, 1);
});

test('A clip that does not wholly fit in what is left of the speech budget is not sent to Sarvam at all.', async (t) => {
  const sarvam = await startSarvam(t, [heardWords]);
  // 0.4 s left, a 0.5 s clip.
  const request = await startServer(t, '0', null, sarvam.url, { VISITOR_SPEECH_MINUTES: String(0.4 / 60) });
  const response = await request('/api/transcribe', clip);
  await response.body?.cancel();
  // Turned away, or read by this server's own model where it is installed: never Sarvam.
  assert.ok([200, 429].includes(response.status));
  assert.equal(sarvam.requests.length, 0);
});

const blankWords = { status: 200, body: { transcript: ' ', language_code: 'hi-IN' } };

test('Words that come back blank are fetched once more about a second later, and the second answer stands.', async (t) => {
  const sarvam = await startSarvam(t, [blankWords, heardWords]);
  const request = await startServer(t, '0', null, sarvam.url);
  const response = await request('/api/transcribe', clip);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).transcript, heardWords.body.transcript);
  assert.equal(sarvam.requests.length, 2);
  assert.ok(sarvam.requests[1] - sarvam.requests[0] >= 950);
});

test('Words blank twice mean nothing was said, so a blank clip holds up the clips after it for about two seconds at most.', async (t) => {
  const sarvam = await startSarvam(t, [blankWords, blankWords, heardWords]);
  const request = await startServer(t, '0', null, sarvam.url);
  const started = Date.now();
  const response = await request('/api/transcribe', clip);
  const took = Date.now() - started;
  assert.equal(response.status, 200);
  assert.equal((await response.json()).transcript, ' ');
  assert.equal(sarvam.requests.length, 2); // never a third time
  assert.ok(took >= 950 && took < 2500, `took ${took} ms`);
});

test('Words blank once and then a failure keep the clip on the phone to send again later.', async (t) => {
  const sarvam = await startSarvam(t, [blankWords, { status: 503, body: sarvamError('internal_server_error') }]);
  const request = await startServer(t, '0', null, sarvam.url);
  await assertError(await request('/api/transcribe', clip), 503, 'stt_unreachable');
  assert.equal(sarvam.requests.length, 2);
});

test('Blank words are not fetched again when the speech budget has no room for the clip a second time.', async (t) => {
  const sarvam = await startSarvam(t, [blankWords, heardWords]);
  const request = await startServer(t, '0', null, sarvam.url, { VISITOR_SPEECH_MINUTES: String(0.6 / 60) });
  const response = await request('/api/transcribe', clip);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).transcript, ' ');
  assert.equal(sarvam.requests.length, 1);
});

for (const cap of ['VISITOR_SPEECH_MINUTES', 'DAILY_SPEECH_MINUTES']) {
  test(`When Sarvam is busy and only part of the clip fits in what is left under ${cap}, it is not sent again.`, async (t) => {
    const sarvam = await startSarvam(t, [{ status: 503, body: sarvamError('internal_server_error') }, heardWords]);
    // 0.75 s: the first sending (0.5 s) leaves 0.25 s, less than the clip.
    const request = await startServer(t, '0', null, sarvam.url, { [cap]: String(0.75 / 60) });
    await assertError(await request('/api/transcribe', clip), 503, 'stt_unreachable');
    assert.equal(sarvam.requests.length, 1);
  });
}

test('When Sarvam is busy and a full second of speech budget is there, the clip is sent again and both sendings count.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 503, body: sarvamError('internal_server_error') }, heardWords]);
  const request = await startServer(t, '0', null, sarvam.url, { VISITOR_SPEECH_MINUTES: String(1 / 60) });
  const response = await request('/api/transcribe', clip);
  assert.equal(response.status, 200);
  assert.equal(sarvam.requests.length, 2);
  // One sending (0.5 s) would leave room under 1 s; two use it all.
  const { limited } = await (await request('/api/config')).json();
  assert.deepEqual(limited, ['speech']);
});

test('The configuration offers the words of each turn with its voiceprints only when Sarvam is there to fetch them.', async (t) => {
  const sarvam = await startSarvam(t, [heardWords]);
  const withSarvam = await (await (await startServer(t, '0', null, sarvam.url))('/api/config')).json();
  assert.equal(withSarvam.voiceWords, withSarvam.voice); // voices are told apart where their models are installed
  const without = await (await (await startServer(t))('/api/config')).json();
  assert.equal(without.voiceWords, false);
});

const warm = { method: 'POST' };

for (const [format, reply] of [['lean', claudeReply], ['current', currentReply]]) {
  test(`When a visit starts, the phone hears back at once, Sarvam is opened with no audio, and Claude is asked for one token with the instructions and answer format of a stretch in the ${format} format.`, async (t) => {
  const claude = await startClaude(t, reply, { holdPlain: true });
  const sarvam = await startSarvam(t, [{ status: 405, body: { detail: 'Method Not Allowed' } }]);
  const request = await startServer(t, '0', claude.url, sarvam.url, format === 'current' ? { EXTRACT_FORMAT: 'current' } : {});
  assert.equal((await request('/api/warm', warm)).status, 204);
  await until(() => claude.requests.length === 1 && sarvam.requests.length === 1, 'the warm-up did not reach Claude and Sarvam');
  claude.release(); // Claude was still holding its reply when the phone heard back
  const [warmUp] = claude.requests;
  assert.equal(warmUp.max_tokens, 1);
  assert.equal(warmUp.speed, 'fast');
  assert.equal((await request('/api/extract', asJson(stretch))).status, 200);
  const stretchRequest = claude.requests[1];
  assert.equal(stretchRequest.speed, 'fast');
  assert.equal(warmUp.model, stretchRequest.model);
  // The same instructions and answer format make the same cache entry, so the stretch reads what the warm-up wrote.
  assert.deepEqual(warmUp.system, stretchRequest.system);
  assert.deepEqual(warmUp.output_config, stretchRequest.output_config);
  assert.equal(Object.keys(warmUp.output_config.format.schema.properties)[0], format === 'current' ? 'enumerator_name' : 'updates');
  });
}

test('A visitor gets at most one warm-up a minute, however often the phone asks.', async (t) => {
  const claude = await startClaude(t, claudeReply);
  const sarvam = await startSarvam(t, [{ status: 405, body: { detail: 'Method Not Allowed' } }]);
  const request = await startServer(t, '0', claude.url, sarvam.url);
  for (let i = 0; i < 3; i += 1) assert.equal((await request('/api/warm', warm)).status, 204);
  await until(() => claude.requests.length === 1 && sarvam.requests.length === 1, 'the first warm-up did not reach Claude and Sarvam');
  await delay(300);
  assert.equal(claude.requests.length, 1);
  assert.equal(sarvam.requests.length, 1);
});

test('A warm-up counts against the Claude budget, and none is sent once the budget is used up.', async (t) => {
  const claude = await startClaude(t, claudeReply);
  const request = await startServer(t, '0', claude.url, null, { VISITOR_CLAUDE_REQUESTS: '1' });
  assert.equal((await request('/api/warm', warm)).status, 204);
  await until(() => claude.requests.length === 1, 'the warm-up never reached Claude');
  await assertError(await request('/api/extract', asJson(stretch)), 429, 'limit_reached');
  assert.equal((await request('/api/warm', warm)).status, 204);
  await delay(200);
  assert.equal(claude.requests.length, 1);
});

test('Without keys, a warm-up does nothing and the phone hears back at once.', async (t) => {
  const request = await startServer(t);
  assert.equal((await request('/api/warm', warm)).status, 204);
});

// A stand-in that answers every request with `body` and counts the connections opened to it.
// Like Claude and Sarvam, it does not say how long it keeps an idle connection open.
async function startCounting(t, body, status = 200) {
  const counting = { connections: 0, requests: 0 };
  const server = createHttpServer(async (req, res) => {
    for await (const chunk of req);
    counting.requests += 1;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  server.keepAliveTimeout = 0; // keeps connections open and sends no Keep-Alive header
  server.on('connection', () => { counting.connections += 1; });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  counting.url = `http://127.0.0.1:${server.address().port}`;
  return counting;
}

const claudeMessage = (text) => ({ id: 'msg_made_up', type: 'message', role: 'assistant', model: 'claude-fable-5-2', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 8, output_tokens: 1 } });

test('Requests to Claude and to Sarvam more than four seconds apart go over the connection already open.', async (t) => {
  // Node's own fetch closes a connection that has been idle for 4 seconds.
  const claude = await startCounting(t, claudeMessage(JSON.stringify({ updates: [], enumerator_name: null, turns: [], speakers: [], remove_ids: [] })));
  const sarvam = await startCounting(t, { transcript: 'हाँ', language_code: 'hi-IN' });
  const request = await startServer(t, '0', claude.url, sarvam.url);
  await request('/api/warm', warm);
  await until(() => claude.requests === 1 && sarvam.requests === 1, 'the warm-up did not reach Claude and Sarvam');
  await delay(4500);
  assert.equal((await request('/api/extract', asJson(stretch))).status, 200);
  assert.equal((await request('/api/transcribe', clip)).status, 200);
  assert.equal(claude.requests, 2);
  assert.equal(sarvam.requests, 2);
  assert.equal(claude.connections, 1);
  assert.equal(sarvam.connections, 1);
});

for (const status of [500, 529]) {
  test(`A warm-up Claude answers ${status} is not sent again, so each warm-up is one metered request.`, async (t) => {
    const claude = await startCounting(t, { type: 'error', error: { type: 'api_error', message: 'made-up failure' } }, status);
    const request = await startServer(t, '0', claude.url);
    assert.equal((await request('/api/warm', warm)).status, 204);
    await until(() => claude.requests === 1, 'the warm-up never reached Claude');
    await delay(1500); // the library would have tried again by now
    assert.equal(claude.requests, 1);
  });
}

test('When Sarvam says it worked but sends no transcript, the reply tells the app to keep the clip and send it again later.', async (t) => {
  const sarvam = await startSarvam(t, [{ status: 200, body: { request_id: 'made-up' } }]);
  const request = await startServer(t, '0', null, sarvam.url);
  await assertError(await request('/api/transcribe', clip), 502, 'stt_unreachable');
});
