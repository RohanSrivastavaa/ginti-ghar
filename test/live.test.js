import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket as Client, WebSocketServer } from 'ws';
import { RATE, liveSession, makeResampler, steadyPartial, toPcm, wavOf } from '../public/live.js';

const root = fileURLToPath(new URL('../', import.meta.url));

// Loaded into the server before it starts: its sockets to Sarvam go to a stand-in on this
// machine instead, named by SARVAM_STAND_IN.
const toSarvamStandIn = `data:text/javascript,${encodeURIComponent("const Real = globalThis.WebSocket; globalThis.WebSocket = class extends Real { constructor(url, init) { super(String(url).replace('wss://api.sarvam.ai', process.env.SARVAM_STAND_IN), init); } };")}`;

// The server on a free port, with a made-up Sarvam key when a stand-in is given. Returns the
// address of its live socket.
async function startServer(t, sarvam = null, extraEnv = {}) {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  reservation.close();
  await once(reservation, 'close');

  const env = { ...process.env, PORT: String(port), VISITOR_REQUESTS_PER_MINUTE: '0', ...extraEnv };
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'SARVAM_API_KEY', 'NODE_OPTIONS']) delete env[name];
  if (sarvam) Object.assign(env, { SARVAM_API_KEY: 'made-up-key', SARVAM_STAND_IN: sarvam.url });
  const child = spawn(process.execPath, [...(sarvam ? ['--import', toSarvamStandIn] : []), 'server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = new Promise((resolve) => child.once('close', resolve));
  t.after(async () => {
    child.kill('SIGKILL');
    await closed;
  });
  await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      if (output.includes(`Ginti Ghar is running on http://localhost:${port}\n`)) resolve();
    });
    child.once('close', (code) => reject(new Error(`Server exited before listening (code ${code}).\n${output}`)));
  });
  return `ws://127.0.0.1:${port}/api/live`;
}

// A stand-in for Sarvam's real-time socket. It records every connection: the query, the key
// it was given and the audio pieces. `script(connection, event)` says what it does on each
// message; by default it does nothing until 'end', then says a final and that the session is
// over, and leaves the socket open, as Sarvam does.
async function startSarvam(t, script = () => {}) {
  const sarvam = { connections: [] };
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  server.on('connection', (socket, req) => {
    const connection = {
      query: new URL(req.url, 'http://localhost').searchParams,
      key: req.headers['api-subscription-key'],
      audio: [],
      ended: false,
      closed: false,
      socket,
      say: (message) => socket.send(JSON.stringify(message)),
    };
    sarvam.connections.push(connection);
    socket.on('close', () => { connection.closed = true; });
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.event === 'audio_input') connection.audio.push(Buffer.from(message.audio, 'base64'));
      if (message.event === 'end') connection.ended = true;
      if (script(connection, message) !== false && message.event === 'end') {
        const seconds = connection.audio.reduce((sum, piece) => sum + piece.length, 0) / (RATE * 2);
        connection.say({ event: 'transcript.final', utterance_idx: 0, text: 'मेरा नाम रवि वर्मा है।', language: 'hi-IN', start_s: '0', end_s: String(seconds) });
        connection.say({ event: 'session.end', request_id: 'made-up', audio_duration_s: String(seconds) });
      }
    });
    connection.say({ event: 'session.begin', request_id: 'made-up' });
  });
  await once(server, 'listening');
  t.after(() => {
    for (const client of server.clients) client.terminate();
    server.close();
  });
  sarvam.url = `ws://127.0.0.1:${server.address().port}`;
  return sarvam;
}

// Waits until `check()` holds, for at most five seconds.
async function until(check) {
  for (let waited = 0; !check(); waited += 20) {
    if (waited > 5000) throw new Error('Waited five seconds for something that did not happen.');
    await delay(20);
  }
}

// `count` pieces of 100 ms of steady sound, each a little louder than the one before, so each can be told apart.
const pieces = (count) => Array.from({ length: count }, (_, i) => new Float32Array(RATE / 10).fill(0.1 + i * 0.01));
const asPcm = (piece) => Buffer.from(toPcm(piece).buffer);

// A session, with everything it reports kept in `seen`.
function session(url) {
  const seen = { partials: [], finals: [], errors: [] };
  seen.live = liveSession({
    url,
    onPartial: (partial) => seen.partials.push(partial),
    onFinal: (final) => seen.finals.push(final),
    onError: (problem) => seen.errors.push(problem),
  });
  return seen;
}

// What a raw socket to the server is told, until the server closes it.
async function rawMessages(url, options) {
  const socket = new Client(url, options);
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(data)));
  const [code] = await once(socket, 'close');
  return { messages, code };
}

