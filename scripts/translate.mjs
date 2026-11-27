// Produces public/lang/<code>.json from the English text in public/i18n.js,
// using Sarvam's translation service. Run it by hand when the English changes:
//
//   node --env-file=.env scripts/translate.mjs          every language not yet done
//   node --env-file=.env scripts/translate.mjs bn ta    just these, replacing what is there
//
// Hindi and Punjabi were written by hand and are never overwritten here.
// The results are machine translations and have not been checked by native speakers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EN, ENGLISH_ONLY, LANGS } from '../public/i18n.js';

const KEY = process.env.SARVAM_API_KEY;
if (!KEY) throw new Error('SARVAM_API_KEY is not set');
const HAND_WRITTEN = ['hi', 'pa'];
const SPACING_MS = 1100;  // the basic plan allows 60 requests a minute
const BATCH_CHARS = 1400; // well under the service's 2,000 character limit
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/lang');

// Short labels translate badly out of context ("Sheet" becomes a bed sheet),
// so these go to the translator in a clearer form.
const CLEARER = {
  s1t: 'Conversation', tabTalk: 'Conversation',
  s2t: 'Still to ask', tabAsk: 'Still to ask',
  s3t: 'Form', tabSheet: 'Form',
  sheetTitle: 'Form of the household',
  shareTitle: 'Form of this household',
  toSheet: 'Check the form',
  remove: 'Remove from the form',
  removeConfirm: 'Remove {name} from the form?',
  filling: 'Filling the form…',
  left: '{n} remaining',
  filled: '{a} of {b} filled in',
  add: 'Add',
  family: 'Family',
  hide: 'Tap to hide this message.',
  'f.sex': 'Gender',
  'f.caste': 'Caste',
  'f.industry': 'Industry or trade of work',
  'f.worker_class': 'Employee, self-employed or employer',
  'f.last_residence': 'Previous place of residence',
  'f.last_residence_type': 'Previous place was village or town',
  noted: 'Name of the enumerator recorded: {name}. Now talk with the family.',
  justNoted: 'Just recorded',
  's.1': 'Identity',
  's.13': 'Ability and education',
  's.26': 'Residence and migration',
  's.34': 'Other details',
};

// "PIN" comes back garbled in several languages, so it is left in English.
const keys = Object.keys(EN).filter((key) => !ENGLISH_ONLY.includes(key) && key !== 'loginPin');
// Blanks like {name} go through as {0}, {1}, which the translator leaves alone.
const blanksOf = (text) => [...new Set(text.match(/\{\w+\}/g) || [])];
const hide = (text) => blanksOf(text).reduce((out, blank, i) => out.replaceAll(blank, `{${i}}`), text);
const show = (text, original) => blanksOf(original).reduce((out, blank, i) => out.replaceAll(`{${i}}`, blank), text);
const source = (key) => CLEARER[key] || EN[key];

let lastCall = 0;
let requests = 0;
async function translate(input, target) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const wait = lastCall + SPACING_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCall = Date.now();
    requests += 1;
    const reply = await fetch('https://api.sarvam.ai/translate', {
      method: 'POST',
      headers: { 'api-subscription-key': KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ input, source_language_code: 'en-IN', target_language_code: `${target}-IN`, model: 'sarvam-translate:v1', mode: 'formal', numerals_format: 'international' }),
    });
    if (reply.ok) return (await reply.json()).translated_text || '';
    if (reply.status !== 429 && reply.status < 500) throw new Error(`Sarvam translate answered ${reply.status}: ${(await reply.text()).slice(0, 200)}`);
    await new Promise((resolve) => setTimeout(resolve, 5000 * (attempt + 1)));
  }
  throw new Error('Sarvam translate kept failing');
}

const good = (key, text) => Boolean(text) && blanksOf(source(key)).every((blank) => text.includes(blank));

async function build(code) {
  const out = {};
  const alone = []; // keys that have to be translated one at a time
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const lines = (await translate(batch.map((key) => hide(source(key))).join('\n'), code)).split('\n').map((line) => line.trim()).filter(Boolean);
    batch.forEach((key, i) => {
      const text = lines.length === batch.length ? show(lines[i], source(key)) : '';
      if (good(key, text)) out[key] = text;
      else alone.push(key);
    });
    batch = [];
  };
  for (const key of keys) {
    if (batch.reduce((sum, k) => sum + source(k).length + 1, 0) + source(key).length > BATCH_CHARS) await flush();
    batch.push(key);
  }
  await flush();
  const dropped = [];
  for (const key of alone) {
    const text = show((await translate(hide(source(key)), code)).trim(), source(key));
    if (good(key, text)) out[key] = text;
    else dropped.push(key); // the app shows English for these
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${code}.json`), `${JSON.stringify(Object.fromEntries(keys.filter((key) => out[key]).map((key) => [key, out[key]])), null, 1)}\n`);
  console.log(`${code}: ${Object.keys(out).length} of ${keys.length} lines, ${alone.length} redone singly, ${dropped.length} left in English${dropped.length ? ` (${dropped.join(', ')})` : ''}`);
}

const asked = process.argv.slice(2);
const todo = LANGS.map(([code]) => code).filter((code) => code !== 'en' && !HAND_WRITTEN.includes(code))
  .filter((code) => (asked.length ? asked.includes(code) : !fs.existsSync(path.join(outDir, `${code}.json`))));
for (const code of todo) await build(code);
console.log(`done: ${todo.length} languages, ${requests} requests, about ${keys.reduce((sum, key) => sum + source(key).length, 0) * todo.length} characters sent`);
