// Writes runs/summary.md from runs/results.jsonl: the headline numbers for each version of
// the audio, with 95% intervals from resampling whole households (one misheard name spoils
// several answers at once, so answers are not independent).
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, byPart, spent, LIMIT_USD } from './ledger.js';

const pct = (x) => (x == null ? '–' : `${(100 * x).toFixed(1)}%`);

function interval(rowsByHome, measure, random = Math.random) {
  const homes = [...rowsByHome.values()];
  if (homes.length < 3) return '';
  const values = [];
  for (let b = 0; b < 1000; b += 1) {
    const sample = Array.from({ length: homes.length }, () => homes[Math.floor(random() * homes.length)]);
    const v = measure(sample);
    if (v != null) values.push(v);
  }
  values.sort((a, b) => a - b);
  return ` (${pct(values[Math.floor(values.length * 0.025)])}–${pct(values[Math.floor(values.length * 0.975)])})`;
}

const sum = (list, key) => list.reduce((n, r) => n + (r[key] || 0), 0);
const coverage = (list) => (sum(list, 'keyed') ? sum(list, 'filled') / sum(list, 'keyed') : null);
const accuracy = (list) => { const f = sum(list, 'filled'); return f ? (f - sum(list, 'silentErrors') - sum(list, 'caught')) / f : null; };
const silent = (list) => { const g = sum(list, 'filled') - sum(list, 'caught') - sum(list, 'redButRight'); return g ? sum(list, 'silentErrors') / g : null; };

export async function summarize() {
  const file = path.join(RUNS, 'results.jsonl');
  if (!fs.existsSync(file)) return;
  const results = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const arms = [...new Set(results.map((r) => r.arm))];
  const lines = [`# Lab results`, '', `${new Set(results.map((r) => r.id)).size} households. Claude spent $${spent().toFixed(2)} of $${LIMIT_USD} (${Object.entries(byPart()).map(([k, v]) => `${k} $${v.toFixed(2)}`).join(', ')}).`, ''];
  lines.push('Per version of what the app heard. Coverage = answers in the key that the app filled. Accuracy = filled answers that are right. Silent errors = wrong answers shown green, out of all green answers. Intervals resample whole households.', '');
  for (const arm of arms) {
    const list = results.filter((r) => r.arm === arm);
    const byHome = new Map(list.map((r) => [r.id, [r]]));
    const per = (fn) => (homes) => fn(homes.flat());
    const speaker = list.filter((r) => r.speakerAccuracy != null);
    lines.push(`## ${arm} (${list.length} households)`);
    lines.push(`- Coverage ${pct(coverage(list))}${interval(byHome, per(coverage))}`);
    lines.push(`- Accuracy of filled answers ${pct(accuracy(list))}${interval(byHome, per(accuracy))}`);
    lines.push(`- Silent errors ${sum(list, 'silentErrors')} of ${sum(list, 'filled') - sum(list, 'caught') - sum(list, 'redButRight')} green answers = ${pct(silent(list))}${interval(byHome, per(silent))}`);
    lines.push(`- Wrong but caught (red) ${sum(list, 'caught')}; right but red ${sum(list, 'redButRight')}; extra answers not in the key ${sum(list, 'extraGreen')} green + ${sum(list, 'extraRed')} red; extra people ${sum(list, 'extraPersons')}; members missed ${sum(list, 'missedPeople')}`);
    if (speaker.length) lines.push(`- Scribe speaker labels right for ${pct(sum(speaker, 'speakerAccuracy') / speaker.length)} of words on average; found ${sum(speaker, 'speakersFound')} speakers where there were ${sum(speaker, 'trueSpeakers')}`);
    lines.push('');
  }
  // Where the silent errors are, across every version.
  const fields = {};
  for (const r of results) {
    const rows = JSON.parse(fs.readFileSync(path.join(RUNS, 'households', r.id, `score-${r.arm}.json`), 'utf8'));
    for (const row of rows.filter((x) => x.outcome === 'wrong green')) fields[row.field] = (fields[row.field] || 0) + 1;
  }
  lines.push('## Fields with the most silent errors (all versions)', '', ...Object.entries(fields).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([f, n]) => `- ${f}: ${n}`), '');
  fs.writeFileSync(path.join(RUNS, 'summary.md'), lines.join('\n'));
}

if (import.meta.url === `file://${process.argv[1]}`) summarize();
