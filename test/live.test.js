import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createConnection, createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket as Client, WebSocketServer } from 'ws';
import vm from 'node:vm';
import { READER, RATE, asleep, handoff, liveLanguage, liveSession, makeResampler, startRun, steadyPartial, taskLine, toPcm, voiceAt, wavOf } from '../public/live.js';
import { clipQueue } from '../public/voiceprints.js';

const root = fileURLToPath(new URL('../', import.meta.url));

// The page a live socket is opened from, as a browser names it in the Origin header: the server's
// own address. Node's own WebSocket sends no Origin, so here it is given the page's, as a browser
// would; the raw sockets below get it the same way.
const pageOf = (url) => new URL(url).origin.replace(/^ws/, 'http');
const NodeSocket = globalThis.WebSocket;
globalThis.WebSocket = class extends NodeSocket {
  constructor(url, init) {
    super(url, init ?? { headers: { origin: pageOf(url) } });
  }
};
const phoneAt = (url, options = {}) => new Client(url, { origin: pageOf(url), ...options });

// Loaded into the server before it starts: its sockets to Sarvam go to a stand-in on this
// machine instead, named by SARVAM_STAND_IN. With SARVAM_STUCK set, what the server sends Sarvam
// is taken but never goes out, as on a connection that has stalled without closing.
const toSarvamStandIn = `data:text/javascript,${encodeURIComponent(`
const Real = globalThis.WebSocket;
globalThis.WebSocket = class extends Real {
  constructor(url, init) {
    super(String(url).replace('wss://api.sarvam.ai', process.env.SARVAM_STAND_IN), init);
    this.stuck = 0;
  }
  send(data) {
    if (process.env.SARVAM_STUCK) this.stuck += data.length;
    else super.send(data);
  }
  get bufferedAmount() {
    return this.stuck + super.bufferedAmount;
  }
};`)}`;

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
      events: [], // what the server said besides audio, in order: speech_start, flush, speech_end, end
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
      else connection.events.push(message.event);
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
  const socket = phoneAt(url, options);
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(data)));
  const [code] = await once(socket, 'close');
  return { messages, code };
}

// Whether the server turned a socket away before it could open (true), or let it open (false).
const refused = (socket) => new Promise((resolve) => {
  socket.once('error', () => resolve(true));
  socket.once('open', () => {
    socket.close();
    resolve(false);
  });
});

// A raw socket to the server, with everything it is told kept in `messages`.
async function readyPhone(url, options) {
  const phone = phoneAt(url, options);
  phone.messages = [];
  phone.on('message', (data) => phone.messages.push(JSON.parse(data)));
  await until(() => phone.messages.length);
  return phone;
}

// Stand-ins for the phone's socket, made in place of reaching a server, for the tests of what the
// phone keeps. Each says the server is listening as soon as it is made and keeps the audio it is
// sent; `say` brings it a message from the server, and `drop` closes it as a broken connection
// would. The first `stalled` of them take audio but never send it on, and never close, as a
// socket does when the phone's network has gone without a word.
function standIns(t, { stalled = 0 } = {}) {
  const made = [];
  const Before = globalThis.WebSocket;
  globalThis.WebSocket = class {
    static CLOSED = 3;
    constructor() {
      this.sent = [];
      this.bufferedAmount = 0;
      this.readyState = 1;
      this.stalled = made.length < stalled;
      made.push(this);
      setTimeout(() => this.say({ event: 'ready' }));
    }
    say(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
    send(data) {
      this.log ||= [];
      if (typeof data === 'string') {
        const { event } = JSON.parse(data);
        (this.said ||= []).push(event);
        this.log.push(event);
        if (event === 'end') setTimeout(() => this.drop()); // nothing more to say
        return;
      }
      this.sent.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
      this.log.push(data.byteLength / 2);
      if (this.stalled) this.bufferedAmount += data.byteLength;
    }
    drop() {
      this.readyState = 3;
      this.onclose?.();
    }
    close() {
      this.closed = true;
    }
  };
  t.after(() => { globalThis.WebSocket = Before; });
  return made;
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
  const phone = phoneAt(`${url}?language=hi-IN`);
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
  assert.deepEqual(Object.fromEntries(connection.query), { language_code: 'hi-IN', model: 'saaras:v4', mode: 'codemix', stream_type: 'fast', endpointing: 'manual', return_timestamps: 'true', sample_rate: '16000', encoding: 'linear16' });
  assert.deepEqual(connection.events, ['speech_start', 'speech_end', 'end']); // one turn, opened at the start and ended at the end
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
  const phone = phoneAt(`${url}?language=od-IN`);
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
  assert.deepEqual(seen.finals.map(({ audio, clip, ...final }) => final), [{ utterance: 0, text: 'मेरा नाम रवि वर्मा है।', language: 'hi-IN', start: 0, end: 0.55 }]);
  assert.equal(seen.finals[0].audio.size, 44 + (5 * RATE / 10 + RATE / 20) * 2); // its sentence's audio, as a clip
  assert.equal(sarvam.connections[0].audio.at(-1).length, RATE / 20 * 2);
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
  const made = standIns(t, { stalled: 1 });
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
  const phone = phoneAt(url);
  await once(phone, 'message');
  const second = await rawMessages(url);
  assert.equal(second.messages[0].error, 'too_fast');
  assert.equal(second.messages[0].retry, false);
  phone.close();
});

