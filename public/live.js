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
const DRAIN_MS = 300;        // after stop(), the longest wait for the microphone's last samples
const STALL_BYTES = 3 * RATE * 2; // 3 seconds of audio not yet gone out: the connection has stalled
const VOICE_SHARE = 0.6;     // a final takes a voice only when that voice covers this much of it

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
// `end` the longest, with how many seconds it overlaps. -1 unless that voice covers at least
// VOICE_SHARE of the final: a final the voices cover only in part may well be someone else's too.
export function voiceAt(turns, start, end) {
  const heard = new Map();
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    for (const turn of turns) {
      const overlap = Math.min(end, turn.end) - Math.max(start, turn.start);
      if (turn.voice >= 0 && overlap > 0) heard.set(turn.voice, (heard.get(turn.voice) || 0) + overlap);
    }
  }
  let voice = -1;
  for (const [who, seconds] of heard) if (voice === -1 || seconds > heard.get(voice)) voice = who;
  if (voice === -1 || heard.get(voice) < VOICE_SHARE * (end - start)) return { voice: -1, seconds: 0 };
  return { voice, seconds: heard.get(voice) };
}

// What each listening run heard goes on in the order it was said (`give`), though a run that has
// stopped can still bring its last words and clips after the next run has begun. open() starts a
// run, with give(item) for what it brings and done() once it can bring nothing more. A run's
// items go on at once while every run before it is done, and wait in order until then.
export function handoff(give) {
  const runs = [];
  const next = () => {
    while (runs.length && runs[0].done) {
      runs.shift();
      for (const item of runs[0]?.waiting.splice(0) || []) give(item);
    }
  };
  return {
    open() {
      const run = { done: false, waiting: [] };
      runs.push(run);
      return {
        give(item) {
          // A run already done and gone, such as one that failed to start, hands anything late straight on.
          if (runs[0] === run || !runs.includes(run)) give(item);
          else run.waiting.push(item);
        },
        done() {
          run.done = true;
          next();
        },
      };
    },
  };
}

// Gets a listening run going (`start()`) with its place in the order (`place`, from handoff)
// taken. A run that fails to start lets go of what it opened (`cleanUp()`) and gives its place up
// at once, so it holds back nothing after it.
export function startRun(place, start, cleanUp) {
  try {
    return start();
  } catch (error) {
    cleanUp();
    place.done();
    throw error;
  }
}

// Tasks run one at a time, in the order added, each only while `current()` holds (the visit they
// were for is still on screen), with `signal`, which stops the one running when it is aborted.
export function taskLine(current, signal) {
  let line = Promise.resolve();
  return {
    add(task) {
      line = line.then(() => (current() && !signal.aborted ? task(signal) : undefined)).catch(() => {});
      return line;
    },
  };
}

const level = (samples) => Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);

