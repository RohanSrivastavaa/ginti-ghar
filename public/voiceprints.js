// Keeps one voice per person through a visit.
//
// The server turns what each voice said in a clip into a "voiceprint": a list of numbers
// that comes out close for the same person and far apart for different people. This file
// holds the voices met so far and decides, for each new voiceprint, whose it is. It runs
// in the browser, so the voiceprints stay on the phone, and in the tests.
//
// A known voice is { print, seconds, role, name }: `print` is the sum of that person's
// voiceprints, weighted by how long each was; `role` is 'enumerator' once the app knows;
// `name` is the person on the sheet, once Claude has worked out who the voice belongs to.
//
// Below the voices are a few small rules for the microphone and for requests, kept here so
// they can be tested.

// How alike two voiceprints must be to count as the same person. In our trial on six
// voices, clips of one person scored 0.57 or more and clips of two people 0.48 or less.
export const MATCH = 0.5;
// A short reply such as "haan" gives a weak voiceprint. It may join a voice it is fairly
// close to, but it is never enough to start a new person from.
export const LOOSE_MATCH = 0.4;
export const ENOUGH_SECONDS = 1.5;

export function alike(a, b) {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / (Math.sqrt(aa * bb) || 1);
}

// Whose voice is this? Gives the place of the voice in `known`, adding it as a new
// person when it matches nobody, or -1 when there was too little of it to tell.
// `heard` is { seconds, print } as the server sends it.
export function recognise(known, heard) {
  if (!heard?.print) return -1;
  let best = -1;
  let score = -1;
  known.forEach((voice, i) => {
    const s = alike(voice.print, heard.print);
    if (s > score) {
      score = s;
      best = i;
    }
  });
  const long = heard.seconds >= ENOUGH_SECONDS;
  if (best >= 0 && score >= (long ? MATCH : LOOSE_MATCH)) {
    // A good long sample sharpens what the app knows of that voice.
    if (long) {
      known[best].print = known[best].print.map((x, i) => x + heard.print[i] * heard.seconds);
      known[best].seconds += heard.seconds;
    }
    return best;
  }
  if (!long) return -1;
  known.push({ print: heard.print.map((x) => x * heard.seconds), seconds: heard.seconds });
  return known.length - 1;
}

// What Claude is told about a voice: "enumerator", or "family 2", where the number stays
// with that voice for the whole visit, and the person's name once it is known.
export function labelOf(known, index) {
  const voice = known[index];
  if (!voice) return 'family';
  if (voice.role === 'enumerator') return 'enumerator';
  const n = known.slice(0, index + 1).filter((v) => v.role !== 'enumerator').length;
  return voice.name ? `family ${n}: ${voice.name}` : `family ${n}`;
}

// The voice a label such as "family 2" or "family 2: Manoj" stands for.
export function voiceOf(known, label) {
  const text = String(label || '').replace(/[[\]]/g, '').trim().toLowerCase();
  if (text === 'enumerator') return known.find((v) => v.role === 'enumerator');
  const n = Number(text.match(/^family (\d+)/)?.[1]);
  return n ? known.filter((v) => v.role !== 'enumerator')[n - 1] : undefined;
}

// Claude says whose voice a family voice is, by that person's name. The voice is tied to
// the person and not to the name, so its label follows a name that is corrected later.
export function nameVoices(known, speakers, persons) {
  for (const speaker of speakers || []) {
    const voice = voiceOf(known, speaker.voice);
    if (!voice || voice.role === 'enumerator' || !speaker.name) continue;
    const wanted = speaker.name.trim().toLowerCase();
    const person = persons.find((p) => String(p.name || '').trim().toLowerCase() === wanted);
    if (person) voice.person = person.id;
    else voice.name = speaker.name;
  }
  for (const voice of known) {
    if (voice.person) voice.name = persons.find((p) => p.id === voice.person)?.name;
  }
}