test('A piece of more than half a second of audio closes the socket, and none of it goes to Sarvam.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam);
  const phone = phoneAt(url);
  await once(phone, 'message');
  phone.send(Buffer.alloc(RATE + 2));
  const [code] = await once(phone, 'close');
  assert.equal(code, 1009);
  assert.deepEqual(sarvam.connections[0].audio, []);
});

test('Only a page from this server may open a live socket: not another site, not one that looks like it, and not a request with no page at all.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam);
  const own = pageOf(url);
  for (const origin of ['https://elsewhere.example', `${own}.elsewhere.example`, own.replace('http:', 'https:'), undefined]) {
    assert.ok(await refused(new Client(url, origin ? { origin } : {})), String(origin));
  }
  assert.ok(await refused(phoneAt(url.replace('/api/live', '/api/other'))));
  assert.equal(sarvam.connections.length, 0);
  const same = phoneAt(url);
  assert.deepEqual(JSON.parse((await once(same, 'message'))[0]), { event: 'ready' });
  same.close();
});

test('With LIVE_ORIGINS set, only those pages may open a live socket, named exactly.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { LIVE_ORIGINS: 'https://ginti.example.in, https://demo.example.in' });
  for (const origin of ['https://ginti.example.in.elsewhere.example', 'http://ginti.example.in', pageOf(url)]) {
    assert.ok(await refused(new Client(url, { origin })), origin);
  }
  for (const origin of ['https://ginti.example.in', 'https://demo.example.in']) {
    const socket = new Client(url, { origin });
    assert.deepEqual(JSON.parse((await once(socket, 'message'))[0]), { event: 'ready' });
    socket.close();
  }
});

test('A malformed address on a WebSocket request is turned away, and the server keeps running.', async (t) => {
  const url = await startServer(t, await startSarvam(t));
  const { port } = new URL(url);
  for (const target of ['//[', 'http://[::1', '//:99999/api/live']) {
    const socket = createConnection(Number(port), '127.0.0.1');
    socket.end(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${pageOf(url)}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: bWFkZS11cCBrZXkgMTIzNA==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    await once(socket, 'close');
  }
  assert.equal((await fetch(`${pageOf(url)}/api/config`)).status, 200);
  const phone = await readyPhone(url);
  assert.deepEqual(phone.messages, [{ event: 'ready' }]);
  phone.close();
});

test('Anything from Sarvam that is not a partial or final as Sarvam describes them is dropped, a final keeps only times within the audio sent, and the server keeps running.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event !== 'audio_input') return;
    for (const raw of ['null', '[]', '"words"', '42', '{}', 'not JSON']) connection.socket.send(raw);
    connection.socket.send(Buffer.from([1, 2, 3]));
    for (const event of [
      { event: 'transcript.partial' },
      { event: 'transcript.partial', utterance_idx: -1, text: 'x' },
      { event: 'transcript.partial', utterance_idx: '0', text: 'x' },
      { event: 'transcript.partial', utterance_idx: 0, text: null },
      { event: 'transcript.final', utterance_idx: 0, text: 5 },
      { event: 'transcript.final', utterance_idx: 0, text: 'ठीक है।', language: '<b>', start_s: 'abc', end_s: '1e9' },
      { event: 'transcript.final', utterance_idx: 1, text: 'हाँ।', language: 'hi-IN', start_s: '0.05', end_s: '0.1' },
      { event: 'transcript.final', utterance_idx: 2, text: 'जी।', start_s: '0.09', end_s: '0.02' },
      { event: 'error', is_fatal: 'yes', code: 7 },
      { event: 'transcript.partial', utterance_idx: 3, text: 'अंत' },
    ]) connection.say(event);
  });
  const url = await startServer(t, sarvam);
  const phone = await readyPhone(url);
  phone.send(asPcm(pieces(1)[0]));
  await until(() => phone.messages.length === 5);
  await delay(100);
  assert.deepEqual(phone.messages, [
    { event: 'ready' },
    { event: 'final', utterance: 0, text: 'ठीक है।', language: null, start: null, end: null },
    { event: 'final', utterance: 1, text: 'हाँ।', language: 'hi-IN', start: 0.05, end: 0.1 },
    { event: 'final', utterance: 2, text: 'जी।', language: null, start: null, end: 0.02 },
    { event: 'partial', utterance: 3, text: 'अंत' },
  ]);
  assert.equal((await fetch(`${pageOf(url)}/api/config`)).status, 200);
  phone.close();
});