// One live session over a WebSocket to `url` (/api/live). push(samples, muted) takes 16 kHz samples
// as they are recorded (`muted` while the phone itself speaks in Try it: Sarvam is sent silence,
// and nothing said then is used), and flush() ends a sentence at a pause the app has heard.
// stop() ends the session and resolves to the WAV clips of any speech no final turned into words
// (most often none). onPartial({ utterance, text }) and onFinal({ utterance, text, language,
// start, end, audio }) bring the words; utterances are numbered from 0 for the whole session.
// onError({ error, message, clips }) means the session is over, with `clips` the speech it did
// not turn into words.
//
// Every sample has its place, counted from the first pushed, and each flush marks a place too,
// kept until its sentence is settled and marked again on a new socket. A sentence is the audio
// between two marks, so each final is for a known stretch of samples: its `start` and `end`, in
// seconds, and its `audio`, as a WAV clip. That audio is let go only once a final with words
// covers it. A final with no words, a final over audio with nothing in it loud enough to be speech
// (the level the clip path uses: Sarvam can find words in silence), or a final over audio from
// while the phone spoke, comes with no words, and its audio stays, to go back as clips.
export function liveSession({ url, onPartial = () => {}, onFinal = () => {}, onError = () => {} }) {
  let socket = null;
  let ready = false;    // the server has said Sarvam is listening
  let kept = [];        // pieces { at, pcm, loud, muted } no final with words has covered, in order
  let pushed = 0;       // the place the next piece starts at
  let marks = [];       // where flushes ended sentences, in order, kept until their audio is settled
  let turns = [];       // this socket's sentences, in order: { from, to (null while open), spans: [[at, end]] }
  let sent = 0;         // samples this socket has sent: Sarvam's times count in these
  let sentEnd = 0;      // the place just after the last piece this socket sent
  let settled = 0;      // the first of this socket's sentences not settled yet: they settle in order
  let burst = 0;        // bytes of kept audio sent at once when this socket opened
  let spokeSince = false; // something loud enough to be speech was sent since the last flush
  let tail = new Float32Array(0); // under 100 ms, waiting for the rest
  let tailMuted = false;
  let retried = false;  // the socket was opened again, and no final has come since
  let problem = null;   // what the server said went wrong, just before it closed the socket
  let first = 0;        // the session's number for utterance 0 of this socket
  let next = 0;         // the next utterance number not yet used
  let shown = new Map(); // utterance number -> partial words on screen
  let ending = null;    // resolves stop(), once called: from then on a socket that drops ends the stop
  let stopped = null;   // what stop() returns
  let closed = false;   // stop() has had the microphone's last samples: nothing more is pushed
  let lost = false;     // the socket dropped while those last samples were still coming
  let retry;
  let waited;
  let over = false;

  const piecesIn = (spans) => kept.filter((piece) => spans.some(([from, to]) => piece.at >= from && piece.at < to));
  // The audio no final turned into words, with the last few samples not yet a whole piece, as WAV
  // clips for the clip path. None when none of it is loud enough to be speech: the clip path drops
  // such a clip too, and so is the phone's own voice in Try it.
  const clips = () => {
    const left = kept.filter((piece) => !piece.muted);
    if (tail.length && !tailMuted) left.push({ pcm: toPcm(tail), loud: level(tail) > LOUD });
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
  // The socket closed, or was given up: it is opened once more, unless that cannot help. While
  // stopping, it ends the stop instead, with all that is kept, once the last samples are in.
  const dropped = () => {
    ready = false;
    if (ending && !closed) lost = true;
    if (ending) return closed && finish();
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
  // A piece goes to Sarvam in the sentence now open on this socket.
  const send = (piece) => {
    socket.send(piece.pcm);
    const spans = turns.at(-1).spans;
    const end = piece.at + piece.pcm.length;
    if (spans.at(-1)?.[1] === piece.at) spans.at(-1)[1] = end;
    else spans.push([piece.at, end]);
    sent += piece.pcm.length;
    sentEnd = end;
    if (piece.loud && !piece.muted) spokeSince = true;
  };
  // The sentence now open on this socket ends here, if anything was sent in it.
  const endTurn = () => {
    const turn = turns.at(-1);
    if (!turn.spans.length) return;
    socket.send(JSON.stringify({ event: 'flush' }));
    turn.to = sent;
    turns.push({ from: sent, to: null, spans: [] });
    spokeSince = false;
  };
  // A final, for the sentence it belongs to: the one whose end Sarvam names (its `end`, in seconds
  // of this socket's audio), or, without one, the one Sarvam numbers it as. Null when neither fits.
  const turnOf = (said) => {
    const end = Number(said.end);
    if (Number.isFinite(end) && end > 0) {
      for (let i = settled; i < turns.length; i += 1) if (Math.abs((turns[i].to ?? sent) - end * RATE) <= RATE * 0.15) return i;
      return null;
    }
    return Number.isInteger(said.utterance) && said.utterance >= settled && said.utterance < turns.length ? said.utterance : null;
  };
  // Sentence `i` of this socket is settled, in its place: by its final (`said`), or as having none
  // when a later one's final came first (Sarvam answers in order, so it never will). With words,
  // speech in it and none of the phone's voice, its words come. Otherwise it brings no words, and
  // its speech, if any, comes back as a clip in its place, for the clip path to try. Either way
  // its audio is let go, and nothing after it is settled before it.
  const settle = (i, said, utterance) => {
    const { spans } = turns[i];
    const pieces = piecesIn(spans);
    kept = kept.filter((piece) => !pieces.includes(piece));
    marks = marks.filter((mark) => mark > (kept[0]?.at ?? pushed));
    const room = pieces.filter((piece) => !piece.muted);
    const speech = room.some((piece) => piece.loud);
    const words = typeof said?.text === 'string' ? said.text.trim() : '';
    const start = spans.length ? spans[0][0] / RATE : null;
    const end = spans.length ? spans.at(-1)[1] / RATE : null;
    if (words && speech && room.length === pieces.length) {
      return onFinal({ utterance, text: words, language: said.language || null, start, end, audio: wavOf(pieces.map((piece) => piece.pcm)), clip: null });
    }
    onFinal({ utterance, text: '', language: null, start, end, audio: null, clip: speech ? wavOf(room.map((piece) => piece.pcm)) : null });
  };
  const add = (pcm, loud, muted) => {
    const piece = { at: pushed, pcm, loud, muted };
    kept.push(piece);
    pushed += pcm.length;
    // No speech is let go before a final with words covers it. When some has waited this long,
    // live words are not working, and the session ends and hands it all back. Audio with nothing
    // loud enough to be speech in it, which the clip path would drop, goes first instead.
    let held = 0;
    for (const one of kept) held += one.pcm.length;
    while (held > KEEP_SECONDS * RATE && !kept[0].loud) held -= kept.shift().pcm.length;
    if (held > KEEP_SECONDS * RATE) {
      problem = { error: 'no_words', message: 'No words came back for 5 minutes.', retry: false };
      return giveUp();
    }
    if (!ready) return;
    send(piece);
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
        // Everything kept goes again, with the sentences marked where they were, so each final on
        // this socket is again for a known stretch of samples.
        ready = true;
        turns = [{ from: 0, to: null, spans: [] }];
        sent = 0;
        settled = 0;
        burst = 0;
        spokeSince = false;
        marks = marks.filter((mark) => mark > (kept[0]?.at ?? pushed));
        sentEnd = kept[0]?.at ?? pushed;
        for (const piece of kept) {
          if (marks.some((mark) => mark >= sentEnd && mark <= piece.at)) endTurn();
          send(piece);
          burst += piece.pcm.byteLength;
        }
        if (marks.some((mark) => mark >= sentEnd)) endTurn();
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
        shown.delete(utterance);
        const index = turnOf(said);
        // A final that fits no sentence still open (a late one, for a sentence already settled) brings nothing.
        if (index === null) return onFinal({ utterance, text: '', language: null, start: null, end: null, audio: null, clip: null });
        retried = false;
        for (; settled < index; settled += 1) settle(settled, null, first + settled);
        settled = index + 1;
        settle(index, said, utterance);
      } else if (said.event === 'error') {
        problem = said;
      }
    };
    socket.onclose = dropped;
  };
  open();

  // Ends the sentence being said here, at a pause the app has heard. The place is kept, so it
  // holds on a new socket too.
  const flush = () => {
    if (over || closed || pushed <= (marks.at(-1) ?? 0)) return;
    marks.push(pushed);
    if (ready) endTurn();
  };
  return {
    flush,
    push(samples, muted = false) {
      if (over || closed) return;
      // The phone starting or stopping speaking ends a sentence, so its own voice is a sentence of
      // its own, and no piece holds some of each.
      if (muted !== tailMuted) {
        if (tail.length) add(toPcm(tail), level(tail) > LOUD, tailMuted);
        tail = new Float32Array(0);
        tailMuted = muted;
        flush();
      }
      const all = new Float32Array(tail.length + samples.length);
      all.set(tail);
      if (!muted) all.set(samples, tail.length); // the phone's own voice goes as silence
      let at = 0;
      for (; at + PIECE <= all.length; at += PIECE) {
        const part = all.subarray(at, at + PIECE);
        add(toPcm(part), level(part) > LOUD, muted);
      }
      tail = all.slice(at);
    },
    // Ends the session. `drain()` brings the microphone's last samples, which are still pushed;
    // from the moment stop() is called, a socket that drops ends the stop rather than failing, so
    // what the session holds comes back here, after its last words.
    stop(drain) {
      if (stopped) return stopped;
      if (over) return Promise.resolve([]);
      stopped = new Promise((resolve) => { ending = resolve; });
      (async () => {
        try {
          await drain?.();
        } catch { /* the last samples could not be had */ }
        closed = true;
        if (over) return;
        if (tail.length) add(toPcm(tail), level(tail) > LOUD, tailMuted);
        tail = new Float32Array(0);
        if (lost || over) return finish();
        waited = setTimeout(() => {
          socket.close();
          finish();
        }, END_MS);
        if (ready) socket.send(JSON.stringify({ event: 'end' }));
        else if (socket.readyState === WebSocket.CLOSED) finish(); // waiting to open it again
        else socket.close();
      })();
      return stopped;
    },
  };
}