// A clip's turns as they are sent for their words: turns by the same voice that follow one
// another go as one. `voices` holds the voice of each turn. The turn cutter can put a short
// turn inside a longer one: in a phone number said slowly in a quiet room it found the whole
// number and, inside it, its first digit. So a join never makes a turn shorter, and a turn
// wholly inside the one before it is not sent again, as its sound is already in that one.
// When the server sent the words of each turn (/api/voiceprint?words=1), a joined turn whose
// turns all came with their words has them in `heard`, one { text, language, seconds } for
// each turn in it, leaving out a turn wholly inside the one before, as the server does. A
// joined turn without `heard`, or with `heard` null, still has to be sent for its words.
export function joinTurns(turns, voices) {
  const joined = [];
  const words = (turn) => ({ text: turn.text, language: turn.language, seconds: turn.end - turn.start });
  turns.forEach((turn, i) => {
    const last = joined.at(-1);
    if (last && (last.voice === voices[i] || turn.end <= last.end)) {
      if (turn.end > last.end && 'heard' in last) last.heard = last.heard && 'text' in turn ? [...last.heard, words(turn)] : null;
      last.end = Math.max(last.end, turn.end);
    } else joined.push({ start: turn.start, end: turn.end, voice: voices[i], ...('text' in turn && { heard: [words(turn)] }) });
  });
  return joined;
}

// The words of a joined turn from those the server sent with the clip's turns, as { text,
// language }, or null when the turn has to be sent for its words by itself, as before. They
// stand only when they are what that sending would bring back:
// - the joined turn is one turn as the server cut it, so the server sent Sarvam the same WAV
//   file. Turns joined by voice go up as one, gaps and all, so words fetched turn by turn could
//   miss what was said between them, or repeat a word their padding shares;
// - it is not a short turn (under `short` seconds) of a voice whose language is `known`. The
//   phone sends one of those naming that language, as a short turn gives the speech service
//   too little to tell it from (a two-second Bhojpuri line came back in Gujarati letters).
// `language` is the language to learn for the voice: what Sarvam heard, for a turn long enough.
export function wordsHeard(heard, known, short) {
  if (heard?.length !== 1) return null;
  const [{ text, language, seconds }] = heard;
  if (typeof text !== 'string' || (known && seconds < short)) return null;
  return { text, language: seconds < short ? null : language || null };
}

// The turns in a reply from /api/voiceprint, or null when it is not a reply that can be used:
// a list of turns (perhaps empty), each with its start, end and length in seconds and a
// voiceprint (a list of numbers, or null), and, where the server sent them, its words as text
// and the language Sarvam heard.
export function turnsIn(data) {
  const fine = (turn) => Number.isFinite(turn?.start) && Number.isFinite(turn.end) && turn.end > turn.start && Number.isFinite(turn.seconds)
    && (turn.print === null || (Array.isArray(turn.print) && turn.print.every(Number.isFinite)))
    && (!('text' in turn) || typeof turn.text === 'string')
    && (!('language' in turn) || turn.language === null || typeof turn.language === 'string');
  return Array.isArray(data?.turns) && data.turns.every(fine) ? data.turns : null;
}

// The words in a reply from /api/transcribe, or null when the reply cannot be used. A reply
// that says it worked but carries no transcript is a failure, so its clip is kept, not dropped.
export const transcriptOf = (reply, data) => (reply.ok && typeof data?.transcript === 'string' ? data.transcript : null);

// The voice heard longest in some lines of the conversation, as its place in the known
// voices, or -1 when none of the lines came with one. Each line has the voice it was heard
// in as `speaker`, and its length as `seconds`. Used on the stretch in which the
// enumerator's introduction was heard, so it is their voice.
export function mainVoice(lines) {
  const heard = new Map();
  for (const line of lines) {
    if (line.speaker >= 0) heard.set(line.speaker, (heard.get(line.speaker) || 0) + (line.seconds || 0));
  }
  let best = -1;
  for (const [voice, seconds] of heard) if (best === -1 || seconds > heard.get(best)) best = voice;
  return best;
}

// ---------- the microphone ----------
//
// Not about voices, but about the sound they come in, and kept here so it can be tested.

// The kind of recording to make, given the browser's MediaRecorder.isTypeSupported: Opus in
// WebM where the browser makes it (Chrome, Firefox), else MP4 (Safari on an iPhone). An empty
// type leaves the choice to the browser.
export const recorderType = (supported) => ['audio/webm;codecs=opus', 'audio/mp4'].find((type) => supported(type)) || '';

