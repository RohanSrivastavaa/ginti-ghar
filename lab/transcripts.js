// The words the app would have to work from, in several versions: the true script with
// true voice labels (the best case), ElevenLabs Scribe on each audio version, and the
// open Swanada model running on this server.
import fs from 'node:fs';
import path from 'node:path';
import { transcribe } from './eleven.js';
import { decode, slice, wav } from './audio.js';
import { transcribeLocally } from '../src/speech.js';

// Voice labels as the app gives them: whoever introduces themselves is "enumerator",
// every other voice is "family", "family 2", ... in the order they are first heard.
function labeller() {
  const seen = [];
  return (key, isEnumerator) => {
    if (isEnumerator) return 'enumerator';
    if (!seen.includes(key)) seen.push(key);
    const n = seen.indexOf(key) + 1;
    return n === 1 ? 'family' : `family ${n}`;
  };
}

export function truth(household) {
  const label = labeller();
  return household.lines.map((l) => ({ voice: label(l.speaker, l.speaker === 'enumerator'), text: l.text }));
}

// Scribe's words grouped into turns, plus how well its speaker labels matched the truth.
export async function scribe(dir, version, timeline, speakers) {
  const cached = path.join(dir, `scribe-${version}.json`);
  if (!fs.existsSync(cached)) {
    const result = await transcribe(fs.readFileSync(path.join(dir, `${version}.wav`)), { speakers });
    fs.writeFileSync(cached, JSON.stringify(result));
  }
  const words = JSON.parse(fs.readFileSync(cached, 'utf8')).words.filter((w) => w.type === 'word');

  // The enumerator is the Scribe speaker heard most during the first line (the introduction).
  const intro = timeline[0];
  const during = {};
  for (const w of words) {
    const overlap = Math.min(w.end, intro.end) - Math.max(w.start, intro.start);
    if (overlap > 0) during[w.speaker_id] = (during[w.speaker_id] || 0) + overlap;
  }
  const enumerator = Object.entries(during).sort((a, b) => b[1] - a[1])[0]?.[0];

  const label = labeller();
  const turns = [];
  for (const w of words) {
    const voice = label(w.speaker_id, w.speaker_id === enumerator);
    if (turns.at(-1)?.voice === voice) turns.at(-1).text += ` ${w.text}`;
    else turns.push({ voice, text: w.text });
  }

  // Speaker accuracy: each Scribe speaker stands for the true speaker it is most often.
  const trueAt = (t) => timeline.find((p) => p.start <= t && t <= p.end)?.speaker;
  const votes = {};
  for (const w of words) {
    const who = trueAt((w.start + w.end) / 2);
    if (!who) continue;
    (votes[w.speaker_id] ||= {})[who] = (votes[w.speaker_id][who] || 0) + 1;
  }
  const stands = Object.fromEntries(Object.entries(votes).map(([id, v]) => [id, Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]]));
  let right = 0; let counted = 0;
  for (const w of words) {
    const who = trueAt((w.start + w.end) / 2);
    if (!who) continue;
    counted += 1;
    if (stands[w.speaker_id] === who) right += 1;
  }
  const trueSpeakers = new Set(timeline.map((p) => p.speaker)).size;
  return { turns, speakerAccuracy: counted ? right / counted : null, speakersFound: Object.keys(votes).length, trueSpeakers };
}

// Swanada on each true turn of the audio (turn boundaries are given, so this tests the
// speech model alone). It writes Hindi only and has no voice labels.
export async function local(dir, version, timeline) {
  const cached = path.join(dir, `local-${version}.json`);
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  const samples = decode(fs.readFileSync(path.join(dir, `${version}.wav`)));
  const turns = [];
  for (const p of timeline) {
    const text = await transcribeLocally(wav(slice(samples, p.start - 0.1, p.end + 0.1))).catch(() => '');
    if (text) turns.push({ voice: null, text });
  }
  fs.writeFileSync(cached, JSON.stringify(turns));
  return turns;
}

export const unlabelled = (turns) => turns.map((t) => ({ voice: null, text: t.text }));