test('48 kHz sound comes out at 16 kHz with each sample the mean of three.', () => {
  const resample = makeResampler(48000);
  assert.deepEqual([...resample(Float32Array.from([0.3, 0.6, 0.9, 0, 0, 0.3, 0.6]))].map((s) => +s.toFixed(6)), [0.6, 0.1]);
  assert.deepEqual([...resample(Float32Array.from([0, 0]))].map((s) => +s.toFixed(6)), [0.2]); // the sample left over waited for the rest
});

test('A second of 44.1 kHz sound read in small blocks gives a second at 16 kHz, give or take a sample.', () => {
  const resample = makeResampler(44100);
  let out = 0;
  for (let at = 0; at < 44100; at += 128) out += resample(new Float32Array(Math.min(128, 44100 - at)).fill(0.5)).length;
  assert.ok(Math.abs(out - RATE) <= 1, `${out} samples`);
});

test('8 kHz sound from a headset is read at 16 kHz, each sample twice.', () => {
  assert.deepEqual([...makeResampler(8000)(Float32Array.from([0.5, -0.5]))], [0.5, 0.5, -0.5, -0.5]);
});

test('Samples become 16-bit, and sound louder than the most there is stays at the most.', () => {
  assert.deepEqual([...toPcm(Float32Array.from([0, 0.5, -1, 2, -2]))], [0, 16383, -32767, 32767, -32767]);
});

test('Kept audio becomes a 16 kHz WAV clip the server can measure.', async () => {
  const wav = Buffer.from(await wavOf([new Int16Array([1, 2]), new Int16Array([3])]).arrayBuffer());
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), RATE);
  assert.equal(wav.readUInt16LE(32), 2);
  assert.equal(wav.readUInt32LE(40), 6);
  assert.deepEqual([wav.readInt16LE(44), wav.readInt16LE(46), wav.readInt16LE(48)], [1, 2, 3]);
});

test('A partial that is only the start of the words on screen leaves them as they are, and a changed one takes their place.', () => {
  assert.equal(steadyPartial('', 'Namaste'), 'Namaste');
  assert.equal(steadyPartial('Namaste ji. Yeh phone hamari baat', 'Namaste ji. Yeh'), 'Namaste ji. Yeh phone hamari baat');
  assert.equal(steadyPartial('Namaste ji. Yeh phone hamari baat sun', 'Namaste ji. Yeh phone hamari baat sunkar'), 'Namaste ji. Yeh phone hamari baat sunkar');
  assert.equal(steadyPartial('मेरा नाम रवि', 'मेरा नाम रवी वर्मा'), 'मेरा नाम रवी वर्मा');
});

test('Without a Sarvam key, the live socket says so and closes, the phone does not open it again, and its speech comes back as a clip.', async (t) => {
  const url = await startServer(t);
  const raw = await rawMessages(url);
  assert.deepEqual(raw.messages, [{ event: 'error', error: 'key_not_set', message: 'Sarvam key not set.', retry: false }]);

  const seen = session(url);
  for (const piece of pieces(3)) seen.live.push(piece);
  await until(() => seen.errors.length);
  await delay(700); // longer than the wait before a socket is opened again
  assert.equal(seen.errors.length, 1);
  assert.equal(seen.errors[0].error, 'key_not_set');
  assert.equal(seen.errors[0].clips.length, 1);
  assert.equal((await seen.errors[0].clips[0].arrayBuffer()).byteLength, 44 + 3 * (RATE / 10) * 2);
});

test('Audio goes on to Sarvam with the key in a header, and only its partial and final words come back to the phone.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event === 'audio_input' && connection.audio.length === 3) connection.say({ event: 'transcript.partial', utterance_idx: 0, text: 'मेरा नाम' });
  });
  const url = await startServer(t, sarvam);
  const phone = new Client(`${url}?language=hi-IN`);
  const messages = [];
  phone.on('message', (data) => messages.push(JSON.parse(data)));
  await until(() => messages.length);
  assert.deepEqual(messages, [{ event: 'ready' }]);
  const sent = pieces(4).map(asPcm);
  for (const piece of sent) phone.send(piece);
  await until(() => sarvam.connections[0]?.audio.length === 4);
  const endedAt = Date.now();
  phone.send(JSON.stringify({ event: 'end' }));
  const [code] = await once(phone, 'close');
  // At once when Sarvam says its session is over, not after the 5 seconds the server waits at most.
  assert.ok(Date.now() - endedAt < 1000, `closed after ${Date.now() - endedAt} ms`);

  const [connection] = sarvam.connections;
  assert.equal(connection.key, 'made-up-key');
  assert.deepEqual(Object.fromEntries(connection.query), { language_code: 'hi-IN', model: 'saaras:v4', mode: 'codemix', stream_type: 'fast', silence_duration_ms: '500', return_timestamps: 'true', sample_rate: '16000', encoding: 'linear16' });
  assert.deepEqual(connection.audio, sent);
  assert.ok(connection.ended);
  assert.equal(code, 1000);
  assert.deepEqual(messages, [
    { event: 'ready' },
    { event: 'partial', utterance: 0, text: 'मेरा नाम' },
    { event: 'final', utterance: 0, text: 'मेरा नाम रवि वर्मा है।', language: 'hi-IN', start: 0, end: 0.4 },
  ]);
  await until(() => connection.closed); // Sarvam left its socket open after the session ended; the server closed it
});