export const TICK_MS = 100; // how often the microphone's level is read
const MAX_CLIP_MS = 25000;  // Sarvam's quick endpoint is meant for clips under 30 seconds, so no clip is ever longer
// Clips are cut at short pauses, so the answers in a long reply land while it is still being
// said. On a replayed visit the first ones came about 9 seconds sooner than with a 5-second
// minimum and a 0.7-second pause, for about half as many requests again.
const MIN_CLIP_MS = 2500;  // do not cut a clip shorter than this
const PAUSE_MS = 500;      // a pause this long is a good place to cut
const INTRO_MIN_MS = 2500; // the first clip is cut sooner, so it holds just the enumerator's introduction
const INTRO_PAUSE_MS = 1000;
export const LOUD = 0.02;  // the microphone level that counts as speech, whatever the room
const FAINT = 0.005;       // in a quiet room, above this but under LOUD, someone is talking too softly to be heard well
const FAINT_MS = 1500;     // this much soft talk brings up "bring the phone closer"
// Soft talk is judged against the level of the room, so that a fan or a murmur is not taken
// for someone talking softly. The room is learned only from moments it is on its own, as a
// voice must never be taken for the room: never from speech or soft talk, nor while someone
// speaks. Speech itself is always LOUD, so however the room was learned, it can never hide
// speech the fixed levels hear. (Judging speech against the room too let a steady voice be
// learned as the room, and then go unheard.)
const ROOM_TICKS = 30;        // the room is judged from its latest 30 quiet moments
const AFTER_SPEECH_MS = 1000; // nothing is learned while someone speaks, nor for this long after
const ROOM_NEEDS = 10;        // quiet moments before the room's level is known
const ROOM_RISE = 1.5;        // once known, the room's level rises at most this much
const ROOM_RISE_MS = 5000;    // in this long (it falls as fast as it likes)
const ROOM_LEAST = 0.0005;    // the quietest room there is, so the level can rise again from it
const FAINT_OVER = 1.5;       // soft talk is at least this many times as loud as the room, and at least FAINT: low, so that talk only a little above a room just under FAINT is still heard
const SOFT_MIN_MS = 300;      // a clip with this much soft talk and nothing louder is sent, marked as hard to hear; and this much in a row is someone talking

// Whether clips are cut by the room's level (room mode) or by the fixed levels, the default.
// `asked` is ?vad= in the address, `remembered` what this phone kept from an earlier one, and
// `remember` what it keeps now: ?vad=room turns room mode on and is remembered, ?vad=fixed
// turns it off again.
export function vadMode(asked, remembered) {
  const room = asked === 'room' || (asked !== 'fixed' && remembered === 'room');
  return { room, remember: room ? 'room' : null };
}

