// How well Sarvam, the speech service the app really uses, hears the lab's households.
// Each household is voiced again with Sarvam's own text to speech, laid out the way
// synth.js does with home noise or a TV under it, and then heard the way the app hears a
// visit: cut into clips at pauses, each clip cut into turns by voice, each turn sent to
// Sarvam with the app's settings. What comes back is compared with the true script.
//   node --env-file=.env lab/sarvam.js [--from <households folder>] [--versions clean,home] h017 h008
//   node lab/sarvam.js summary     (writes runs/sarvam/summary.md; calls no API)
// Every paid call is written to runs/sarvam/ledger.jsonl with its price, and no call is
// sent that would take the total past SARVAM_BUDGET_INR (₹50 unless set).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RATE, decode, farAway, lay, underlay, wav } from './audio.js';
import { RUNS } from './ledger.js';
import { cast } from './synth.js';
import { hasVoiceprints, turnsOf } from '../src/voiceprint.js';
import { recognise } from '../public/voiceprints.js';

const DIR = path.join(RUNS, 'sarvam');
const LEDGER = path.join(DIR, 'ledger.jsonl');
const LIMIT_INR = Number(process.env.SARVAM_BUDGET_INR || 50);
const API = 'https://api.sarvam.ai';

// Sarvam's published prices, pay as you go, before GST, read on 12 Dec 2026 at
// https://docs.sarvam.ai/api/getting-started/pricing (also https://www.sarvam.ai/api-pricing):
// text to speech with Bulbul v4 Flash is ₹2 per 1,000 characters, and speech to text is
// ₹0.49 a minute, billed by the second. A clip is counted up to the next whole second.
const TTS_INR_PER_1000_CHARS = 2;
const STT_INR_PER_MINUTE = 0.49;
export const ttsRupees = (text) => ([...text].length * TTS_INR_PER_1000_CHARS) / 1000;
export const sttRupees = (seconds) => (Math.ceil(seconds) * STT_INR_PER_MINUTE) / 60;

export class OverBudget extends Error {}

// Whether a call costing `next` rupees may go out when `spent` is already gone.
export const withinBudget = (spent, next, limit) => spent + next <= limit;

export function spent(file = LEDGER, household) {
  if (!fs.existsSync(file)) return 0;
  let total = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const entry = JSON.parse(line);
    if (!household || entry.household === household) total += entry.inr;
  }
  return total;
}

let inFlight = 0; // rupees of calls sent and not yet written down, so calls side by side cannot overshoot