test('A live session counts against the same visitor as the other requests, found the same way behind a proxy.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { VISITOR_SPEECH_MINUTES: '0.01' }); // 0.6 seconds
  const behind = (address) => ({ headers: { 'x-forwarded-for': address } });
  const phone = await readyPhone(url, behind('203.0.113.7'));
  for (const piece of pieces(8)) phone.send(asPcm(piece));
  await once(phone, 'close');
  assert.equal(phone.messages.at(-1).error, 'limit_reached');
  assert.equal(sarvam.connections[0].audio.length, 6);
  const limited = async (address) => (await (await fetch(`${pageOf(url)}/api/config`, behind(address))).json()).limited;
  assert.deepEqual(await limited('203.0.113.7'), ['speech']);
  assert.deepEqual(await limited('203.0.113.8'), []);
});

test('With no speech caps set, a visitor\'s live audio still stops at LIVE_VISITOR_MINUTES, and so does their next session.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { LIVE_VISITOR_MINUTES: '0.01' }); // 0.6 seconds
  const phone = await readyPhone(url);
  for (const piece of pieces(8)) phone.send(asPcm(piece));
  await once(phone, 'close');
  assert.equal(phone.messages.at(-1).error, 'limit_reached');
  assert.equal(sarvam.connections[0].audio.length, 6);
  assert.equal((await rawMessages(url)).messages[0].error, 'limit_reached');
});

test('A session ends at its longest length, in time or in audio sent, and says the phone may open a new one.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { LIVE_SESSION_MINUTES: '0.01' }); // 0.6 seconds
  const quiet = await readyPhone(url);
  const startedAt = Date.now();
  await once(quiet, 'close');
  assert.ok(Date.now() - startedAt < 2000);
  assert.deepEqual(quiet.messages.at(-1), { event: 'error', error: 'session_over', message: 'The live session reached its longest length.', retry: true });

  const talking = await readyPhone(url);
  for (const piece of pieces(8)) talking.send(asPcm(piece));
  await once(talking, 'close');
  assert.equal(talking.messages.at(-1).error, 'session_over');
  assert.equal(sarvam.connections[1].audio.length, 6);
});

test('Live sockets are capped for each visitor and for everyone, and one that closes frees its place.', async (t) => {
  const sarvam = await startSarvam(t);
  const url = await startServer(t, sarvam, { LIVE_SOCKETS_PER_VISITOR: '1', LIVE_SOCKETS: '2' });
  const behind = (address) => ({ headers: { 'x-forwarded-for': address } });
  const first = await readyPhone(url, behind('203.0.113.7'));
  assert.deepEqual((await rawMessages(url, behind('203.0.113.7'))).messages[0], { event: 'error', error: 'too_many', message: 'This phone already has live words open.', retry: false });
  const other = await readyPhone(url, behind('203.0.113.8'));
  assert.equal((await rawMessages(url, behind('203.0.113.9'))).messages[0].error, 'busy');
  first.close();
  await once(first, 'close');
  await delay(100);
  const again = await readyPhone(url, behind('203.0.113.7'));
  assert.deepEqual(again.messages, [{ event: 'ready' }]);
  other.close();
  again.close();
});