test('A language Sarvam does not stream in is left for it to tell.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam);
  const phone = new Client(`${url}?language=od-IN`);
  await once(phone, 'message');
  assert.equal(sarvam.connections[0].query.get('language_code'), 'auto');
  phone.close();
});

test('A whole session: the partial words come once each, the final covers the speech, and stop() hands nothing back.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event !== 'audio_input') return;
    const said = ['मेरा', 'मेरा', 'मेरा नाम', 'मेरा', 'मेरा नाम रवि'][connection.audio.length - 1];
    if (said) connection.say({ event: 'transcript.partial', utterance_idx: 0, text: said });
  });
  const seen = session(await startServer(t, sarvam));
  for (const piece of pieces(5)) seen.live.push(piece);
  await until(() => sarvam.connections[0]?.audio.length === 5);
  seen.live.push(new Float32Array(RATE / 20).fill(0.2)); // 50 ms more: under a piece, it goes at stop()
  assert.deepEqual(await seen.live.stop(), []);
  assert.deepEqual(seen.partials, [{ utterance: 0, text: 'मेरा' }, { utterance: 0, text: 'मेरा नाम' }, { utterance: 0, text: 'मेरा नाम रवि' }]);
  assert.deepEqual(seen.finals, [{ utterance: 0, text: 'मेरा नाम रवि वर्मा है।', language: 'hi-IN', start: 0, end: 0.55 }]);
  assert.equal(sarvam.connections[0].audio.at(-1).length, RATE / 20 * 2);
  assert.deepEqual(seen.errors, []);
});

test('When Sarvam drops the connection, the phone opens it once more, sends again the audio no final covered, and the words still come.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (sarvam.connections.length > 1 || message.event !== 'audio_input') return;
    if (connection.audio.length === 3) connection.say({ event: 'transcript.final', utterance_idx: 0, text: 'नमस्ते जी।', end_s: '0.2' });
    if (connection.audio.length === 5) connection.socket.terminate();
  });
  const seen = session(await startServer(t, sarvam));
  const sent = pieces(5);
  for (const piece of sent) seen.live.push(piece);
  await until(() => sarvam.connections[1]?.audio.length === 3);
  assert.deepEqual(await seen.live.stop(), []);

  // The first two pieces were in the first final; the three after it went again.
  assert.deepEqual(sarvam.connections[1].audio, sent.slice(2).map(asPcm));
  assert.deepEqual(seen.finals.map((final) => [final.utterance, final.text]), [[0, 'नमस्ते जी।'], [1, 'मेरा नाम रवि वर्मा है।']]);
  // The second socket's audio began 0.2 seconds into the session, so its final's times start there.
  assert.deepEqual(seen.finals.map(({ start, end }) => [start, end]), [[null, 0.2], [0.2, 0.5]]);
  assert.deepEqual(seen.errors, []);
});

test('Audio sent all at once when the socket opens, as after a reconnection, all goes on to Sarvam and is not taken for a stalled connection.', async (t) => {
  const sarvam = await startSarvam(t);
  const seen = session(await startServer(t, sarvam));
  const sent = pieces(200); // 20 seconds, kept on the phone until the socket opens
  for (const piece of sent) seen.live.push(piece);
  await until(() => sarvam.connections[0]?.audio.length === 200 || seen.errors.length);
  assert.deepEqual(seen.errors, []);
  assert.deepEqual(await seen.live.stop(), []);
  assert.equal(seen.finals.length, 1);
});

test('When the socket drops again before any words come, the session ends and hands the speech back as a WAV clip.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event === 'audio_input') connection.socket.terminate();
  });
  const seen = session(await startServer(t, sarvam));
  for (const piece of pieces(4)) seen.live.push(piece);
  await until(() => seen.errors.length);
  assert.equal(sarvam.connections.length, 2);
  const [problem] = seen.errors;
  assert.equal(problem.error, 'stt_unreachable');
  assert.equal(problem.clips.length, 1);
  const wav = Buffer.from(await problem.clips[0].arrayBuffer());
  assert.deepEqual(wav.subarray(44), Buffer.concat(pieces(4).map(asPcm)));
  assert.deepEqual(await seen.live.stop(), []);
});