// One paid call. The budget is checked before every attempt, and only an answered call is
// written down: a refused one is not charged.
async function sarvam(route, init, rupees, entry) {
  for (let attempt = 0; ; attempt += 1) {
    const before = spent() + inFlight;
    if (!withinBudget(before, rupees, LIMIT_INR)) {
      throw new OverBudget(`stopped before a ₹${rupees.toFixed(3)} call: ₹${before.toFixed(2)} of the ₹${LIMIT_INR} limit is spent`);
    }
    inFlight += rupees;
    let reply;
    let data;
    try {
      reply = await fetch(`${API}${route}`, { ...init, headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, ...init.headers }, signal: AbortSignal.timeout(60000) });
      data = await reply.json().catch(() => ({}));
      if (reply.ok) {
        fs.appendFileSync(LEDGER, `${JSON.stringify({ t: new Date().toISOString(), ...entry, inr: Number(rupees.toFixed(5)) })}\n`);
        return data;
      }
    } finally {
      inFlight -= rupees;
    }
    if ((reply.status === 429 || reply.status >= 500) && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`Sarvam ${route} answered ${reply.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
}

// Runs `work` on every item, a few at a time, and gives the results in order.
async function fewAtOnce(items, many, work) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(many, items.length) }, worker));
  return out;
}

const sha1 = (...parts) => parts.reduce((hash, part) => hash.update(part), crypto.createHash('sha1')).digest('hex');

// ---- Voicing ----

// Sarvam's voices as cast() in synth.js takes them. Whether a voice is a man's or a
// woman's is from Sarvam's voices page (its male and female lists); the age band follows
// the voice's own description there ("Rich & Mature" is old, "Youthful & Energetic" young).
const POOL = [
  { id: 'simran_hi_conversation', gender: 'female', age: 'old' },
  { id: 'roopa_hi_conversational', gender: 'female', age: 'old' },
  { id: 'kavya_hi_conversational', gender: 'female', age: 'middle_aged' },
  { id: 'ishita_hi_social', gender: 'female', age: 'middle_aged' },
  { id: 'tanya_hi_narration', gender: 'female', age: 'middle_aged' },
  { id: 'ritu_hi_conversation', gender: 'female', age: 'young' },
  { id: 'shreya_hi_conversational', gender: 'female', age: 'young' },
  { id: 'suhani_hi_social', gender: 'female', age: 'young' },
  { id: 'shruti_hi_edtech', gender: 'female', age: 'young' },
  { id: 'ratan_hi_customer_expressive', gender: 'male', age: 'old' },
  { id: 'ashutosh_hi_conversational', gender: 'male', age: 'old' },
  { id: 'rahul_hi_conversational', gender: 'male', age: 'middle_aged' },
  { id: 'sumit_hi_conversational', gender: 'male', age: 'middle_aged' },
  { id: 'amit_hi_conversational', gender: 'male', age: 'middle_aged' },
  { id: 'kabir_hi_conversational', gender: 'male', age: 'middle_aged' },
  { id: 'mani_hi_conversational', gender: 'male', age: 'middle_aged' },
  { id: 'shubh_hi_customer', gender: 'male', age: 'middle_aged' },
  { id: 'manan_hi_conversational', gender: 'male', age: 'young' },
  { id: 'aayan_hi_conversational', gender: 'male', age: 'young' },
  { id: 'mohit_hi_conversational', gender: 'male', age: 'young' },
  { id: 'tarun_hi_conversational', gender: 'male', age: 'young' },
  { id: 'rehan_hi_social', gender: 'male', age: 'young' },
  { id: 'aditya_hi_conversational', gender: 'male', age: 'young' },
];
const CHILD_AGE = 13;
const CHILD_PITCH = 0.15; // Sarvam has no children's voices, so a young voice is raised a little

// A voice for each speaker: { id, pitch }.
function voicesFor(home, random) {
  const ids = cast(home, POOL, random);
  const pitch = (speaker) => (home.people.find((p) => p.name === speaker)?.age < CHILD_AGE ? CHILD_PITCH : 0);
  return Object.fromEntries(Object.entries(ids).map(([speaker, id]) => [speaker, { id, pitch: pitch(speaker) }]));
}

// The language Sarvam is told a line is in, from the letters it is written in. Hindi
// with English words in it is Hindi: Bulbul reads such mixed lines as they are.
export function languageOf(text) {
  if (/[਀-੿]/.test(text)) return 'pa-IN';
  if (/[ऀ-ॿ]/.test(text)) return 'hi-IN';
  return /[A-Za-z]/.test(text) ? 'en-IN' : 'hi-IN';
}

// One line in one voice, as 16 kHz samples. Kept, so a second run costs nothing.
export async function speak(voice, text, household) {
  const language = languageOf(text);
  const body = { text, language_code: language, model: 'bulbul:v4-flash', speaker: voice.id, pitch: voice.pitch || 0, speech_sample_rate: RATE, output_audio_codec: 'wav' };
  const file = path.join(DIR, 'cache', 'tts', `${sha1(JSON.stringify(body))}.wav`);
  if (!fs.existsSync(file)) {
    const data = await sarvam('/text-to-speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      ttsRupees(text), { what: 'tts', household, chars: [...text].length, speaker: voice.id, language });
    if (data.audios?.length !== 1) throw new Error(`Sarvam sent ${data.audios?.length} pieces of audio for one line`);
    fs.writeFileSync(file, Buffer.from(data.audios[0], 'base64'));
  }
  return decode(fs.readFileSync(file));
}

// The lab's noise beds came from ElevenLabs and were not kept, so two are made here, once,
// and shared by every household. The home bed has no voices in it and is made on this
// machine by ffmpeg: a ceiling fan's hum, traffic outside rising and falling, a pressure
// cooker that hisses and then whistles every 20 seconds, and a pan clattering now and then.
const HOME_BED = (seconds) => [
  `anoisesrc=color=brown:sample_rate=${RATE}:duration=${seconds}:amplitude=0.6:seed=7,lowpass=f=250[fan]`,
  `anoisesrc=color=pink:sample_rate=${RATE}:duration=${seconds}:amplitude=0.3:seed=8,lowpass=f=900,tremolo=f=0.15:d=0.7[traffic]`,
  `anoisesrc=color=white:sample_rate=${RATE}:duration=${seconds}:amplitude=0.25:seed=9,highpass=f=2500,volume='between(mod(t\\,20)\\,8\\,12)':eval=frame[hiss]`,
  `sine=frequency=1900:sample_rate=${RATE}:duration=${seconds},volume='0.1*between(mod(t\\,20)\\,12\\,13.5)':eval=frame[whistle]`,
  `aevalsrc='0.4*sin(2*PI*3100*t)*exp(-25*mod(t\\,3.3))*lt(mod(t\\,9.9)\\,0.4)':s=${RATE}:d=${seconds}[clatter]`,
  '[fan][traffic][hiss][whistle][clatter]amix=inputs=5:normalize=0',
].join(';');

async function homeBed() {
  const file = path.join(DIR, 'cache', 'home-bed.wav');
  if (!fs.existsSync(file)) {
    const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-filter_complex', HOME_BED(40), '-f', 'f32le', '-ac', '1', '-ar', String(RATE), 'pipe:1'], { maxBuffer: 1 << 30 });
    if (run.status !== 0) throw new Error(`ffmpeg could not make the home noise: ${run.stderr}`);
    fs.writeFileSync(file, wav(new Float32Array(run.stdout.buffer.slice(run.stdout.byteOffset, run.stdout.byteOffset + run.stdout.byteLength))));
  }
  return decode(fs.readFileSync(file));
}

// The other is a harder case: a Hindi news bulletin on the TV (Sarvam's news voice) over
// a ceiling fan's hum (brown noise). Sarvam writes the TV's words down too.
const NEWS = 'नमस्कार, आप देख रहे हैं शाम की खबरें। आज राजधानी में मौसम साफ रहा, लेकिन कल से कई इलाकों में बारिश की संभावना है। मंडी में गेहूं और सरसों के भाव थोड़े बढ़े हैं। खेल की खबरों में, राज्य की टीम ने फाइनल में जगह बना ली है। बने रहिए हमारे साथ।';

async function tvBed() {
  const file = path.join(DIR, 'cache', 'tv-bed.wav');
  if (!fs.existsSync(file)) {
    const tv = await speak({ id: 'anand_hi_news' }, NEWS, 'bed');
    const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `anoisesrc=color=brown:sample_rate=${RATE}:duration=${(tv.length / RATE + 1).toFixed(2)}:seed=7`, '-f', 's16le', '-ac', '1', '-ar', String(RATE), 'pipe:1'], { maxBuffer: 1 << 30 });
    if (run.status !== 0) throw new Error(`ffmpeg could not make the fan: ${run.stderr}`);
    const pcm = new Int16Array(run.stdout.buffer, run.stdout.byteOffset, run.stdout.byteLength >> 1);
    const padded = new Float32Array(tv.length + RATE); // a second of fan alone before the bulletin starts again
    padded.set(tv);
    fs.writeFileSync(file, wav(underlay(padded, Float32Array.from(pcm, (x) => x / 32768), 6)));
  }
  return decode(fs.readFileSync(file));
}

// The versions of a visit's audio, each made from the clean one. Home and far are as in
// synth.js: the noise 12 and 5 dB under the speech, and far also as a phone across the room.
// tv and tv-far are the same with the TV bulletin as the noise.
const VERSIONS = {
  clean: async (samples) => samples,
  home: async (samples) => underlay(samples, await homeBed(), 12),
  far: async (samples) => farAway(underlay(samples, await homeBed(), 5)),
  tv: async (samples) => underlay(samples, await tvBed(), 12),
  'tv-far': async (samples) => farAway(underlay(samples, await tvBed(), 5)),
};

// Writes a WAV file for each version asked for into `dir`, laid out the way synthesize()
// in synth.js does, and gives the true timeline.
async function build(home, voices, dir, random, versions) {
  const said = await fewAtOnce(home.lines, 4, (l) => speak(voices[l.speaker] || voices.enumerator, l.text, home.id));
  const lines = home.lines.map((l, i) => ({ speaker: l.speaker, overlap: l.overlap, samples: l.speaker === 'TV' ? said[i].map((v) => v * 0.35) : said[i] }));
  const { samples, timeline } = lay(lines, random);
  for (const version of versions) fs.writeFileSync(path.join(dir, `${version}.wav`), wav(await VERSIONS[version](samples)));
  return timeline;
}

// ---- Hearing, as the app does ----

// The app's recorder (listenWithSarvam in public/app.js) run over a recording. Every
// tenth of a second it reads the sound level over the last 2,048 samples of a 48 kHz
// microphone, and cuts the clip after a pause once it is long enough, or at 25 seconds.
// The very first clip waits for a longer pause, as it should hold just the introduction.
// A clip in which nobody spoke is dropped. Gives [{ start, end }] in seconds.
const TICK_MS = 100;
const WINDOW = 2048 / 48000;
const LOUD = 0.02;
const MIN_CLIP_MS = 2500;
const PAUSE_MS = 500;
const INTRO_PAUSE_MS = 1000;
const MAX_CLIP_MS = 25000;

export function cutClips(samples, rate = RATE) {
  const tick = Math.round((TICK_MS / 1000) * rate);
  const window = Math.round(WINDOW * rate);
  const clips = [];
  let start = 0;
  let spoke = false;
  let quietFor = 0;
  let first = true;
  for (let at = tick; at <= samples.length; at += tick) {
    let sum = 0;
    for (let i = Math.max(0, at - window); i < at; i += 1) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / window) > LOUD) {
      spoke = true;
      quietFor = 0;
    } else {
      quietFor += TICK_MS;
    }
    const age = Math.round(((at - start) / rate) * 1000);
    const atPause = spoke && age >= MIN_CLIP_MS && quietFor >= (first ? INTRO_PAUSE_MS : PAUSE_MS);
    if (atPause || (!spoke && age >= MIN_CLIP_MS) || age >= MAX_CLIP_MS) {
      if (spoke) {
        clips.push({ start: start / rate, end: at / rate });
        first = false;
      }
      start = at;
      spoke = false;
    }
  }
  if (spoke) clips.push({ start: start / rate, end: samples.length / rate }); // the visit ends: the last clip is kept
  return clips;
}

// Turns by the same voice that follow one another are sent as one (byVoiceprint in public/app.js).
export function joinTurns(turns, voices) {
  const out = [];
  turns.forEach((turn, i) => {
    const last = out.at(-1);
    if (last && last.voice === voices[i]) last.end = turn.end;
    else out.push({ start: turn.start, end: turn.end, voice: voices[i] });
  });
  return out;
}

const PAD = 0.15;  // as PAD_SECONDS in public/app.js
const SHORT = 3;   // as SHORT_SECONDS in public/app.js

// One clip to Sarvam, with the settings server.js sends for /api/transcribe. Kept.
export async function transcribe(samples, language, household, version) {
  const body = wav(samples);
  const file = path.join(DIR, household, 'heard', `${sha1(language, body)}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const form = new FormData();
  form.append('file', new Blob([body], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  form.append('language_code', language);
  const seconds = samples.length / RATE;
  const data = await sarvam('/speech-to-text', { method: 'POST', body: form }, sttRupees(seconds), { what: 'stt', household, version, seconds: Number(seconds.toFixed(2)) });
  const heard = { transcript: data.transcript || '', language: data.language_code || null };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(heard));
  return heard;
}

// A whole recording heard as the app hears it, as pieces [{ start, end, text }]. With
// the voice models on this server, each clip is cut into turns and each person keeps one
// voice for the visit; a short turn is sent with the language its voice spoke before,
// learned only from earlier clips, since the app fixes every hint before any reply comes.
// Without the models, each whole clip is sent, as the app then does.
async function hear(samples, clips, household, version) {
  const known = [];
  const pieces = [];
  for (const clip of clips) {
    const sound = samples.subarray(Math.round(clip.start * RATE), Math.round(clip.end * RATE));
    if (!hasVoiceprints()) {
      pieces.push({ ...clip, text: (await transcribe(sound, 'unknown', household, version)).transcript });
      continue;
    }
    const cut = turnsOf(wav(sound));
    const asks = joinTurns(cut, cut.map((turn) => recognise(known, turn))).map((turn) => {
      const voice = known[turn.voice];
      const short = turn.end - turn.start < SHORT;
      return { turn, voice, short, language: (short && voice?.language) || 'unknown' };
    });
    const replies = await fewAtOnce(asks, 4, ({ turn, language }) => transcribe(
      sound.subarray(Math.max(0, Math.round((turn.start - PAD) * RATE)), Math.min(sound.length, Math.round((turn.end + PAD) * RATE))), language, household, version));
    asks.forEach(({ turn, voice, short }, i) => {
      if (voice && !short && replies[i].language) voice.language = replies[i].language;
      pieces.push({ start: Number((clip.start + turn.start).toFixed(2)), end: Number((clip.start + turn.end).toFixed(2)), text: replies[i].transcript });
    });
  }
  return pieces;
}

// ---- Scoring ----

// Numbers said as words, after the spelling steps in spell(): Hindi 0 to 99 (each its own
// word, with its common spellings) and English 0 to 19 and the tens.
const HINDI_NUMBERS = [
  'शून्य जीरो', 'एक', 'दो', 'तीन', 'चार', 'पांच', 'छह छः छे', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह पन्द्रह', 'सोलह', 'सत्रह', 'अठारह अट्ठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस सताईस', 'अट्ठाईस अठाईस', 'उनतीस उन्तीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस तेंतीस', 'चौंतीस चौतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस उन्तालीस',
  'चालीस', 'इकतालीस', 'बयालीस बियालीस', 'तैंतालीस तेंतालीस', 'चवालीस चौवालीस', 'पैंतालीस', 'छियालीस छयालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन तिरेपन', 'चौवन चौव्वन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ तिरेसठ', 'चौंसठ चौसठ', 'पैंसठ', 'छियासठ', 'सड़सठ सरसठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर पिचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी उनासी',
  'अस्सी', 'इक्यासी', 'बयासी बियासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे पंचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];
const ENGLISH_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

// The spelling steps, the same for the script and for what was heard: lower case;
// Devanagari and Gurmukhi digits as 0-9; the nukta dropped and the chandrabindu written as an anusvara
// (ज़रूर = जरूर, हूँ = हूं) and a halant ending a word dropped (सन् = सन), since both
// spellings are common for one word; and every mark that is not a letter or digit (full
// stops, dandas, commas, hyphens) taken out.
const spell = (text) => String(text).normalize('NFC').toLowerCase()
  .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
  .replace(/[੦-੯]/g, (d) => String(d.charCodeAt(0) - 0xA66))
  .replace(/[\u093C\u0A3C]/g, '')
  .replace(/\u0901/g, '\u0902')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
  .replace(/\u094D( |$)/g, '$1')
  .trim();

const NUMBERS = new Map([
  ...HINDI_NUMBERS.flatMap((spellings, n) => spellings.split(' ').map((word) => [spell(word), n])),
  ...ENGLISH_NUMBERS.map((word, n) => [word, n]),
  ...Object.entries(TENS),
]);

// The words compared, each { word, digit }. Every number becomes its digits one by one,
// whether written in digits or said as words, so "98765 01234", "9876501234" and
// "नौ आठ सात छह पांच शून्य एक दो तीन चार" compare equal, and so do "बावन", "52" and
// "fifty two". `digit` is true for a digit written as one or said as a single-digit
// word: the way a phone or Aadhaar number is given.
function words(text) {
  const out = [];
  const said = spell(text).split(' ').filter(Boolean);
  for (let i = 0; i < said.length; i += 1) {
    let n = NUMBERS.get(said[i]);
    if (n === undefined) {
      for (const part of said[i].match(/[0-9]+|[^0-9]+/g)) {
        if (/[0-9]/.test(part)) out.push(...[...part].map((d) => ({ word: d, digit: true })));
        else out.push({ word: part, digit: false });
      }
      continue;
    }
    const unit = NUMBERS.get(said[i + 1]);
    if (TENS[said[i]] && unit >= 1 && unit <= 9 && ENGLISH_NUMBERS[unit] === said[i + 1]) {
      n += unit; // "twenty four"
      i += 1;
    }
    out.push(...[...String(n)].map((d) => ({ word: d, digit: n < 10 })));
  }
  return out;
}

export const normalise = (text) => words(text).map((w) => w.word);

// For each word of normalise(text), whether it is a digit of a long number: four or more
// digits given one by one, such as a phone, Aadhaar or PIN number (not "पचास-पचपन").
export function longNumbers(text) {
  const said = words(text);
  const long = new Array(said.length).fill(false);
  for (let i = 0; i < said.length;) {
    let j = i;
    while (j < said.length && said[j].digit) j += 1;
    if (j - i >= 4) long.fill(true, i, j);
    i = Math.max(j, i + 1);
  }
  return long;
}

// A word's consonants in rough Latin letters, to tell the same word written in the other
// script from a different word: अंकित and ankit both give "nkt", स्कूल and school "skl",
// नंबर and number "nmbr". Vowels, h and y are left out, as the two scripts spell them too
// differently, and a doubled letter counts once. Only Devanagari and Latin are read.
const DEVANAGARI = {
  क: 'k', ख: 'k', ग: 'g', घ: 'g', ङ: 'n', च: 'k', छ: 'k', ज: 'j', झ: 'j', ञ: 'n', ट: 't', ठ: 't', ड: 'd', ढ: 'd', ण: 'n',
  त: 't', थ: 't', द: 'd', ध: 'd', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'b', म: 'm', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 's', ष: 's', स: 's',
};
function consonants(word) {
  const rough = /^[a-z]+$/.test(word)
    ? word.replace(/ph/g, 'f').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/w/g, 'v').replace(/z/g, 'j')
    : /^[\u0900-\u097F]+$/.test(word) ? [...word].map((ch, i, all) => (ch === 'ं' ? ('पफबभम'.includes(all[i + 1]) ? 'm' : 'n') : DEVANAGARI[ch] || '')).join('') : '';
  return rough.replace(/[^bdfgjklmnprstv]/g, '').replace(/(.)\1+/g, '$1');
}

// Whether two words are the same word, one in Latin letters and one in Devanagari.
export function onlyScript(a, b) {
  const scripts = [a, b].map((w) => (/^[a-z]+$/.test(w) ? 'latin' : 'other')).sort().join();
  return scripts === 'latin,other' && consonants(a) !== '' && consonants(a) === consonants(b);
}

// Word errors: the fewest words to swap, drop or add to turn what was heard into what was
// said. `heard` says, for each word said, whether it was heard as that same word.
// `onlyScript` counts the swaps that are the same word in the other script (Rajesh for
// राजेश): heard right, written differently.
export function wordErrors(said, got) {
  const rows = said.length + 1;
  const cols = got.length + 1;
  const d = new Int32Array(rows * cols);
  for (let j = 0; j < cols; j += 1) d[j] = j;
  for (let i = 1; i < rows; i += 1) {
    d[i * cols] = i;
    for (let j = 1; j < cols; j += 1) {
      d[i * cols + j] = Math.min(d[(i - 1) * cols + j - 1] + (said[i - 1] === got[j - 1] ? 0 : 1), d[(i - 1) * cols + j] + 1, d[i * cols + j - 1] + 1);
    }
  }
  const heard = new Array(said.length).fill(false);
  let swapped = 0;
  let script = 0;
  let dropped = 0;
  let added = 0;
  let i = said.length;
  let j = got.length;
  while (i > 0 || j > 0) {
    const same = i > 0 && j > 0 && said[i - 1] === got[j - 1];
    if (i > 0 && j > 0 && d[i * cols + j] === d[(i - 1) * cols + j - 1] + (same ? 0 : 1)) {
      if (same) heard[i - 1] = true;
      else swapped += 1;
      if (!same && onlyScript(said[i - 1], got[j - 1])) script += 1;
      i -= 1;
      j -= 1;
    } else if (i > 0 && d[i * cols + j] === d[(i - 1) * cols + j] + 1) {
      dropped += 1;
      i -= 1;
    } else {
      added += 1;
      j -= 1;
    }
  }
  return { words: said.length, errors: d[rows * cols - 1], swapped, onlyScript: script, dropped, added, heard };
}

// What was heard against what was said. `wordsRight` is 1 minus the word error rate.
// `saidHeard` is the share of words said that were heard as said: unlike `wordsRight`, it
// is not lowered by words added from elsewhere, such as a TV in the room. `otherLetters`
// counts words heard in letters that are neither Devanagari nor Latin, as when Sarvam
// takes a Haryanvi line for Gujarati and writes it in Gujarati letters.
export function score(script, transcript) {
  const long = longNumbers(script);
  const got = normalise(transcript);
  const { heard, ...errors } = wordErrors(normalise(script), got);
  const share = (x) => Number(x.toFixed(4));
  return {
    ...errors,
    wordsRight: share(1 - errors.errors / errors.words),
    wordsHeard: heard.filter(Boolean).length,
    otherLetters: got.filter((w) => /\p{L}/u.test(w) && !/[a-z\u0900-\u097F]/.test(w)).length,
    saidHeard: share(heard.filter(Boolean).length / errors.words),
    digits: { right: long.filter((x, i) => x && heard[i]).length, total: long.filter(Boolean).length },
  };
}

// ---- The run ----

// As in run.js, so a household gets the same voices and timing on every run.
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Voices, builds and hears one household, and adds its scores to its score.json (the
// versions heard on earlier runs are kept).
async function household(id, from, versions) {
  const started = Date.now();
  const home = { id, ...JSON.parse(fs.readFileSync(path.join(from, id, 'household.json'), 'utf8')) };
  const dir = path.join(DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const random = seeded(Number(id.replace(/\D/g, '')) * 7919);
  const voices = voicesFor(home, random);
  fs.writeFileSync(path.join(dir, 'voices.json'), JSON.stringify(voices, null, 1));
  const timeline = await build(home, voices, dir, random, versions);
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(timeline));
  const script = home.lines.map((l) => l.text).join(' ');
  const file = path.join(dir, 'score.json');
  const result = { versions: {}, ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}), id, audioSeconds: timeline.at(-1).end, voiceprints: hasVoiceprints() };
  for (const version of versions) {
    const samples = decode(fs.readFileSync(path.join(dir, `${version}.wav`)));
    const clips = cutClips(samples);
    const pieces = await hear(samples, clips, id, version);
    fs.writeFileSync(path.join(dir, `heard-${version}.json`), JSON.stringify(pieces, null, 1));
    result.versions[version] = { ...score(script, pieces.map((p) => p.text).join(' ')), clips: clips.length, pieces: pieces.length };
  }
  result.rupees = Number(spent(LEDGER, id).toFixed(2));
  result.minutes = Number(((Date.now() - started) / 60000).toFixed(1));
  fs.writeFileSync(file, JSON.stringify(result, null, 1));
  return result;
}

// A 95% interval for `measure`, from resampling whole households: the words of one visit
// are not independent of each other (one voice that is hard to hear spoils many).
export function interval(homes, measure, random = Math.random) {
  const values = [];
  for (let b = 0; b < 1000; b += 1) {
    const v = measure(Array.from({ length: homes.length }, () => homes[Math.floor(random() * homes.length)]));
    if (Number.isFinite(v)) values.push(v);
  }
  values.sort((a, b) => a - b);
  return [values[Math.floor(values.length * 0.025)], values[Math.floor(values.length * 0.975)]];
}

const sum = (rows, of) => rows.reduce((n, r) => n + of(r), 0);
const MEASURES = {
  'ID and phone digits heard right': (rows) => sum(rows, (r) => r.digits.right) / sum(rows, (r) => r.digits.total),
  'Words heard right (1 minus word error rate)': (rows) => 1 - sum(rows, (r) => r.errors) / sum(rows, (r) => r.words),
  'Words said that were heard': (rows) => sum(rows, (r) => r.wordsHeard) / sum(rows, (r) => r.words),
  'Word errors that are only script': (rows) => sum(rows, (r) => r.onlyScript) / sum(rows, (r) => r.errors),
  'Words heard in letters other than Devanagari or Latin': (rows) => sum(rows, (r) => r.otherLetters) / sum(rows, (r) => r.words),
};

// The headline numbers for each version across households (each a score.json), every
// one counted over all words or digits together, with its interval.
export function summarise(homes, random) {
  const out = {};
  for (const version of Object.keys(VERSIONS)) {
    const rows = homes.map((h) => h.versions?.[version]).filter(Boolean);
    if (!rows.length) continue;
    out[version] = {
      households: rows.length,
      digits: { right: sum(rows, (r) => r.digits.right), total: sum(rows, (r) => r.digits.total) },
      ...Object.fromEntries(Object.entries(MEASURES).map(([name, measure]) => [name, { value: measure(rows), interval: interval(rows, measure, random) }])),
    };
  }
  return out;
}

// Writes runs/sarvam/summary.md from every household heard so far. Calls no API.
function report() {
  const homes = fs.readdirSync(DIR).filter((d) => fs.existsSync(path.join(DIR, d, 'score.json'))).sort()
    .map((d) => JSON.parse(fs.readFileSync(path.join(DIR, d, 'score.json'), 'utf8')));
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const lines = ['# How well Sarvam hears the lab households', '',
    `${homes.length} made-up households voiced by Sarvam's computer voices; ₹${spent().toFixed(2)} spent. These are word and digit scores, not sheet answers. Intervals are 95%, from resampling whole households.`, ''];
  for (const [version, s] of Object.entries(summarise(homes, seeded(1)))) {
    lines.push(`## ${version} (${s.households} households)`, '', `- ID and phone digits: ${s.digits.right} of ${s.digits.total} heard right`);
    for (const name of Object.keys(MEASURES)) lines.push(`- ${name}: ${pct(s[name].value)} (${pct(s[name].interval[0])} to ${pct(s[name].interval[1])})`);
    lines.push('');
  }
  lines.push('## Each household', '', '| household | version | words right | words said heard | digits | only script | ₹ |', '|---|---|---|---|---|---|---|');
  for (const h of homes) {
    for (const [version, r] of Object.entries(h.versions)) {
      lines.push(`| ${h.id} | ${version} | ${pct(r.wordsRight)} | ${pct(r.saidHeard)} | ${r.digits.right}/${r.digits.total} | ${r.onlyScript} of ${r.errors} | ${h.rupees} |`);
    }
  }
  fs.writeFileSync(path.join(DIR, 'summary.md'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name, otherwise) => {
    const at = args.indexOf(name);
    return at >= 0 ? args.splice(at, 2)[1] : otherwise;
  };
  const from = option('--from', path.join(RUNS, 'households'));
  const versions = option('--versions', 'clean,home').split(',');
  if (args[0] === 'summary') return report();
  const unknown = versions.filter((v) => !VERSIONS[v]);
  if (unknown.length) throw new Error(`Unknown version ${unknown.join(', ')}: choose from ${Object.keys(VERSIONS).join(', ')}`);
  if (!process.env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not set: run with node --env-file=.env');
  fs.mkdirSync(path.join(DIR, 'cache', 'tts'), { recursive: true });
  console.log(`Sarvam lab: ${args.join(', ')} | ${versions.join(', ')} | voiceprints ${hasVoiceprints() ? 'on' : 'off'} | ₹${spent().toFixed(2)} of ₹${LIMIT_INR} spent`);
  for (const id of args) {
    try {
      const r = await household(id, from, versions);
      const line = versions.map((v) => `${v} ${(r.versions[v].wordsRight * 100).toFixed(1)}% words right (${(r.versions[v].saidHeard * 100).toFixed(1)}% of words said heard), digits ${r.versions[v].digits.right}/${r.versions[v].digits.total}`).join(' | ');
      console.log(`${id}: ${r.audioSeconds.toFixed(0)} s of audio | ${line} | ₹${r.rupees} | ${r.minutes} min`);
    } catch (error) {
      if (error instanceof OverBudget) {
        console.log(`${id}: ${error.message}`);
        break;
      }
      console.log(`${id} failed, going on with the rest: ${error.message}`);
    }
  }
  console.log(`Spent so far: ₹${spent().toFixed(2)} of ₹${LIMIT_INR}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
