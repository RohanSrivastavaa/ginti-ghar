// Voices the enumerator's lines in Try it (GUIDE_ASKS in public/app.js) with Sarvam's text to
// speech, Bulbul: one mp3 per line in public/ask-audio/, all in one man's voice. The words are
// read from app.js, so they are only written there. Run it by hand when a line changes:
//
//   node --env-file=.env scripts/voice-asks.mjs                 every line with no recording yet
//   node --env-file=.env scripts/voice-asks.mjs marriage thanks just these lines, replacing what is there
//   node scripts/voice-asks.mjs --dry                           what would be said and what it would cost, with no call
//
// It costs money. Sarvam's published price (sarvam.ai/api-pricing, 12 Dec 2026, pay as you go)
// is ₹2.00 per 1,000 characters for Bulbul v4 Flash. All seven lines are about 750 characters,
// under ₹2.
// It needs ffmpeg, which makes each recording a 64 kbps mp3 like the other recordings.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public');
const MODEL = 'bulbul:v4-flash';
const RUPEES_PER_1000 = 2;
// The enumerator introduces himself as Rahul Verma, and Sarvam has a Hindi man's voice by that name.
const SPEAKER = 'rahul_hi_conversational';

// GUIDE_ASKS is a plain list in app.js, which cannot be imported here: it needs a browser.
const source = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');
const list = source.match(/^const GUIDE_ASKS = (\[[\s\S]*?^\]);/m);
if (!list) throw new Error('GUIDE_ASKS was not found in public/app.js');
const ASKS = vm.runInNewContext(list[1]);

const nameOf = (ask) => path.basename(ask.file, '.mp3');
const file = (ask) => path.join(PUBLIC, ask.file);

async function speak(text) {
  const reply = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language_code: 'hi-IN', model: MODEL, speaker: SPEAKER }),
  });
  if (!reply.ok) throw new Error(`Sarvam text to speech answered ${reply.status}: ${(await reply.text()).slice(0, 300)}`);
  const { audios } = await reply.json();
  return Buffer.concat(audios.map((audio) => Buffer.from(audio, 'base64'))); // a wav file
}

// Brought to the loudness of the recordings made before (about -17 LUFS), at their rate and size.
const LEVEL = 'loudnorm=I=-17:TP=-1.5:LRA=11';
function saveMp3(wav, to) {
  const done = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', 'pipe:0', '-af', LEVEL, '-ar', '44100', '-ac', '1', '-b:a', '64k', to], { input: wav });
  if (done.error || done.status !== 0) throw new Error(`ffmpeg could not make ${to}: ${done.error?.message || done.stderr}`);
}

const dry = process.argv.includes('--dry');
const asked = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const unknown = asked.filter((name) => !ASKS.some((ask) => nameOf(ask) === name));
if (unknown.length) throw new Error(`No line in GUIDE_ASKS is called ${unknown.join(', ')}`);
const jobs = asked.length ? ASKS.filter((ask) => asked.includes(nameOf(ask))) : ASKS.filter((ask) => !fs.existsSync(file(ask)));
const characters = jobs.reduce((sum, ask) => sum + [...ask.words].length, 0);
console.log(`${jobs.length} lines, ${characters} characters, about ₹${((characters / 1000) * RUPEES_PER_1000).toFixed(2)}`);

if (dry) {
  for (const ask of jobs) console.log(`${nameOf(ask)}\t${[...ask.words].length}\t${ask.words}`);
} else {
  if (!process.env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not set');
  for (const ask of jobs) {
    saveMp3(await speak(ask.words), file(ask));
    console.log(`${ask.file}  ${[...ask.words].length} characters`);
  }
}