// Decides, a tick at a time, where the microphone's clips end. `first` is true when nothing has
// been said yet, so the first clip should be the introduction, and `now` is the time in ms.
// hear(level, now, deaf) takes the level of the latest tick (`deaf` while the phone itself is
// speaking, which counts as silence and teaches nothing) and gives { heard, end, faint, talking }:
// heard is 'speech', 'faint' or 'quiet'; end is null, or how the clip that has just ended goes,
// { keep, faint, first }, where keep is false for a clip nobody spoke in; faint is true while
// someone has been talking too softly for a while; talking is true when someone speaks, softly or
// not. sofar() gives the same as `end` for the clip being recorded, for when the microphone stops,
// restart(now) starts a clip afresh, and room() is the room's level as learned (null until known).
// With `fixed`, it works exactly as the app did before the room was learned: fixed levels, every
// reading counted as one tick, soft talk counted as a pause, and a clip with no loud speech in it
// dropped. That is the default; the room is learned only when ?vad=room asks for it (vadMode).
export function clipCutter(first, now, { fixed = false } = {}) {
  const noise = []; // the latest quiet moments of the room on its own
  let room = null;
  let lastSpeech = -Infinity;
  let faintFor = 0; // soft talk since the last speech, across clips
  let softRun = 0;  // soft talk in a row, up to now
  let clip;
  const restart = (at) => { clip = { startedAt: at, at, spoke: false, soft: 0, softAll: 0, quietFor: 0, faint: false }; };
  restart(now);
  const pick = (list, share) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * share)];
  const learn = (level, at, ms) => {
    if (at - lastSpeech < AFTER_SPEECH_MS) return;
    noise.push(level);
    if (noise.length > ROOM_TICKS) noise.shift();
    if (noise.length < ROOM_NEEDS) return;
    const heard = Math.max(pick(noise, 0.25), ROOM_LEAST);
    if (room === null || heard <= room) room = heard;
    else room = Math.min(heard, room * ROOM_RISE ** (ms / ROOM_RISE_MS));
  };
  const sofar = () => {
    const keep = clip.spoke || (!fixed && clip.softAll >= SOFT_MIN_MS);
    return { keep, faint: keep && (clip.faint || !clip.spoke), first };
  };
  return {
    restart,
    sofar,
    room: () => room,
    hear(level, at, deaf = false) {
      // With the safety switch, a reading is one tick however late the timer ran, as it always
      // was. Otherwise the time that really passed counts. A clip's age is always by the clock.
      const ms = fixed ? TICK_MS : at - clip.at;
      clip.at = at;
      const faintAt = Math.max(FAINT, (fixed ? 0 : room ?? 0) * FAINT_OVER);
      const heard = deaf ? 'quiet' : level > LOUD ? 'speech' : level > faintAt ? 'faint' : 'quiet';
      if (heard === 'speech') lastSpeech = at;
      softRun = heard === 'faint' ? softRun + ms : 0;
      if (!fixed && !deaf && heard === 'quiet') learn(level, at, ms);
      if (heard === 'speech') {
        Object.assign(clip, { spoke: true, quietFor: 0, soft: 0 });
        faintFor = 0;
      } else if (heard === 'faint') {
        clip.soft += ms;
        faintFor += ms;
        if (clip.soft >= FAINT_MS) clip.faint = true; // what comes out of this clip gets marked for checking
        if (fixed) clip.quietFor += ms; // soft sound counts towards a pause, as it always did
        else {
          clip.softAll += ms;
          // After someone spoke up in this clip, a moment of soft sound is what the room leaves
          // behind, such as babble the phone's own noise control lets through, and counts towards
          // the pause, as it always did. Soft talk that goes on (SOFT_MIN_MS in a row), or soft talk
          // in a clip of soft talk alone, is the talk, so the clip waits for a real pause, and is
          // kept: a soft speaker is never dropped, nor cut while they talk.
          clip.quietFor = clip.spoke && softRun < SOFT_MIN_MS ? clip.quietFor + ms : 0;
        }
      } else {
        clip.quietFor += ms;
      }
      const { keep } = sofar();
      const age = at - clip.startedAt;
      const atPause = age >= (first ? INTRO_MIN_MS : MIN_CLIP_MS) && clip.quietFor >= (first ? INTRO_PAUSE_MS : PAUSE_MS);
      const silent = !keep && age >= MIN_CLIP_MS && (fixed || !clip.softAll); // start afresh, so speech gets a full clip, but never over soft talk
      let end = null;
      if ((keep && atPause) || silent || age >= MAX_CLIP_MS) {
        end = sofar();
        if (end.keep) first = false;
        restart(at);
      }
      return { heard, end, faint: faintFor >= FAINT_MS, talking: heard === 'speech' || (!fixed && heard === 'faint') };
    },
  };
}

// ---------- a visit's clips, in the order they were recorded ----------
//
// Not about voices either, and kept here so it can be tested.

// Gives `work` at most `ms` to finish. After that it fails as timed out, whatever `work` does
// later, and `stop` (an AbortController), when given, stops what it was still doing.
export function within(work, ms, stop) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => {
      const error = Object.assign(new Error('No answer in time.'), { timedOut: true });
      stop?.abort(error);
      fail(error);
    }, ms);
    Promise.resolve(work).then((value) => { clearTimeout(timer); done(value); }, (error) => { clearTimeout(timer); fail(error); });
  });
}

