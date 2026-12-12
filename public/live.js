// Live words while people talk, for the app opened with ?stt=live (see docs/live.md). The
// microphone goes to the server 100 ms at a time as it records, and on to Sarvam's real-time
// speech to text through /api/live. Words come back while someone is still talking (partial),
// and once more, settled, when they stop (final).
//
// No speech is lost to a broken connection. Audio stays on the phone until a final has covered
// it, and is never let go before. When the socket drops it is opened once more and that audio
// sent again; if that fails too, the audio no final covered is handed back as WAV clips, for the
// app to send the way it does without live words.
//
// Everything but startLive() runs in Node too, which is how it is tested.

export const RATE = 16000;   // samples a second, as Sarvam is sent them
const PIECE = RATE / 10;     // 100 ms, the piece size Sarvam asks for
const LOUD = 0.02;           // a level that counts as speech, as in app.js
const KEEP_SECONDS = 300;    // the most audio that may wait for a final: past it, live words are not working
const CLIP_SECONDS = 25;     // audio handed back comes in clips no longer than app.js records
const RETRY_MS = 500;        // the wait before a dropped socket is opened again
const END_MS = 5000;         // after stop(), the longest wait for the last words
const STALL_BYTES = 3 * RATE * 2; // 3 seconds of audio not yet gone out: the connection has stalled

// Microphone samples at the phone's own rate in, 16 kHz out, a block at a time. Each sample
// out is the mean of the samples it covers, which keeps out most of the sound too high for
// 16 kHz (it would come back as noise). What is left over waits for the next block.
export function makeResampler(fromRate, toRate = RATE) {
  const step = fromRate / toRate;
  let held = new Float32Array(0);
  let at = 0; // where the next sample out starts, counted in samples of `held`
  return (block) => {
    const input = new Float32Array(held.length + block.length);
    input.set(held);
    input.set(block, held.length);
    const out = new Float32Array(Math.max(0, Math.floor((input.length - at) / step)));
    for (let i = 0; i < out.length; i += 1) {
      const from = Math.floor(at);
      const to = Math.max(from + 1, Math.floor(at + step));
      let sum = 0;
      for (let j = from; j < to; j += 1) sum += input[j];
      out[i] = sum / (to - from);
      at += step;
    }
    const used = Math.floor(at);
    held = input.slice(used);
    at -= used;
    return out;
  };
}

// 16-bit samples, as Sarvam's linear16 takes them (phones keep numbers little-end first, as it wants).
export function toPcm(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
  return pcm;
}

// 16-bit samples as a WAV clip, the kind app.js sends to /api/transcribe.
export function wavOf(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const view = new DataView(new ArrayBuffer(44));
  const write = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);        // plain samples
  view.setUint16(22, 1, true);        // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);       // 16 bits per sample
  write(36, 'data');
  view.setUint32(40, length * 2, true);
  return new Blob([view, ...parts], { type: 'audio/wav' });
}

// Sarvam reads an utterance again from its start every half second or so, so its partial words
// can fall back to a shorter piece ("Namaste ji. Yeh phone" after "Namaste ji. Yeh phone hamari
// baat") before growing again. A partial that is only the start of what is on screen would make
// the line flicker, so the longer words stay.
export const steadyPartial = (shown, text) => (shown.startsWith(text) ? shown : text);

// The language Sarvam is told to listen for, from the screen's language: Hindi, Kannada and
// Punjabi screens name theirs. Any other screen leaves it to Sarvam (undefined), as an
// enumerator reading English, say, may well be talking with a family in another language.
export const liveLanguage = (screen) => ({ hi: 'hi-IN', kn: 'kn-IN', pa: 'pa-IN' })[screen];

