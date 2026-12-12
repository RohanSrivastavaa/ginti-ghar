// Turns a written household into audio files: a voice for each person from ElevenLabs'
// Hindi voices, each line spoken, laid out with pauses and cut-ins, then three versions:
// clean, at home (TV and household noise), and far (noisier, phone across the room).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RUNS } from './ledger.js';
import { addSharedVoice, myVoices, sharedVoices, sound, speak, subscription } from './eleven.js';
import { decode, farAway, lay, underlay, wav } from './audio.js';

const CACHE = path.join(RUNS, 'cache');
fs.mkdirSync(path.join(CACHE, 'tts'), { recursive: true });
fs.mkdirSync(path.join(CACHE, 'beds'), { recursive: true });

const BEDS = [
  'Indian living room, a Hindi TV serial playing at moderate volume, a ceiling fan humming',
  'Indian home, children playing and shouting in the next room, a pressure cooker whistle, utensils clinking',
  'open door of a house on a busy Indian street, scooters honking, a vegetable vendor calling out',
  'Indian village courtyard, a cow mooing, chickens, distant people talking, a radio playing a film song',
  'small Indian flat, a Hindi news channel on TV, a mixer grinder running briefly in the kitchen',
  'rain on a tin roof, a ceiling fan, distant thunder, people talking in the next room',
];

// The pool of voices, made once and kept in runs/voices.json.
export async function voicePool() {
  const file = path.join(RUNS, 'voices.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const pool = [];
  const have = await myVoices({ language: 'hi' }).catch(() => ({ voices: [] }));
  for (const v of have.voices || []) pool.push({ id: v.voice_id, name: v.name, gender: v.labels?.gender, age: v.labels?.age });
  const sub = await subscription();
  let free = Math.max(0, (sub.voice_limit || 30) - (sub.voice_slots_used ?? 0));
  for (const gender of ['female', 'male']) {
    for (const age of ['young', 'middle_aged', 'old']) {
      const found = await sharedVoices({ language: 'hi', gender, age, sort: 'usage_character_count_1y' }).catch(() => ({ voices: [] }));
      for (const v of (found.voices || []).slice(0, 4)) {
        if (free <= 0 || pool.some((p) => p.id === v.voice_id)) continue;
        try {
          const added = await addSharedVoice(v.public_owner_id, v.voice_id, `lab ${v.name}`.slice(0, 40));
          pool.push({ id: added.voice_id || v.voice_id, name: v.name, gender, age });
          free -= 1;
        } catch (error) {
          console.log(`Could not add voice ${v.name}: ${error.message}`);
        }
      }
    }
  }
  fs.writeFileSync(file, JSON.stringify(pool, null, 1));
  return pool;
}

const band = (age) => (age >= 60 ? 'old' : age >= 30 ? 'middle_aged' : 'young');

// Gives each speaker a different voice of the right sex and age where possible.
export function cast(household, pool, random) {
  const used = new Set();
  const choose = (sex, age) => {
    const fits = (v) => !used.has(v.id) && (!v.gender || v.gender === sex);
    const options = pool.filter((v) => fits(v) && v.age === band(age));
    const fallback = pool.filter(fits);
    const list = options.length ? options : fallback.length ? fallback : pool;
    const voice = list[Math.floor(random() * list.length)];
    used.add(voice.id);
    return voice.id;
  };
  const voices = { enumerator: choose(household.enumerator.sex, 35) };
  for (const p of household.people) voices[p.name] = choose(p.sex, p.age);
  voices.TV = choose('male', 40);
  return voices;
}

async function line(voiceId, text) {
  const file = path.join(CACHE, 'tts', `${crypto.createHash('sha1').update(`${voiceId}|${text}`).digest('hex')}.mp3`);
  if (!fs.existsSync(file)) {
    const language = /[਀-੿]/.test(text) ? 'pa' : 'hi';
    fs.writeFileSync(file, await speak(voiceId, text, { language }));
  }
  return decode(fs.readFileSync(file));
}

async function bed(i) {
  const file = path.join(CACHE, 'beds', `${i}.mp3`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, await sound(BEDS[i], 15));
  return decode(fs.readFileSync(file));
}

// Writes clean.wav, home.wav and far.wav into `dir`, and returns the true timeline.
export async function synthesize(household, voices, dir, random) {
  const lines = [];
  for (const l of household.lines) {
    let samples = await line(voices[l.speaker] || voices.enumerator, l.text);
    if (l.speaker === 'TV') samples = samples.map((v) => v * 0.35); // the TV is quieter than the room
    lines.push({ speaker: l.speaker, samples, overlap: l.overlap });
  }
  const { samples, timeline } = lay(lines, random);
  const noise = await bed(Math.floor(random() * 3)); // three beds only, to save credits
  fs.writeFileSync(path.join(dir, 'clean.wav'), wav(samples));
  fs.writeFileSync(path.join(dir, 'home.wav'), wav(underlay(samples, noise, 12)));
  fs.writeFileSync(path.join(dir, 'far.wav'), wav(farAway(underlay(samples, noise, 5))));
  return timeline;
}