test('When Sarvam stops taking audio, the server stops reading the phone instead of piling audio up, and ends the session 3 seconds after nothing moves, though no more audio comes.', async (t) => {
  const url = await startServer(t, await startSarvam(t), { SARVAM_STUCK: '1' });
  const phone = await readyPhone(url);
  const sentAt = Date.now();
  const piece = asPcm(pieces(1)[0]);
  for (let i = 0; i < 3000; i += 1) phone.send(piece); // 5 minutes of audio at once, then nothing
  await delay(1000);
  // The server stopped reading after a second of audio was waiting for Sarvam, so most of it is
  // still waiting on the phone's side, not in the server's memory.
  assert.ok(phone.bufferedAmount > 0, 'the phone could send everything');
  await until(() => phone.messages.at(-1).event === 'error');
  const took = Date.now() - sentAt;
  assert.equal(phone.messages.at(-1).error, 'stt_unreachable');
  assert.ok(took > 2500 && took < 5000, `told after ${took} ms`); // not the 20 seconds a phone gets before it counts as idle
  await once(phone, 'close'); // the server reads the phone again, so the close completes
  assert.ok(Date.now() - sentAt < 10000, `closed after ${Date.now() - sentAt} ms`);
});

test('A phone that stops reading its words is let go once 256 KB of them are waiting.', async (t) => {
  const line = 'शब्द '.repeat(200);
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event !== 'audio_input' || connection.audio.length > 1) return;
    for (let i = 0; i < 4000; i += 1) connection.say({ event: 'transcript.partial', utterance_idx: 0, text: line });
  });
  const url = await startServer(t, sarvam);
  const phone = await readyPhone(url);
  phone.pause(); // the phone reads nothing more
  phone.send(asPcm(pieces(1)[0]));
  await until(() => sarvam.connections[0]?.closed);
  assert.equal((await fetch(`${pageOf(url)}/api/config`)).status, 200);
  phone.terminate();
});

test('Audio no final has covered is never let go: after 5 minutes of it the session ends and hands every sample back.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const piece = new Float32Array(RATE / 10).fill(0.1);
  for (let i = 0; i < 3001; i += 1) seen.live.push(piece); // 300.1 seconds, and no final
  assert.ok(made[0].closed);
  assert.equal(seen.errors.length, 1);
  const [problem] = seen.errors;
  assert.equal(problem.error, 'no_words');
  assert.equal(problem.clips.length, 13); // 25 seconds each
  let samples = 0;
  for (const clip of problem.clips) samples += (clip.size - 44) / 2;
  assert.equal(samples, 3001 * RATE / 10);
});

test('A Hindi, Kannada or Punjabi screen names its language for Sarvam, and any other screen leaves it to Sarvam.', () => {
  assert.deepEqual(['hi', 'kn', 'pa'].map(liveLanguage), ['hi-IN', 'kn-IN', 'pa-IN']);
  for (const screen of ['en', 'bn', 'ta', 'ur', undefined]) assert.equal(liveLanguage(screen), undefined, String(screen));
});

test('A final takes the voice it overlaps longest, with how long, and a voice too short to tell counts for nothing.', () => {
  // On the session's clock: the enumerator (voice 0) asks, a family voice (1) answers, a cough nobody could tell (-1).
  const turns = [{ start: 0.4, end: 3.1, voice: 0 }, { start: 3.6, end: 7.9, voice: 1 }, { start: 8.0, end: 8.3, voice: -1 }];
  const rounded = ({ voice, seconds }) => ({ voice, seconds: Math.round(seconds * 100) / 100 });
  assert.deepEqual(rounded(voiceAt(turns, 3.3, 8.4)), { voice: 1, seconds: 4.3 });
  assert.deepEqual(rounded(voiceAt(turns, 0.1, 3.9)), { voice: 0, seconds: 2.7 }); // 2.7 seconds of the one, 0.3 of the other
  const two = [...turns, { start: 9, end: 10, voice: 1 }];
  assert.equal(voiceAt(two, 2.5, 10).voice, 1); // the same voice's turns add up
});

test('A final with no times, or that no voice overlaps, takes none.', () => {
  const turns = [{ start: 0.4, end: 3.1, voice: 0 }, { start: 8.0, end: 8.3, voice: -1 }];
  assert.deepEqual(voiceAt(turns, null, null), { voice: -1, seconds: 0 });
  assert.deepEqual(voiceAt(turns, 4, 7.5), { voice: -1, seconds: 0 });
  assert.deepEqual(voiceAt(turns, 7.9, 8.5), { voice: -1, seconds: 0 });
  assert.deepEqual(voiceAt([], 0, 5), { voice: -1, seconds: 0 });
});