// Whose voice a final is in: of the voices heard in the clips cut as always (`turns`, each
// { start, end, voice } on the session's clock, `voice` being its place among the visit's voices
// or -1 when there was too little of it to tell), the one that overlaps the final's `start` to
// `end` the longest, with how many seconds it overlaps. -1 when none does, or the final has no times.
export function voiceAt(turns, start, end) {
  const heard = new Map();
  if (Number.isFinite(start) && Number.isFinite(end)) {
    for (const turn of turns) {
      const overlap = Math.min(end, turn.end) - Math.max(start, turn.start);
      if (turn.voice >= 0 && overlap > 0) heard.set(turn.voice, (heard.get(turn.voice) || 0) + overlap);
    }
  }
  let voice = -1;
  for (const [who, seconds] of heard) if (voice === -1 || seconds > heard.get(voice)) voice = who;
  return { voice, seconds: voice === -1 ? 0 : heard.get(voice) };
}

const level = (samples) => Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);

// One live session over a WebSocket to `url` (/api/live). push() takes 16 kHz samples as they
// are recorded, and flush() asks for a final at a pause the app has heard. stop() ends the session
// and resolves to the WAV clips of any speech no final covered (most often none).
// onPartial({ utterance, text }) and onFinal({ utterance, text, language, start, end }) bring the
// words; utterances are numbered from 0 for the whole session, and a final's `start` and `end` are
// where it lies in seconds from the first audio pushed (null when Sarvam did not say), so it can
// be matched with the voices of the same stretch. A final over silence comes with no words.
// onError({ error, message, clips }) means the session is over, with `clips` the speech it did
// not turn into words.
export function liveSession({ url, onPartial = () => {}, onFinal = () => {}, onError = () => {} }) {
  let socket = null;
  let ready = false;    // the server has said Sarvam is listening
  let kept = [];        // pieces { pcm, loud } no final has covered yet, in order, with no gaps
  let keptFrom = 0;     // the sample number kept[0] starts at, counted from the first push
  let keptTo = 0;       // the sample number the last of kept ends at
  let covered = 0;      // the sample number the finals so far reach: the audio before it is let go
  let sentFrom = 0;     // the sample number this socket's audio starts at: Sarvam's times count from it
  let sentTo = 0;       // the sample number this socket has sent audio up to
  let burst = 0;        // bytes of kept audio sent at once when this socket opened
  let spokeSince = false; // something loud enough to be speech was sent since the last flush
  let tail = new Float32Array(0); // under 100 ms, waiting for the rest
  let retried = false;  // the socket was opened again, and no final has come since
  let problem = null;   // what the server said went wrong, just before it closed the socket
  let first = 0;        // the session's number for utterance 0 of this socket
  let next = 0;         // the next utterance number not yet used
  let shown = new Map(); // utterance number -> partial words on screen
  let ending = null;    // resolves stop()
  let stopped = null;   // what stop() returns
  let retry;
  let waited;
  let over = false;

  // The audio no final covered, with the last few samples not yet a whole piece, as WAV clips
  // for the clip path. None when none of it is loud enough to be speech: the clip path drops such
  // a clip too.
  const clips = () => {
    const left = kept;
    if (tail.length) left.push({ pcm: toPcm(tail), loud: level(tail) > LOUD });
    kept = [];
    tail = new Float32Array(0);
    if (!left.some((piece) => piece.loud)) return [];
    const out = [];
    for (let at = 0; at < left.length; at += CLIP_SECONDS * 10) out.push(wavOf(left.slice(at, at + CLIP_SECONDS * 10).map((piece) => piece.pcm)));
    return out;
  };
  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(retry);
    clearTimeout(waited);
    ending(clips());
  };
  const fail = () => {
    over = true;
    onError({ error: problem?.error || 'stt_unreachable', message: problem?.message || 'Could not reach speech recognition.', clips: clips() });
  };
  // The socket closed, or was given up: it is opened once more, unless that cannot help.
  const dropped = () => {
    ready = false;
    if (ending) return finish();
    if (over) return;
    if (problem?.retry === false || retried) return fail();
    retried = true;
    retry = setTimeout(open, RETRY_MS);
  };
  // The socket is ended from this side, as if it had dropped: its close may never come.
  const giveUp = () => {
    socket.onclose = socket.onmessage = null;
    socket.close();
    dropped();
  };
  // Lets go of the audio up to sample `upto`, which a final has covered: whole pieces, and the
  // start of the piece it falls in.
  const cover = (upto) => {
    if (upto <= covered) return;
    covered = upto;
    while (kept.length && keptFrom < covered) {
      const piece = kept[0];
      const cut = covered - keptFrom;
      if (cut >= piece.pcm.length) {
        kept.shift();
        keptFrom += piece.pcm.length;
      } else {
        piece.pcm = piece.pcm.subarray(cut);
        keptFrom = covered;
      }
    }
  };
  const add = (samples) => {
    const piece = { pcm: toPcm(samples), loud: level(samples) > LOUD };
    kept.push(piece);
    keptTo += piece.pcm.length;
    // No audio is let go before a final covers it. When none has for this long, live words are
    // not working, and the session ends and hands it all back.
    if (keptTo - keptFrom > KEEP_SECONDS * RATE) {
      problem = { error: 'no_words', message: 'No words came back for 5 minutes.', retry: false };
      return giveUp();
    }
    if (!ready) return;
    socket.send(piece.pcm);
    sentTo += piece.pcm.length;
    if (piece.loud) spokeSince = true;
    // A connection can die without closing, as a phone's does when it changes network. The audio
    // then piles up unsent, so the socket is given up as if it had dropped. The audio sent again
    // all at once on opening is allowed for until it has gone.
    if (socket.bufferedAmount <= STALL_BYTES) burst = 0;
    else if (socket.bufferedAmount > STALL_BYTES + burst) giveUp();
  };

  const open = () => {
    ready = false;
    problem = null;
    first = next;
    shown = new Map();
    socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    socket.onmessage = ({ data }) => {
      let said;
      try {
        said = JSON.parse(data);
      } catch {
        return;
      }
      const utterance = first + (Number.isInteger(said.utterance) && said.utterance >= 0 ? said.utterance : 0);
      if (said.event === 'ready') {
        // Sarvam's times count from the first audio this socket sends: all that is kept.
        ready = true;
        sentFrom = sentTo = keptFrom;
        burst = 0;
        spokeSince = false;
        for (const piece of kept) {
          socket.send(piece.pcm);
          sentTo += piece.pcm.length;
          burst += piece.pcm.byteLength;
          if (piece.loud) spokeSince = true;
        }
      } else if (said.event === 'partial') {
        // Words found in a turn of quiet are not words: a partial comes on only once something loud
        // enough to be speech has been sent since the last flush.
        if (!spokeSince) return;
        next = Math.max(next, utterance + 1);
        const text = steadyPartial(shown.get(utterance) || '', said.text || '');
        if (text === shown.get(utterance)) return;
        shown.set(utterance, text);
        onPartial({ utterance, text });
      } else if (said.event === 'final') {
        next = Math.max(next, utterance + 1);
        retried = false;
        shown.delete(utterance);
        // The audio the final covers is let go, to the sample. Its `end` is trusted only within the
        // audio this socket sent (a twentieth of a second past it is the same audio, rounded):
        // without one, all of it stays, to be sent again or handed back.
        const upto = typeof said.end === 'number' && said.end > 0 ? sentFrom + Math.round(said.end * RATE) : Infinity;
        const end = upto <= sentTo + RATE / 20 ? said.end : null;
        const start = typeof said.start === 'number' && end !== null && said.start >= 0 && said.start <= end ? said.start : null;
        // A final over audio with nothing in it loud enough to be speech, by the level the clip path
        // uses, is Sarvam finding words in silence, as it can when a flush ends a turn of quiet. It
        // comes with no words, as the clip path drops a clip nobody spoke in. Without times it stands.
        const from = start === null ? -Infinity : sentFrom + Math.round(start * RATE);
        let spoke = end === null;
        for (let i = 0, at = keptFrom; !spoke && i < kept.length && at < upto; at += kept[i].pcm.length, i += 1) {
          spoke = kept[i].loud && at + kept[i].pcm.length > from;
        }
        if (end !== null) cover(Math.min(upto, sentTo));
        // Sarvam's times count from this socket's first audio; the app's from the session's.
        const at = (seconds) => (seconds === null ? null : sentFrom / RATE + seconds);
        onFinal({ utterance, text: spoke ? said.text || '' : '', language: said.language || null, start: at(start), end: at(end) });
      } else if (said.event === 'error') {
        problem = said;
      }
    };
    socket.onclose = dropped;
  };
  open();

  return {
    // Asks for a final now, for what was said since the last: the app calls it at the pauses it hears.
    flush() {
      if (!ready || over || ending) return;
      socket.send(JSON.stringify({ event: 'flush' }));
      spokeSince = false;
    },
    push(samples) {
      if (over || ending) return;
      const all = new Float32Array(tail.length + samples.length);
      all.set(tail);
      all.set(samples, tail.length);
      let at = 0;
      for (; at + PIECE <= all.length; at += PIECE) add(all.subarray(at, at + PIECE));
      tail = all.slice(at);
    },
    stop() {
      if (stopped) return stopped;
      if (over) return Promise.resolve([]);
      if (tail.length) add(tail);
      tail = new Float32Array(0);
      stopped = new Promise((resolve) => {
        ending = resolve;
        waited = setTimeout(() => {
          socket.close();
          finish();
        }, END_MS);
        if (ready) socket.send(JSON.stringify({ event: 'end' }));
        else if (socket.readyState === WebSocket.CLOSED) finish(); // waiting to open it again
        else socket.close();
      });
      return stopped;
    },
  };
}

