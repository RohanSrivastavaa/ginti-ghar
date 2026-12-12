// Plays a transcript through the app's own extraction code (src/extract.js) the way the
// app does in a visit: a few turns at a time, with the sheet so far and the last 700
// characters of conversation, applying each reply with the app's own applyUpdates.
import { extractChanges } from '../src/extract.js';
import { applyUpdates } from '../public/schema.js';

const CONTEXT_CHARS = 700; // as in public/app.js
const TURNS_PER_STRETCH = 3;
const CHARS_PER_STRETCH = 320;

export function stretches(turns) {
  const out = [];
  let batch = [];
  for (const t of turns) {
    batch.push(t);
    const chars = batch.reduce((n, b) => n + b.text.length, 0);
    if (batch.length >= TURNS_PER_STRETCH || chars >= CHARS_PER_STRETCH) { out.push(batch); batch = []; }
  }
  if (batch.length) out.push(batch);
  return out;
}

export async function replay(turns, extract = extractChanges) {
  let persons = [];
  let read = '';
  let enumerator = '';
  const calls = [];
  for (const batch of stretches(turns)) {
    const utterance = batch.map((t) => (t.voice ? `[${t.voice}] ${t.text}` : t.text)).join(' ');
    const started = Date.now();
    const data = await extract({ persons, context: read.slice(-CONTEXT_CHARS), utterance, enumerator, labels: batch.some((t) => t.voice) ? 'visit' : 'stretch', show: '' });
    calls.push({ seconds: (Date.now() - started) / 1000, updates: data.updates.length });
    persons = applyUpdates(persons, data.updates, data.remove_ids).persons;
    read += ` ${utterance}`;
    if (data.enumerator_name) enumerator = data.enumerator_name;
  }
  return { persons, enumerator, calls };
}