// One visit's clips, passed on strictly in the order they were recorded. Each clip is turned into
// text as soon as it is recorded, alongside the ones before it (`work(signal)`, the promise of its
// words), with `budget` ms for all of it, but its words reach the sheet only after theirs. For the
// clip at the head of the queue:
// - its words arrived: apply(item, words).
// - the phone is keeping clips for later (holding(item)), it was never sent (no work), or it failed
//   for a passing reason (error.later): hold(item, error). Every clip after it is then held too
//   (holding), so a later clip never reaches the sheet before an earlier one.
// - it ran past its budget, or failed for good: drop(item, error), and the rest go on, so one
//   stuck clip never holds up the ones after it. So is a clip whose keeping on the phone has not
//   finished in `holdMs` (hold's signal then tells it not to write it), and a clip one of these
//   steps failed on by itself.
// Work for a clip past its budget, or kept on the phone instead, is stopped (its signal). end()
// stops the queue when the visit changes: the work still on its way is stopped too, and nothing
// more is applied, held or dropped.
export function clipQueue({ apply, hold, drop, holding, budget, holdMs = budget }) {
  const items = [];
  let running = false;
  let ended = false;
  const keep = async (item, error) => {
    const stop = new AbortController(); // past holdMs, the clip must not be written at all: it would land behind the clips after it
    try {
      await within(hold(item, error, stop.signal), holdMs, stop);
    } catch (failed) {
      if (!ended) await drop(item, failed);
    }
  };
  const settle = async ({ item, words, stop }) => {
    let said;
    try {
      if (!words || holding(item)) {
        stop.abort(Object.assign(new Error('Kept on the phone instead.'), { held: true }));
        return await keep(item);
      }
      said = await words;
    } catch (error) {
      if (ended) return;
      return error.later && !error.timedOut ? keep(item, error) : drop(item, error);
    }
    if (!ended) await apply(item, said);
  };
  const run = async () => {
    if (running) return;
    running = true;
    try {
      while (items.length && !ended) {
        const head = items[0];
        try {
          await settle(head);
        } catch { /* a step that failed by itself leaves this clip out, and the rest go on */ }
        if (items[0] === head) items.shift();
      }
    } finally {
      running = false;
    }
  };
  return {
    add(item, work) {
      if (ended) return;
      const stop = new AbortController();
      const words = work && within(work(stop.signal), budget, stop);
      words?.catch(() => {}); // it is waited for in turn, and a failure is dealt with then
      items.push({ item, words, stop });
      run();
    },
    end() {
      ended = true;
      const stopped = Object.assign(new Error('The visit has changed.'), { ended: true });
      for (const { stop } of items) stop.abort(stopped);
      items.length = 0;
    },
    get size() { return items.length; },
  };
}

// The clips kept on the phone for later, given `read`, which gives them all as { key, … }, and
// `remove`, which deletes some by key (IndexedDB, in the app). A clip that is done, read into the
// sheet or left out for good, is never given again, even when deleting it failed: it is deleted
// again at the next read.
export function heldStore({ read, remove }) {
  const done = new Set();
  const sweep = async (keys) => {
    if (keys.length) await remove(keys).catch(() => {});
  };
  return {
    async waiting() {
      const all = await read();
      sweep(all.filter((clip) => done.has(clip.key)).map((clip) => clip.key));
      return all.filter((clip) => !done.has(clip.key));
    },
    finish(keys) {
      for (const key of keys) done.add(key);
      return sweep(keys);
    },
    done: (key) => done.has(key),
  };
}

// Whether a waiting clip read back into the conversation (fillHeld), whose lines went to Claude,
// is still with Claude: not `done` (read, or left out for good), and none of its lines (`held`,
// its key) back in `waiting` after a passing failure. Lines leave `waiting` the moment they are
// sent, long before Claude answers, so that alone says nothing. While another stretch is with
// Claude (`filling`), lines still waiting go next. Until it is done, the clip stays on the phone.
export const withClaude = ({ key, done, waiting, filling }) => filling || (!done && !waiting.some((line) => line.held === key));

// The clips kept on the phone that a stretch just sent to Claude has finished: those with a line
// in `batch` (its `held`, the clip's key) and none still `waiting`. A long clip can go in two.
export function finishedClips(batch, waiting) {
  const keys = new Set(batch.map((line) => line.held).filter((key) => key != null));
  for (const line of waiting) keys.delete(line.held);
  return [...keys];
}

// ---------- requests ----------
//
// Not about voices either: small rules for what the app sends, kept here so they can be tested.

