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
