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
export function joinTurns(turns, voices) {
  const joined = [];
  turns.forEach((turn, i) => {
    const last = joined.at(-1);
    if (last && (last.voice === voices[i] || turn.end <= last.end)) last.end = Math.max(last.end, turn.end);
    else joined.push({ start: turn.start, end: turn.end, voice: voices[i] });
  });
  return joined;
}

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
// The visit is recorded as a chain of short clips, cut at pauses (listenWithSarvam in app.js).

export const TICK_MS = 100; // how often the microphone's level is read
const MAX_CLIP_MS = 25000;  // Sarvam's quick endpoint is meant for clips under 30 seconds.
// Clips are cut at short pauses, so the answers in a long reply land while it is still being
// said. On a replayed visit the first ones came about 9 seconds sooner than with a 5-second
// minimum and a 0.7-second pause, for about half as many requests again.
const MIN_CLIP_MS = 2500;  // do not cut a clip shorter than this
const PAUSE_MS = 500;      // a pause this long is a good place to cut
const INTRO_MIN_MS = 2500; // the first clip is cut sooner, so it holds just the enumerator's introduction
const INTRO_PAUSE_MS = 1000;
export const LOUD = 0.02;  // in a quiet room, the microphone level that counts as speech
const FAINT = 0.005;       // above this but under LOUD, someone is talking too softly to be heard well
const FAINT_MS = 1500;     // this much soft talk brings up "bring the phone closer"
// A hall is not a quiet room. Its steady noise can be louder than LOUD, which kept every clip
// open to the end and never let a pause be found, and soft talk in a quiet room was thrown
// away. So speech is judged against the noise of the room, taken from the gaps between words
// over the last few seconds. In a quiet room this changes nothing: LOUD and FAINT still hold.
const ROOM_TICKS = 30;     // the room is judged from the last 3 seconds
const ROOM_SHARE = 0.1;    // and from its quietest tenth, the gaps between words
const SPEECH_OVER = 3;     // speech is at least this many times as loud as the room
const FAINT_OVER = 2;      // soft talk at least this many times
const SOFT_MIN_MS = 500;   // a clip with this much soft talk and nothing louder is sent, marked as hard to hear

// The kind of recording to make, given the browser's MediaRecorder.isTypeSupported: Opus in
// WebM where the browser makes it (Chrome, Firefox), else MP4 (Safari on an iPhone). An empty
// type leaves the choice to the browser.
export const recorderType = (supported) => ['audio/webm;codecs=opus', 'audio/mp4'].find((type) => supported(type)) || '';

// Decides, a tick at a time, where the microphone's clips end. `first` is true when nothing
// has been said yet, so the first clip should be the introduction; `now` is the time in ms.
// hear(level, now, deaf) takes the level of the latest tick (`deaf` while the phone itself is
// speaking, which counts as silence) and gives { heard, end, faint }: heard is 'speech',
// 'faint' or 'quiet'; end is null, or how the clip that has just ended goes,
// { keep, faint, first }, where keep is false for a clip nobody spoke in; and faint is true
// while someone has been talking too softly for a while. sofar() gives the same for the clip
// being recorded, for when the microphone is stopped, and restart(now) starts a clip afresh.
export function clipCutter(first, now) {
  const room = []; // the latest levels heard
  let faintFor = 0; // soft talk since the last speech, across clips
  let clip;
  const restart = (at) => { clip = { startedAt: at, at, spoke: false, soft: 0, softAll: 0, quietFor: 0, faint: false }; };
  restart(now);
  const kind = (level) => {
    room.push(level);
    if (room.length > ROOM_TICKS) room.shift();
    // Until the room has been heard for a while it is taken to be quiet, as most rooms are.
    const floor = room.length < ROOM_TICKS ? 0 : [...room].sort((a, b) => a - b)[Math.floor(ROOM_TICKS * ROOM_SHARE)];
    if (level > Math.max(LOUD, floor * SPEECH_OVER)) return 'speech';
    if (level > Math.max(FAINT, floor * FAINT_OVER)) return 'faint';
    return 'quiet';
  };
  const sofar = () => {
    const keep = clip.spoke || clip.softAll >= SOFT_MIN_MS;
    return { keep, faint: keep && (clip.faint || !clip.spoke), first };
  };
  return {
    restart,
    sofar,
    hear(level, at, deaf = false) {
      const known = room.length >= ROOM_TICKS; // before then, the room's own hum could pass for soft talk
      const heard = deaf ? 'quiet' : kind(level);
      const ms = at - clip.at;
      clip.at = at;
      if (heard === 'speech') {
        Object.assign(clip, { spoke: true, quietFor: 0, soft: 0 });
        faintFor = 0;
      } else if (heard === 'faint') {
        clip.quietFor = 0; // soft talk is not a pause
        clip.soft += ms;
        if (known) clip.softAll += ms;
        faintFor += ms;
        if (clip.soft >= FAINT_MS) clip.faint = true; // what comes out of this clip gets marked for checking
      } else {
        clip.quietFor += ms;
      }
      const { keep } = sofar();
      const age = at - clip.startedAt;
      const atPause = age >= (first ? INTRO_MIN_MS : MIN_CLIP_MS) && clip.quietFor >= (first ? INTRO_PAUSE_MS : PAUSE_MS);
      const silent = !keep && age >= MIN_CLIP_MS && clip.quietFor >= PAUSE_MS; // start afresh, so speech gets a full clip
      let end = null;
      if ((keep && atPause) || silent || age >= MAX_CLIP_MS) {
        end = sofar();
        if (end.keep) first = false;
        restart(at);
      }
      return { heard, end, faint: faintFor >= FAINT_MS };
    },
  };
}

// ---------- requests ----------
//
// Not about voices either: small rules for what the app sends, kept here so they can be tested.

export const MAX_UTTERANCE = 4000; // the most new talk the server takes in one request (server.js)
const MAX_LINE = 3000;             // a line of conversation is cut to this, leaving room for its voice label

// Whether a request the server turned away is worth sending again later: the server was busy,
// over its speed limit, or could not reach the service behind it. Anything else, such as a
// request too large to take, would only be turned away again.
export const sendAgain = (status) => [429, 503, 504].includes(status);

// How long to wait before sending such a request again by itself, the `tries`-th time, given a
// random number from 0 to 1: about 1.5, 3 and 6 seconds, each a little more or less so that
// phones that lost the same connection do not all come back at once. null once it has been
// tried enough; the words then go with the next thing heard.
const RETRY_MS = [1500, 3000, 6000];
export const retryDelay = (tries, random) => (tries < RETRY_MS.length ? Math.round(RETRY_MS[tries] * (0.75 + random * 0.5)) : null);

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

// An age typed by hand, as the number in it: "30 years" or "३० साल" is "30". Gives null when
// there is no number in it, or more than one, so nothing is guessed.
export function typedNumber(text) {
  const digits = String(text ?? '')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[੦-੯]/g, (d) => String(d.charCodeAt(0) - 0xa66));
  const numbers = digits.match(/\d+/g) || [];
  return numbers.length === 1 && numbers[0].length <= 3 ? String(Number(numbers[0])) : null;
}