export const MAX_UTTERANCE = 4000; // the most new talk the server takes in one request (server.js)
const MAX_LINE = 3000;             // a line of conversation is cut to this, leaving room for its voice label

// Whether a request to Claude the server turned away is worth sending again later: it was over
// its speed limit (429), Claude failed on its side (502, see describeError in src/extract.js), or
// the server was busy or could not reach Claude in time (503, 504). Anything else, such as a
// request too large, one Claude refuses as it stands (422) or a fault in the server (500), would
// only be turned away again.
export const sendAgain = (status) => [429, 502, 503, 504].includes(status);

// How long to wait before sending such a request again by itself, after `tries` tries, when
// `waited` ms have passed since the first one failed: about 1.5 seconds, then twice as long each
// time up to 20, each a little more or less (`random`, from 0 to 1) so that phones that lost the
// same connection do not all come back at once. null once that would pass a minute: the words
// then wait, with the notice, for the next thing heard.
const RETRY_FIRST_MS = 1500;
const RETRY_MOST_MS = 20000;
export const RETRY_FOR_MS = 60000;
export function retryDelay(tries, waited, random) {
  const wait = Math.round(Math.min(RETRY_FIRST_MS * 2 ** tries, RETRY_MOST_MS) * (0.75 + random * 0.5));
  return waited + wait <= RETRY_FOR_MS ? wait : null;
}

// Text longer than a line may be, such as a long paste into the typing box, cut at spaces into
// lines that fit. A word longer than a line is cut where it has to be. Blank text gives none.
export function splitText(text, max = MAX_LINE) {
  const lines = [];
  let rest = String(text ?? '').trim();
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const cut = space > 0 ? space : max;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) lines.push(rest);
  return lines;
}

// How many of these pieces of talk, from the first, go in one request: as many as fit under
// the server's limit once joined with spaces, and always at least one.
export function fitting(texts, max = MAX_UTTERANCE) {
  let length = -1;
  let count = 0;
  for (const text of texts) {
    length += text.length + 1;
    if (count && length > max) break;
    count += 1;
  }
  return count;
}

// An age typed by hand, as its number: "30", "30 years" or "३० साल" is "30". Anything else, such as
// "-30", "30-35", "30⅛" or "about 30", gives null, so nothing is guessed.
const YEARS = /^(years?|yrs?|saal|sal|साल|वर्ष|ਸਾਲ)$/i;
export function typedNumber(text) {
  const plain = String(text ?? '')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[੦-੯]/g, (d) => String(d.charCodeAt(0) - 0xa66))
    .trim();
  const found = plain.match(/^(\d{1,3})(?:\s*(\S+?))?\.?$/u);
  if (!found || (found[2] && !YEARS.test(found[2]))) return null;
  return String(Number(found[1]));
}

// A streamed reply from /api/extract?stream=1 (server.js) as its objects, one to a line, each as
// soon as its line is whole. A line split across two pieces of the stream, even in the middle of
// a letter, is put back together first.
export async function* jsonLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
      rest += decoder.decode(piece.value, { stream: true });
      for (let end = rest.indexOf('\n'); end >= 0; end = rest.indexOf('\n')) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        if (line.trim()) yield JSON.parse(line);
      }
    }
    rest += decoder.decode();
    if (rest.trim()) yield JSON.parse(rest);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Puts one streamed answer, { person, update } (server.js), with the others for its person, so
// each person in the reply is one update, as in the reply's `updates`, and a new person gets one
// row however many answers come. Claude can write a field again later in the reply: the later
// answer then takes the place of the earlier one, with its own red mark, words and checks.
export function addAnswer(merged, { person, update }) {
  const { id, unsure = [], quotes = {}, shown = {}, checks = {}, ...fields } = update;
  const into = (merged[person] ||= { id, unsure: [], quotes: {}, shown: {}, checks: {} });
  for (const key of Object.keys(fields)) {
    into.unsure = into.unsure.filter((k) => k !== key);
    for (const part of [into.quotes, into.shown, into.checks]) delete part[key];
  }
  Object.assign(into, fields);
  into.unsure.push(...unsure);
  Object.assign(into.quotes, quotes);
  Object.assign(into.shown, shown);
  Object.assign(into.checks, checks);
  return merged;
}
