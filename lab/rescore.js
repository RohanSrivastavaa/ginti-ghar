// Scores the saved sheets again after a change to compare() in score.js, with no Claude
// calls: pairs the judge decided keep its verdict. Rewrites the score files and
// results.jsonl, then the summary.
//   node lab/rescore.js
import fs from 'node:fs';
import path from 'node:path';
import { RUNS } from './ledger.js';
import { compare, tally } from './score.js';
import { summarize } from './report.js';

const RESULTS = path.join(RUNS, 'results.jsonl');
const flips = {};
const results = fs.readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map(JSON.parse).map((result) => {
  const file = path.join(RUNS, 'households', result.id, `score-${result.arm}.json`);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const row of rows) {
    if (!/^(right|wrong) /.test(row.outcome)) continue;
    const c = compare(row.field, row.want, String(row.got));
    if (c === 'ask' || (c === 'same') === row.same) continue;
    row.same = c === 'same';
    row.outcome = `${row.same ? 'right' : 'wrong'} ${row.red ? 'red' : 'green'}`;
    flips[`${row.field}: now ${row.outcome}`] = (flips[`${row.field}: now ${row.outcome}`] || 0) + 1;
  }
  fs.writeFileSync(file, JSON.stringify(rows, null, 1));
  return { ...result, ...tally(rows) };
});
fs.writeFileSync(RESULTS, `${results.map((r) => JSON.stringify(r)).join('\n')}\n`);
await summarize();
console.log(flips);