test('A partial in a turn with no speech sent since the last flush is not passed on, and one after speech is.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  seen.live.push(new Float32Array(RATE / 10)); // quiet
  made[0].say({ event: 'partial', utterance: 0, text: 'हाँ' }); // words found in the quiet
  for (const piece of pieces(1)) seen.live.push(piece);
  made[0].say({ event: 'partial', utterance: 0, text: 'मेरा नाम' });
  seen.live.flush();
  made[0].say({ event: 'partial', utterance: 1, text: 'हाँ' }); // a new turn, nothing loud in it yet
  assert.deepEqual(seen.partials, [{ utterance: 0, text: 'मेरा नाम' }]);
});

test('When Sarvam drops the connection, the phone opens it once more, sends again the audio no final with words covered, and the words still come.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (sarvam.connections.length > 1) return;
    if (message.event === 'flush') connection.say({ event: 'transcript.final', utterance_idx: 0, text: 'नमस्ते जी।', start_s: '0', end_s: '0.3' });
    if (message.event === 'audio_input' && connection.audio.length === 5) connection.socket.terminate();
  });
  const seen = session(await startServer(t, sarvam));
  const sent = pieces(5);
  for (const piece of sent.slice(0, 3)) seen.live.push(piece);
  await until(() => sarvam.connections[0]?.audio.length === 3);
  seen.live.flush();
  await until(() => seen.finals.length === 1);
  for (const piece of sent.slice(3)) seen.live.push(piece);
  await until(() => sarvam.connections[1]?.audio.length === 2);
  assert.deepEqual(await seen.live.stop(), []);

  // The first sentence, three pieces, came back with words; the two after it went again.
  assert.deepEqual(sarvam.connections[1].audio, sent.slice(3).map(asPcm));
  assert.deepEqual(seen.finals.map(({ utterance, text, start, end }) => [utterance, text, start, end]), [[0, 'नमस्ते जी।', 0, 0.3], [1, 'मेरा नाम रवि वर्मा है।', 0.3, 0.5]]);
  assert.deepEqual(seen.errors, []);
});

test('A final with words lets go of exactly its sentence, and what is handed back after a failure is the rest, with the last few samples.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(5);
  for (const piece of sent.slice(0, 2)) seen.live.push(piece);
  seen.live.flush();
  for (const piece of sent.slice(2)) seen.live.push(piece);
  seen.live.push(new Float32Array(RATE / 40).fill(0.5)); // 25 ms more, under a piece
  made[0].say({ event: 'final', utterance: 0, text: 'नमस्ते जी।', end: 0.2 });
  made[0].drop();
  await until(() => made[1]?.sent.length === 3);
  made[1].drop(); // a second drop with no final between: the session ends
  await until(() => seen.errors.length);
  const data = Buffer.from(await seen.errors[0].clips[0].arrayBuffer()).subarray(44);
  assert.deepEqual(data, Buffer.concat([...sent.slice(2).map(asPcm), asPcm(new Float32Array(RATE / 40).fill(0.5))]));
});

test('A final that fits no sentence brings no words and lets go of nothing.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(3);
  for (const piece of sent) seen.live.push(piece);
  made[0].say({ event: 'final', utterance: 0, text: 'नमस्ते जी।', start: 0, end: 5 }); // no sentence ends at 5 seconds
  made[0].drop();
  await until(() => made[1]?.sent.length === 3);
  assert.deepEqual(made[1].sent, sent.map(asPcm));
  assert.deepEqual(seen.finals.map(({ text, start, end }) => [text, start, end]), [['', null, null]]);
  assert.equal((await seen.live.stop()).length, 1);
});

test('A final with no times is for the sentence Sarvam numbers it as, and its audio is not sent again.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(3);
  for (const piece of sent) seen.live.push(piece);
  seen.live.flush();
  made[0].say({ event: 'final', utterance: 0, text: 'नमस्ते जी।' });
  made[0].drop();
  await until(() => made.length === 2);
  await delay(20);
  assert.deepEqual(made[1].sent, []);
  assert.deepEqual(seen.finals.map(({ text, start, end }) => [text, start, end]), [['नमस्ते जी।', 0, 0.3]]);
});

