// Voices the Kannada demo visit (public/demo-kn.js) with Sarvam's text to speech, Bulbul:
// one mp3 per line in public/demo-audio-kn/, a different voice for each person. Run it by
// hand when a line changes:
//
//   node --env-file=.env scripts/voice-demo-kn.mjs          every line with no recording yet
//   node --env-file=.env scripts/voice-demo-kn.mjs 4 18     just these lines, replacing what is there
//   node scripts/voice-demo-kn.mjs --dry                    what would be said and what it would cost, with no call
//
// It costs money. Sarvam's published prices (sarvam.ai/api-pricing, 12 Dec 2026, pay as
// you go) are ₹2.00 per 1,000 characters for Bulbul v4 Flash and ₹3.00 for Bulbul v3.
// The whole visit is about 1,600 characters, under ₹4.
// It needs ffmpeg, which makes each recording a 64 kbps mp3 like the Hindi ones.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO } from '../public/demo-kn.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/demo-audio-kn');
const RUPEES_PER_1000 = { 'bulbul:v4-flash': 2, 'bulbul:v3': 3 };

// Bulbul v4 Flash has three Kannada voices, so the head of the house borrows a v3 voice
// that Sarvam recommends for Kannada. Kavya is at college and never speaks.
const VOICES = {
  Enumerator: { model: 'bulbul:v4-flash', speaker: 'chaitra_kn_conversation' },
  Shivakumar: { model: 'bulbul:v3', speaker: 'ratan' },
  Lakshmamma: { model: 'bulbul:v4-flash', speaker: 'suchitra_kn_narration' },
  Prashanth: { model: 'bulbul:v4-flash', speaker: 'chetan_kn_conversation' },
};

// `heard` writes numbers as digits, the way speech to text does, but the family says them
// in Kannada. Bulbul turns digits into words only when asked to (enable_preprocessing), and
// a mobile number is said one digit at a time, so every number is written out here in
// Kannada words, and so are the English letters people say one by one.
const SAY = {
  3: 'ಮೂರು', 20: 'ಇಪ್ಪತ್ತು', 31: 'ಮೂವತ್ತೊಂದು', 55: 'ಐವತ್ತೈದು', 61: 'ಅರವತ್ತೊಂದು', 62: 'ಅರವತ್ತೆರಡು', '7ನೇ': 'ಏಳನೇ',
  BMTC: 'ಬಿ ಎಂ ಟಿ ಸಿ', SSLC: 'ಎಸ್ ಎಸ್ ಎಲ್ ಸಿ', IT: 'ಐ ಟಿ', BE: 'ಬಿ ಇ', 'B.Com': 'ಬಿ ಕಾಂ',
};
const DIGITS = ['ಸೊನ್ನೆ', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು'];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${Object.keys(SAY).map(escape).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'gu');

function spoken(heard) {
  const text = heard
    .replace(/(\d{4,}) (?=\d{4,})/g, '$1, ') // a breath between the groups of a mobile number
    .replace(/\d{4,}/g, (run) => [...run].map((d) => DIGITS[d]).join(' ')) // said one digit at a time
    .replace(word, (w) => SAY[w]);
  if (/\d/.test(text)) throw new Error(`No Kannada words for a number in: ${heard}`);
  return text;
}

const file = (number) => path.join(OUT, `${String(number).padStart(2, '0')}.mp3`);
const voiceOf = (line) => VOICES[line.who === 'Enumerator' ? 'Enumerator' : line.name];

async function speak(text, { model, speaker }) {
  const reply = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language_code: 'kn-IN', model, speaker }),
  });
  if (!reply.ok) throw new Error(`Sarvam text to speech answered ${reply.status}: ${(await reply.text()).slice(0, 300)}`);
  const { audios } = await reply.json();
  return Buffer.concat(audios.map((audio) => Buffer.from(audio, 'base64'))); // a wav file
}

// Bulbul's own mp3 is 128 kbps, twice the size of the Hindi recordings, so the wav is encoded
// here. The v3 voice comes out about 5 dB quieter than the v4 ones, with sharp peaks that
// stop loudnorm alone from raising it, so it is gently compressed first. Every line is then
// brought to the loudness of the Hindi recordings (-16 LUFS).
const LEVEL = 'acompressor=threshold=-24dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-16:TP=-1.5:LRA=11';
function saveMp3(wav, to) {
  const done = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', 'pipe:0', '-af', LEVEL, '-ar', '22050', '-ac', '1', '-b:a', '64k', to], { input: wav });
  if (done.error || done.status !== 0) throw new Error(`ffmpeg could not make ${to}: ${done.error?.message || done.stderr}`);
}

const dry = process.argv.includes('--dry');
const asked = process.argv.slice(2).filter((arg) => /^\d+$/.test(arg)).map(Number);
const numbers = asked.length ? asked : DEMO.map((_, i) => i + 1).filter((n) => !fs.existsSync(file(n)));
const jobs = numbers.map((n) => ({ n, text: spoken(DEMO[n - 1].heard), voice: voiceOf(DEMO[n - 1]) }));
const cost = jobs.reduce((sum, job) => sum + ([...job.text].length / 1000) * RUPEES_PER_1000[job.voice.model], 0);
console.log(`${jobs.length} lines, ${jobs.reduce((sum, job) => sum + [...job.text].length, 0)} characters, about ₹${cost.toFixed(2)}`);

if (dry) {
  for (const job of jobs) console.log(`${job.n}\t${job.voice.speaker}\t${job.text}`);
} else {
  if (!process.env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not set');
  fs.mkdirSync(OUT, { recursive: true });
  for (const job of jobs) {
    saveMp3(await speak(job.text, job.voice), file(job.n));
    console.log(`${path.basename(file(job.n))}  ${job.voice.speaker}`);
  }
}
