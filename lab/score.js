// Scores a filled sheet against the answer key, field by field. Each answer in the key
// ends up as one of: right and green, right but red, wrong and green (a silent error,
// the one that matters most), wrong and red (caught), or left empty. Answers the app
// filled that the key does not have are counted as extras.
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ENUMS, needsReview } from '../public/schema.js';
import { ask } from './claude.js';

const IDS = ['mobile', 'aadhaar', 'voter_id', 'passport'];
const NUMBERS = ['age', 'age_at_marriage', 'years_here', 'bank_accounts'];
const NAMES = ['name', 'spouse_name', 'father_name', 'mother_name'];
const CHILDREN = ['children_surviving', 'children_born', 'children_last_year'];

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/\b(late|shri|smt|mr|mrs|ji)\b\.?/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

function similarity(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}

// 'same', 'different', or 'ask' (a free-text pair a judge has to look at).
export function compare(field, want, got) {
  // No children is written "0" in the key and "none" by the app: the same answer.
  const zero = (s) => (CHILDREN.includes(field) && s === '0' ? 'none' : s);
  const w = zero(norm(want)); const g = zero(norm(got));
  if (w === g) return 'same';
  if (IDS.includes(field)) return want.replace(/\W/g, '').toUpperCase() === got.replace(/\W/g, '').toUpperCase() ? 'same' : 'different';
  if (NUMBERS.includes(field)) return Number(w) === Number(g) && w !== '' ? 'same' : 'different';
  if (ENUMS[field] || ['not stated', 'none'].includes(w) || ['not stated', 'none'].includes(g)) return 'different';
  if (NAMES.includes(field)) {
    const s = Math.max(similarity(want, got), ...norm(want).split(' ').map((part) => similarity(part, got)));
    return s >= 0.8 ? 'same' : s < 0.5 ? 'different' : 'ask';
  }
  return 'ask';
}

const Verdicts = z.object({ verdicts: z.array(z.object({ i: z.number().int(), same: z.boolean() })) });

async function judge(pairs) {
  if (!pairs.length) return new Map();
  const result = await ask({
    effort: 'low',
    maxTokens: 8000,
    system: 'You grade a census app. For each numbered pair, say whether the app\'s answer means the same as the answer key for that census field: same fact, allowing different wording, spelling or level of detail that a census office would treat as the same entry ("Class 10" = "10th pass", "Shop assistant" = "Salesman at a shop", "Sikandarpur, Ballia" = "Sikandarpur village, Ballia district"). A different fact, a missing part that changes the answer, or a wrong number is not the same.',
    user: pairs.map((p, i) => `${i}. field ${p.field}: key "${p.want}" | app "${p.got}"`).join('\n'),
    format: zodOutputFormat(Verdicts),
  });
  return new Map((result?.verdicts || []).map((v) => [v.i, v.same]));
}

// Pairs each person on the app's sheet with a member in the key, by name and relation.
function match(persons, members) {
  const pairs = [];
  const free = new Set(persons.map((_, i) => i));
  const scored = [];
  members.forEach((m, mi) => persons.forEach((p, pi) => {
    const relation = m.answers.find((a) => a.field === 'relation')?.value;
    scored.push({ mi, pi, s: similarity(m.name, p.name) + (relation && norm(relation) === norm(p.relation) ? 0.2 : 0) });
  }));
  scored.sort((a, b) => b.s - a.s);
  const taken = new Set();
  for (const { mi, pi, s } of scored) {
    if (s < 0.55 || taken.has(mi) || !free.has(pi)) continue;
    pairs.push([mi, pi]); taken.add(mi); free.delete(pi);
  }
  return { pairs: new Map(pairs), extraPersons: [...free] };
}

export async function score(key, persons) {
  const { pairs, extraPersons } = match(persons, key);
  const rows = [];
  const toJudge = [];
  key.forEach((member, mi) => {
    const person = pairs.has(mi) ? persons[pairs.get(mi)] : null;
    for (const a of member.answers) {
      const got = person?.[a.field];
      const row = { member: member.name, field: a.field, want: a.value, got: got ?? null, unclear: a.unclear, red: person ? needsReview(person, a.field) : false, personFound: Boolean(person) };
      if (got === undefined || got === null || got === '') row.outcome = 'empty';
      else {
        const c = compare(a.field, a.value, String(got));
        if (c === 'ask') { row.pending = toJudge.length; toJudge.push({ field: a.field, want: a.value, got: String(got) }); } else row.same = c === 'same';
      }
      rows.push(row);
    }
    if (person) {
      for (const [field, value] of Object.entries(person)) {
        if (['id', 'review', 'shown', 'lang'].includes(field) || member.answers.some((a) => a.field === field) || value === '' || value == null) continue;
        rows.push({ member: member.name, field, want: null, got: value, red: needsReview(person, field), outcome: needsReview(person, field) ? 'extra red' : 'extra green' });
      }
    }
  });
  for (const pi of extraPersons) {
    rows.push({ member: null, field: 'person', want: null, got: persons[pi].name, outcome: 'extra person' });
  }
  const verdicts = await judge(toJudge);
  for (const row of rows) {
    if (row.pending !== undefined) { row.same = verdicts.get(row.pending) ?? false; delete row.pending; }
    if (row.outcome) continue;
    row.outcome = `${row.same ? 'right' : 'wrong'} ${row.red ? 'red' : 'green'}`;
  }
  return rows;
}

// The headline numbers from a list of scored rows.
export function tally(rows) {
  const n = (o) => rows.filter((r) => r.outcome === o).length;
  const keyed = rows.filter((r) => r.want !== null).length;
  const filled = keyed - n('empty');
  const green = n('right green') + n('wrong green');
  return {
    keyed,
    filled,
    coverage: keyed ? filled / keyed : null,
    accuracy: filled ? (n('right green') + n('right red')) / filled : null,
    silentErrors: n('wrong green'),
    silentErrorRate: green ? n('wrong green') / green : null,
    caught: n('wrong red'),
    redButRight: n('right red'),
    empty: n('empty'),
    extraGreen: n('extra green'),
    extraRed: n('extra red'),
    extraPersons: n('extra person'),
    missedPeople: new Set(rows.filter((r) => r.personFound === false).map((r) => r.member)).size,
  };
}