test('When audio stops leaving the phone without the socket closing, it is given up and opened once more, and the audio goes again.', async (t) => {
  // Stand-ins for the phone's socket, made here instead of reaching a server. Each says the server
  // is listening as soon as it is made. The first takes audio but never sends it on, as a socket
  // does when the phone's network has gone without a word; it never closes either.
  const made = [];
  const Real = globalThis.WebSocket;
  globalThis.WebSocket = class {
    static CLOSED = 3;
    constructor() {
      this.sent = [];
      this.bufferedAmount = 0;
      this.readyState = 1;
      made.push(this);
      setTimeout(() => this.onmessage?.({ data: JSON.stringify({ event: 'ready' }) }));
    }
    send(data) {
      if (typeof data === 'string') return setTimeout(() => this.onclose?.()); // 'end': nothing more to say
      this.sent.push(Buffer.from(data.buffer));
      if (made.length === 1) this.bufferedAmount += data.byteLength;
    }
    close() {
      this.closed = true;
    }
  };
  t.after(() => { globalThis.WebSocket = Real; });

  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(31);
  for (const piece of sent) seen.live.push(piece);
  assert.ok(made[0].closed);
  assert.equal(made[0].sent.length, 31); // 3.1 seconds unsent, past the 3 allowed
  await until(() => made[1]?.sent.length === 31);
  assert.deepEqual(made[1].sent, sent.map(asPcm));
  // No final came, so stop() hands all of it back for the clip path.
  assert.equal((await seen.live.stop()).length, 1);
  assert.deepEqual(seen.errors, []);
});

test('A phone that sends no audio is let go after the idle time, and silence is not handed back.', async (t) => {
  const sarvam = await startSarvam(t);
  const seen = session(await startServer(t, sarvam, { LIVE_IDLE_MS: '300' }));
  seen.live.push(new Float32Array(RATE / 10)); // one quiet piece, then nothing
  await until(() => seen.errors.length);
  assert.equal(sarvam.connections.length, 2); // opened once more, then given up
  assert.deepEqual(seen.errors.map(({ error, clips }) => [error, clips.length]), [['idle', 0]]);
  await until(() => sarvam.connections.every((connection) => connection.closed));
});

test('Each piece of audio counts against the speech budget, and past it the phone is told the limit is reached and nothing more goes to Sarvam.', async (t) => {
  const sarvam = await startSarvam(t);
  const seen = session(await startServer(t, sarvam, { VISITOR_SPEECH_MINUTES: '0.0125' })); // 0.75 seconds
  for (const piece of pieces(10)) seen.live.push(piece);
  await until(() => seen.errors.length);
  assert.equal(seen.errors[0].error, 'limit_reached');
  assert.equal(sarvam.connections.length, 1);
  assert.equal(sarvam.connections[0].audio.length, 7);
  // No final came, so all of it comes back for the clip path.
  assert.equal((await seen.errors[0].clips[0].arrayBuffer()).byteLength, 44 + 10 * (RATE / 10) * 2);
});

test('A second live socket in the same minute is refused when the limit is one a minute.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { VISITOR_REQUESTS_PER_MINUTE: '1' });
  const phone = new Client(url);
  await once(phone, 'message');
  const second = await rawMessages(url);
  assert.equal(second.messages[0].error, 'too_fast');
  assert.equal(second.messages[0].retry, false);
  phone.close();
});

test('A piece of more than half a second of audio closes the socket, and none of it goes to Sarvam.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam);
  const phone = new Client(url);
  await once(phone, 'message');
  phone.send(Buffer.alloc(RATE + 2));
  const [code] = await once(phone, 'close');
  assert.equal(code, 1009);
  assert.deepEqual(sarvam.connections[0].audio, []);
});

test('A page from another site cannot open a live socket, and no other path speaks WebSocket.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam);
  for (const [address, options] of [[url, { origin: 'https://elsewhere.example' }], [url.replace('/api/live', '/api/other'), {}]]) {
    const socket = new Client(address, options);
    const [error] = await once(socket, 'error');
    assert.match(error.message, /socket hang up|ECONNRESET/);
  }
  assert.equal(sarvam.connections.length, 0);
  const same = new Client(url, { origin: url.replace('ws://', 'http://').replace('/api/live', '') });
  assert.deepEqual(JSON.parse((await once(same, 'message'))[0]), { event: 'ready' });
  same.close();
});