test('On a new socket the sentences are marked again where they were, so each final is for the same audio.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  const sent = pieces(4);
  // While the socket opens, two sentences are said and marked.
  for (const piece of sent.slice(0, 2)) seen.live.push(piece);
  seen.live.flush();
  for (const piece of sent.slice(2)) seen.live.push(piece);
  await delay(10);
  assert.deepEqual(made[0].log, [1600, 1600, 'flush', 1600, 1600]);
  // That socket drops with no final, and the next one hears the same two sentences, marked the same.
  made[0].drop();
  await until(() => made[1]?.sent.length === 4);
  assert.deepEqual(made[1].log, [1600, 1600, 'flush', 1600, 1600]);
  made[1].say({ event: 'final', utterance: 0, text: 'नमस्ते जी।', end: 0.2 });
  made[1].say({ event: 'final', utterance: 1, text: 'मेरा नाम रवि वर्मा है।', end: 0.4 });
  assert.deepEqual(seen.finals.map(({ text, start, end }) => [text, start, end]), [['नमस्ते जी।', 0, 0.2], ['मेरा नाम रवि वर्मा है।', 0.2, 0.4]]);
  assert.deepEqual(await seen.live.stop(), []);
});

test('In Try it, a final over audio from while the phone spoke brings no words, while one for what the family said does, whenever each comes.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  for (const piece of pieces(3)) seen.live.push(piece);      // the family answers
  for (const piece of pieces(3)) seen.live.push(piece, true); // the phone speaks: a new sentence, and Sarvam is sent silence
  assert.deepEqual(made[0].log, [1600, 1600, 1600, 'flush', 1600, 1600, 1600]);
  assert.ok(made[0].sent.slice(3).every((pcm) => pcm.every((byte) => byte === 0)));
  await delay(310);
  for (const piece of pieces(2)) seen.live.push(piece);      // the family again: a new sentence
  // The family's first answer is finalised while the phone is speaking its next line: it stands.
  made[0].say({ event: 'final', utterance: 0, text: 'मेरा नाम रवि वर्मा है।', end: 0.3 });
  made[0].say({ event: 'final', utterance: 1, text: 'आपके घर में कितने लोग हैं?', end: 0.6 });
  assert.deepEqual(seen.finals.map(({ text }) => text), ['मेरा नाम रवि वर्मा है।', '']);
});

test('A final takes no voice when the one that covers most of it covers less than 60% of it.', () => {
  const turns = [{ start: 0, end: 2, voice: 0 }, { start: 2, end: 4, voice: 1 }];
  assert.equal(voiceAt(turns, 0, 4).voice, -1); // half each
  assert.equal(voiceAt(turns, 0, 3).voice, 0);  // two thirds the enumerator's
  assert.equal(voiceAt([{ start: 1, end: 2, voice: 1 }], 0, 4).voice, -1); // a quarter heard at all
});

test('What a later listening run brings waits until a run still stopping has handed over all of its own, in order.', () => {
  const given = [];
  const order = handoff((item) => given.push(item));
  const first = order.open();
  first.give('first: its words so far');
  const second = order.open(); // the microphone opened again while the first run's last words are on their way
  second.give('second: new words');
  const third = order.open();
  third.give('third: newer still');
  first.give('first: its last final');
  first.give('first: a clip it handed back');
  assert.deepEqual(given, ['first: its words so far', 'first: its last final', 'first: a clip it handed back']);
  third.done(); // done early: still waits its turn
  first.done();
  assert.deepEqual(given.slice(3), ['second: new words']);
  second.give('second: more');
  second.done();
  assert.deepEqual(given.slice(4), ['second: more', 'third: newer still']);
});

test('Tasks in a line run one at a time in order, and none starts once its visit has gone, the one running told to stop.', async () => {
  let current = true;
  const stop = new AbortController();
  const line = taskLine(() => current, stop.signal);
  const ran = [];
  let told = null;
  line.add(async () => { ran.push(1); await delay(20); });
  line.add(async (signal) => {
    ran.push(2);
    current = false; // the visit changes while this one runs
    stop.abort();
    told = signal.aborted;
  });
  const last = line.add(async () => ran.push(3));
  await last;
  assert.deepEqual(ran, [1, 2]);
  assert.equal(told, true);
});