// Live words from a microphone stream the app has opened, in `language` (such as 'hi-IN') or
// any language when not given. Resolves to { stop, flush } once the microphone is being read, and
// throws when this browser cannot read it that way: the app then records clips instead. The
// stream stays the app's: stopping here, or a failure, leaves its tracks running. While
// `muted()` is true, as while the phone itself speaks in Try it, Sarvam is sent silence in place
// of what the microphone hears, so the phone's own voice never becomes words.
export async function startLive({ stream, language, muted = () => false, onPartial, onFinal, onError }) {
  const url = new URL('/api/live', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  if (language) url.searchParams.set('language', language);

  const audio = new AudioContext();
  // Safari can open it suspended, and then it hears only silence.
  const wake = () => audio.state === 'suspended' && audio.resume().catch(() => {});
  wake();
  audio.onstatechange = wake;
  const source = audio.createMediaStreamSource(stream);
  const quiet = audio.createGain(); // the microphone must reach the speaker to be read, but is not heard
  quiet.gain.value = 0;
  quiet.connect(audio.destination);
  const resample = makeResampler(audio.sampleRate);
  let session = null;
  const heard = (samples) => {
    const out = resample(samples);
    session?.push(muted() ? new Float32Array(out.length) : out);
  };

  let reader;
  try {
    // The reader runs beside the page, and sends what it heard every 20 ms or so.
    const code = `registerProcessor('live-reader', class extends AudioWorkletProcessor {
      constructor() { super(); this.block = new Float32Array(Math.round(sampleRate / 50)); this.at = 0; }
      process([input]) {
        const samples = input[0];
        if (samples) for (const sample of samples) {
          this.block[this.at++] = sample;
          if (this.at === this.block.length) { this.port.postMessage(this.block.slice()); this.at = 0; }
        }
        return true;
      }
    });`;
    const module = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    await audio.audioWorklet.addModule(module);
    URL.revokeObjectURL(module);
    reader = new AudioWorkletNode(audio, 'live-reader');
    reader.port.onmessage = ({ data }) => heard(data);
  } catch {
    // An older browser has no AudioWorklet: the older way, read on the page.
    reader = audio.createScriptProcessor(4096, 1, 1);
    reader.onaudioprocess = ({ inputBuffer }) => heard(inputBuffer.getChannelData(0).slice());
  }
  source.connect(reader);
  reader.connect(quiet);

  const close = () => {
    source.disconnect();
    reader.disconnect();
    audio.onstatechange = null;
    audio.close().catch(() => {});
  };
  session = liveSession({
    url: url.href,
    onPartial,
    onFinal,
    onError: (problem) => {
      close();
      onError?.(problem);
    },
  });
  return {
    stop: async () => {
      close();
      return session.stop();
    },
    flush: () => session.flush(),
  };
}