// Whether the audio of the page needs starting again: Safari can open it suspended, and then it
// hears only silence, and on an iPhone a call or another app's sound leaves it interrupted.
export const asleep = (state) => state === 'suspended' || state === 'interrupted';

// The microphone reader, which runs beside the page and sends what it heard every 20 ms or so.
// Asked to drain, it sends what it holds at once, then says so, so the end of the last word is
// not cut off when the microphone stops.
export const READER = `registerProcessor('live-reader', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(Math.round(sampleRate / 50));
    this.at = 0;
    this.port.onmessage = () => {
      if (this.at) this.port.postMessage(this.block.slice(0, this.at));
      this.at = 0;
      this.port.postMessage('drained');
    };
  }
  process([input]) {
    const samples = input[0];
    if (samples) for (const sample of samples) {
      this.block[this.at++] = sample;
      if (this.at === this.block.length) { this.port.postMessage(this.block.slice()); this.at = 0; }
    }
    return true;
  }
});`;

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
  const wake = () => asleep(audio.state) && audio.resume().catch(() => {});
  wake();
  audio.onstatechange = wake;
  const source = audio.createMediaStreamSource(stream);
  const quiet = audio.createGain(); // the microphone must reach the speaker to be read, but is not heard
  quiet.gain.value = 0;
  quiet.connect(audio.destination);
  const resample = makeResampler(audio.sampleRate);
  let session = null;
  // What the microphone heard while the phone itself spoke is marked as such (liveSession).
  const heard = (samples) => session?.push(resample(samples), muted());
  let drained = () => {};

  let reader;
  try {
    const module = URL.createObjectURL(new Blob([READER], { type: 'text/javascript' }));
    await audio.audioWorklet.addModule(module);
    URL.revokeObjectURL(module);
    reader = new AudioWorkletNode(audio, 'live-reader');
    reader.port.onmessage = ({ data }) => (data === 'drained' ? drained() : heard(data));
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
  // The last few milliseconds the reader holds come out before it is shut, so the end of the
  // last word is not cut off. The older way holds nothing back.
  const drain = () => new Promise((done) => {
    if (!reader.port) return done();
    drained = done;
    reader.port.postMessage('drain');
    setTimeout(done, DRAIN_MS);
  });
  return {
    stop: () => session.stop(async () => {
      await drain();
      close();
    }),
    flush: () => session.flush(),
  };
}