test('A live final that comes while clips of the visit wait on the phone is kept on the phone with its audio, behind them.', async () => {
  const held = [];
  const applied = [];
  let holding = true;
  const queue = clipQueue({
    budget: 1000,
    holding: () => holding,
    apply: (item, said) => applied.push(item.take ? 'final taken' : said),
    hold: async (item) => held.push(item.clip),
    drop: () => {},
  });
  queue.add({ clip: 'clip 1' }, null); // kept on the phone: no connection
  const final = { text: 'मेरा नाम रवि वर्मा है।', audio: 'the final as a clip' };
  queue.add({ clip: final.audio, take: () => {} }, holding ? null : () => Promise.resolve(final));
  await delay(20);
  assert.deepEqual(held, ['clip 1', 'the final as a clip']);
  assert.deepEqual(applied, []);
  holding = false;
  queue.add({ clip: 'the next final', take: () => {} }, () => Promise.resolve(final));
  await delay(20);
  assert.deepEqual(applied, ['final taken']);
});

test('The microphone reader, asked to drain, sends what it holds at once and then says so.', () => {
  const posted = [];
  let Reader;
  vm.runInNewContext(READER, {
    sampleRate: 48000,
    registerProcessor: (name, made) => { Reader = made; },
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (message) => posted.push(message) }; } },
  });
  const reader = new Reader();
  for (let i = 0; i < 8; i += 1) reader.process([[new Float32Array(128).fill(0.25)]]); // 1,024 samples: one block of 960 goes, 64 wait
  assert.equal(posted.length, 1);
  assert.equal(posted[0].length, 960);
  reader.port.onmessage({ data: 'drain' });
  assert.equal(posted[1].length, 64);
  assert.equal(posted[2], 'drained');
});

test('The audio of the page is started again when Safari suspends it or a call interrupts it, and not otherwise.', () => {
  assert.deepEqual(['suspended', 'interrupted', 'running', 'closed'].map(asleep), [true, true, false, false]);
});


test('A flush from the phone ends the turn at Sarvam and opens the next whenever audio came since the last, however soon, and one with none is let pass.', async (t) => {
  const sarvam = await startSarvam(t, (connection, message) => {
    if (message.event === 'flush') connection.say({ event: 'transcript.final', utterance_idx: connection.events.filter((e) => e === 'flush').length - 1, text: 'मेरा नाम रवि वर्मा है।', start_s: '0', end_s: '0.2' });
  });
  const url = await startServer(t, sarvam);
  const phone = await readyPhone(url);
  // As a phone sends its kept audio again on a new socket: sentences marked one straight after another.
  const [a, b, c] = pieces(3).map(asPcm);
  phone.send(a);
  phone.send(JSON.stringify({ event: 'flush' }));
  phone.send(b);
  phone.send(JSON.stringify({ event: 'flush' }));
  phone.send(JSON.stringify({ event: 'flush' })); // nothing since: let pass
  phone.send(c);
  phone.send(JSON.stringify({ event: 'end' }));
  await once(phone, 'close');
  assert.deepEqual(sarvam.connections[0].events, ['speech_start', 'flush', 'speech_start', 'flush', 'speech_start', 'speech_end', 'end']);
  assert.equal(phone.messages.filter((message) => message.event === 'final').length, 3);
});

test('A sentence of quiet settles as nothing, its audio let go, and a sentence of speech brings its words.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  for (const piece of Array.from({ length: 3 }, () => new Float32Array(RATE / 10))) seen.live.push(piece);
  seen.live.flush();
  seen.live.flush(); // nothing new since: no second sentence
  assert.deepEqual(made[0].said, ['flush']);
  made[0].say({ event: 'final', utterance: 0, text: 'हाँ।', end: 0.3 }); // words found in silence, with times
  for (const piece of pieces(2)) seen.live.push(piece);
  made[0].say({ event: 'final', utterance: 1, text: 'मेरा नाम रवि वर्मा है।', end: 0.5 });
  assert.deepEqual(seen.finals.map(({ utterance, text, clip }) => [utterance, text, clip]), [[0, '', null], [1, 'मेरा नाम रवि वर्मा है।', null]]);
  made[0].drop();
  await until(() => made.length === 2);
  await delay(20);
  assert.deepEqual(made[1].sent, []); // all of it settled
});

test('Words found in silence with no times bring nothing, and a blank final over speech brings its speech back as a clip in its place.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  seen.live.push(new Float32Array(RATE / 10)); // quiet
  seen.live.flush();
  made[0].say({ event: 'final', utterance: 0, text: 'हाँ।' }); // no times: the sentence is the first, by Sarvam's number
  const loud = pieces(2);
  for (const piece of loud) seen.live.push(piece);
  seen.live.flush();
  made[0].say({ event: 'final', utterance: 1, text: '  ' }); // nothing heard in real speech
  assert.deepEqual(seen.finals.map(({ text, clip }) => [text, Boolean(clip)]), [['', false], ['', true]]);
  const { clip } = seen.finals[1];
  assert.deepEqual(Buffer.from(await clip.arrayBuffer()).subarray(44), Buffer.concat(loud.map(asPcm)));
  assert.deepEqual(await seen.live.stop(), []);
});

test('A sentence whose final never comes, or comes blank, settles in its place, its speech a clip, before the words of the sentence after it, and a late final for it brings nothing.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(4);
  for (const piece of sent.slice(0, 2)) seen.live.push(piece);
  seen.live.flush();
  for (const piece of sent.slice(2)) seen.live.push(piece);
  seen.live.flush();
  made[0].say({ event: 'final', utterance: 1, text: 'मेरा नाम रवि वर्मा है।', end: 0.4 }); // the second sentence's final comes first
  made[0].say({ event: 'final', utterance: 0, text: 'नमस्ते जी।', end: 0.2 }); // the first one's, too late
  assert.deepEqual(seen.finals.map(({ utterance, text, clip }) => [utterance, text, Boolean(clip)]), [[0, '', true], [1, 'मेरा नाम रवि वर्मा है।', false], [0, '', false]]);
  const { clip } = seen.finals[0];
  assert.deepEqual(Buffer.from(await clip.arrayBuffer()).subarray(44), Buffer.concat(sent.slice(0, 2).map(asPcm)));
  assert.deepEqual(await seen.live.stop(), []);
});

test('In Try it, the phone starting to speak ends the sentence at once, however soon after the last, so what the family said keeps its words.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  for (const piece of pieces(2)) seen.live.push(piece);
  seen.live.flush();
  seen.live.push(pieces(1)[0]); // the family, one more tenth of a second
  seen.live.push(new Float32Array(RATE / 10).fill(0.3), true); // the phone speaks at once
  assert.deepEqual(made[0].log, [1600, 1600, 'flush', 1600, 'flush', 1600]);
  made[0].say({ event: 'final', utterance: 0, text: 'मेरा नाम', end: 0.2 });
  made[0].say({ event: 'final', utterance: 1, text: 'रवि वर्मा', end: 0.3 });
  made[0].say({ event: 'final', utterance: 2, text: 'आपके घर में', end: 0.4 });
  assert.deepEqual(seen.finals.map(({ text, clip }) => [text, clip]), [['मेरा नाम', null], ['रवि वर्मा', null], ['', null]]);
});

test('A socket that fails for good while the microphone gives its last samples ends the stop with all the speech, those samples too, and is no failure.', async (t) => {
  const made = standIns(t);
  const seen = session('ws://localhost/api/live');
  await delay(10);
  const sent = pieces(3);
  for (const piece of sent.slice(0, 2)) seen.live.push(piece);
  const clips = await seen.live.stop(async () => {
    // The connection dies for good while the microphone is drained.
    made[0].say({ event: 'error', error: 'stt_failed', message: 'Speech recognition failed.', retry: false });
    made[0].drop();
    await delay(10);
    seen.live.push(sent[2]); // and its last samples still come
  });
  assert.deepEqual(seen.errors, []);
  assert.equal(clips.length, 1);
  assert.deepEqual(Buffer.from(await clips[0].arrayBuffer()).subarray(44), Buffer.concat(sent.map(asPcm)));
});

test('A listening run whose recorder will not start lets go of what it opened and gives up its place, so the clips of the next run go on.', () => {
  const given = [];
  const order = handoff((item) => given.push(item));
  let let_go = false;
  assert.throws(() => startRun(order.open(), () => { throw new Error('The recorder would not start.'); }, () => { let_go = true; }), /would not start/);
  assert.ok(let_go);
  const next = order.open();
  next.give('the next run: its first clip');
  assert.deepEqual(given, ['the next run: its first clip']);
});
