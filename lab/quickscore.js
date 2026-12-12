// Scores the quick answers (public/quick.js) on the lab households, with no API calls. Each
// household's conversation is played through quick.js one line at a time, as the phone would
// hear it, starting from an empty sheet with no Claude at all. Every answer it gives is
// scored against the answer key, including answers it gave and could not take back.
//   node lab/quickscore.js [households folder] [--errors] [--json out.json]
//
// It reads household.json and the saved transcripts (turns-<version>.json) of each household,
// and, to compare, the lab's scores of Claude's final sheet (score-<version>.json). It also
// plays the two recorded demo visits, whose hand-written answers serve as their key.
import fs from 'node:fs';
import path from 'node:path';
import { applyUpdates } from '../public/schema.js';
import { quickAnswers } from '../public/quick.js';
import { DEMO as DEMO_HI } from '../public/demo.js';
import { DEMO as DEMO_KN } from '../public/demo-kn.js';
import { compare } from './score.js';
import { RUNS } from './ledger.js';

export const QUICK_FIELDS = ['name', 'relation', 'sex', 'age', 'marital_status', 'literate', 'digital_literate', 'driving_licence'];
const BEFORE = 3; // lines of conversation before the new one that quick.js is given
const TARGET = 0.98;

// The same name in two spellings ("Puja", "Pooja"; "Pharaj", "Faraz") counts as the same,
// as the lab's judge would say. Only the first name is compared when one side has no surname.
const spelling = (s) => String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L} ]/gu, '').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j')
  .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y$/, 'i').replace(/(?!^)a/g, '').replace(/(.)\1+/g, '$1');
const sameNameSpelt = (want, got) => {
  const [w, g] = [want, got].map((n) => String(n).trim().split(/\s+/).map(spelling));
  return w.length && g.length && w.slice(0, g.length).every((part, i) => part === g[i]);
};

// Edit-distance similarity, as in score.js, for pairing the sheet's people with the key's.
function similarity(a, b) {
  a = String(a ?? '').toLowerCase().trim();
  b = String(b ?? '').toLowerCase().trim();
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}

// 'right', 'wrong', or 'not in key'. A name the lab would send to its judge is decided by
// spelling alone; any other answer the lab would ask about counts as wrong.
export function judgeAnswer(field, want, got) {
  if (want === undefined || want === null) return 'not in key';
  const c = compare(field, String(want), String(got));
  if (c === 'same') return 'right';
  if (c === 'ask' && field === 'name' && sameNameSpelt(want, got)) return 'right';
  return 'wrong';
}

// Each person quick.js put on the sheet, paired with the member of the key they stand for.
function pair(persons, key) {
  const scored = [];
  persons.forEach((p, pi) => key.forEach((m, mi) => {
    const name = m.answers.find((a) => a.field === 'name')?.value ?? m.name;
    const s = sameNameSpelt(name, p.name) || sameNameSpelt(m.name, p.name) ? 1 : Math.max(similarity(name, p.name), ...String(name).split(/\s+/).map((part) => similarity(part, p.name)));
    scored.push({ pi, mi, s });
  }));
  scored.sort((a, b) => b.s - a.s);
  const byPerson = new Map();
  const taken = new Set();
  for (const { pi, mi, s } of scored) {
    if (s < 0.55 || taken.has(mi) || byPerson.has(pi)) continue;
    byPerson.set(pi, mi);
    taken.add(mi);
  }
  return byPerson;
}

// Plays one conversation through quick.js. `turns` are { voice, text }, as the lab saves them.
// A family voice that said its own name carries that name in its label from then on, as the
// app does with the names Claude gives.
export function play(turns) {
  let persons = [];
  const named = new Map();
  const given = []; // every answer given: { id, field, value, rule, quote, turn }
  turns.forEach((turn, i) => {
    const voice = turn.voice && named.has(turn.voice) ? `${turn.voice}: ${named.get(turn.voice)}` : turn.voice;
    const before = turns.slice(Math.max(0, i - BEFORE), i).map((t) => ({ voice: t.voice, text: t.text }));
    const { updates, speakers } = quickAnswers({ line: { text: turn.text, voice }, before, persons });
    persons = applyUpdates(persons, updates).persons;
    for (const u of updates) {
      const person = u.id ? persons.find((p) => p.id === u.id) : persons.find((p) => String(p.name).toLowerCase() === String(u.name).toLowerCase());
      for (const field of Object.keys(u.rules)) given.push({ id: person.id, field, value: u[field], rule: u.rules[field], quote: u.quotes[field], turn: i, text: turn.text });
    }
    for (const s of speakers) named.set(s.voice, s.name);
  });
  return { persons, given };
}

// Scores one played conversation against the key. `claude` is the lab's scored rows for
// Claude's final sheet of the same conversation, if there are any.
export function scoreVisit(key, { persons, given }, claude = []) {
  const byPerson = pair(persons, key);
  const memberOf = (id) => {
    const pi = persons.findIndex((p) => p.id === id);
    return byPerson.has(pi) ? key[byPerson.get(pi)] : null;
  };
  const want = (member, field) => member?.answers.find((a) => a.field === field)?.value;
  const answers = given.map((g) => {
    const member = memberOf(g.id);
    const outcome = member ? judgeAnswer(g.field, want(member, g.field), g.value) : 'extra person';
    return { ...g, member: member?.name ?? null, want: member ? want(member, g.field) ?? null : null, outcome };
  });
  // The sheet quick.js ended with, field by field, against the key and against Claude's sheet.
  const final = [];
  key.forEach((member, mi) => {
    const pi = [...byPerson.entries()].find(([, m]) => m === mi)?.[0];
    const person = pi === undefined ? null : persons[pi];
    for (const field of QUICK_FIELDS) {
      const keyed = want(member, field);
      if (keyed === undefined) continue;
      const got = person?.[field];
      const quick = got === undefined ? 'empty' : judgeAnswer(field, keyed, got);
      const row = claude.find((r) => r.member === member.name && r.field === field);
      const theirs = !row ? null : row.outcome === 'empty' ? 'empty' : row.outcome.startsWith('right') ? 'right' : 'wrong';
      final.push({ member: member.name, field, want: keyed, got: got ?? null, quick, claude: theirs });
    }
  });
  return { answers, final };
}

// The demo visits, as turns and a key built from their hand-written answers.
function demoVisit(demo) {
  const voices = [];
  const turns = demo.map((l) => {
    if (l.who === 'Enumerator') return { voice: 'enumerator', text: l.heard };
    if (!voices.includes(l.name)) voices.push(l.name);
    const n = voices.indexOf(l.name) + 1;
    return { voice: n === 1 ? 'family' : `family ${n}`, text: l.heard };
  });
  let persons = [];
  for (const l of demo) for (const step of l.steps || []) persons = applyUpdates(persons, step.updates || []).persons;
  const key = persons.map((p) => ({ name: p.name, answers: QUICK_FIELDS.filter((f) => p[f]).map((f) => ({ field: f, value: p[f] })) }));
  return { turns, key };
}

// ---------- tables ----------

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '-');

export function tallyAnswers(answers, by = (a) => a.field) {
  const out = new Map();
  for (const a of answers) {
    const k = by(a);
    if (!out.has(k)) out.set(k, { given: 0, right: 0, wrong: 0, extraPerson: 0, notInKey: 0 });
    const t = out.get(k);
    t.given += 1;
    if (a.outcome === 'right') t.right += 1;
    if (a.outcome === 'wrong') t.wrong += 1;
    if (a.outcome === 'extra person') t.extraPerson += 1;
    if (a.outcome === 'not in key') t.notInKey += 1;
  }
  for (const t of out.values()) t.precision = t.right + t.wrong + t.extraPerson ? t.right / (t.right + t.wrong + t.extraPerson) : null;
  return out;
}

function table(answers, final) {
  const lines = ['| Field | Answers given | Right | Wrong | For someone not in the key | Not in the key | Precision | Key answers filled (coverage) | Quick right, Claude wrong or empty | Quick wrong, Claude right |', '|---|---|---|---|---|---|---|---|---|---|'];
  const tally = tallyAnswers(answers);
  for (const field of QUICK_FIELDS) {
    const t = tally.get(field) || { given: 0, right: 0, wrong: 0, extraPerson: 0, notInKey: 0, precision: null };
    const rows = final.filter((r) => r.field === field);
    const filled = rows.filter((r) => r.quick !== 'empty').length;
    const better = rows.filter((r) => r.quick === 'right' && r.claude && r.claude !== 'right').length;
    const worse = rows.filter((r) => r.quick === 'wrong' && r.claude === 'right').length;
    lines.push(`| ${field} | ${t.given} | ${t.right} | ${t.wrong} | ${t.extraPerson} | ${t.notInKey} | ${t.precision === null ? '-' : pct(t.right, t.right + t.wrong + t.extraPerson)} | ${filled} of ${rows.length} (${pct(filled, rows.length)}) | ${better} | ${worse} |`);
  }
  const all = [...tally.values()].reduce((s, t) => ({ right: s.right + t.right, scored: s.scored + t.right + t.wrong + t.extraPerson, given: s.given + t.given }), { right: 0, scored: 0, given: 0 });
  lines.push(`| all | ${all.given} | ${all.right} | | | | ${pct(all.right, all.scored)} | ${final.filter((r) => r.quick !== 'empty').length} of ${final.length} (${pct(final.filter((r) => r.quick !== 'empty').length, final.length)}) | | |`);
  return lines.join('\n');
}

function ruleTable(answers) {
  const lines = ['| Rule | Answers | Right | Wrong | Precision |', '|---|---|---|---|---|'];
  const tally = tallyAnswers(answers, (a) => `${a.field}: ${a.rule}`);
  for (const [rule, t] of [...tally.entries()].sort((a, b) => b[1].given - a[1].given)) {
    lines.push(`| ${rule} | ${t.given} | ${t.right} | ${t.wrong + t.extraPerson} | ${t.precision === null ? '-' : pct(t.right, t.right + t.wrong + t.extraPerson)} |`);
  }
  return lines.join('\n');
}

// ---------- run ----------

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function run(folder) {
  const results = {}; // version → { answers, final } over all households, each row with its household
  const add = (version, id, scored) => {
    results[version] ||= { answers: [], final: [] };
    results[version].answers.push(...scored.answers.map((a) => ({ ...a, household: id })));
    results[version].final.push(...scored.final.map((r) => ({ ...r, household: id })));
  };
  const homes = fs.existsSync(folder) ? fs.readdirSync(folder).filter((d) => fs.existsSync(path.join(folder, d, 'household.json'))).sort() : [];
  for (const id of homes) {
    const dir = path.join(folder, id);
    const household = readJson(path.join(dir, 'household.json'));
    for (const file of fs.readdirSync(dir).filter((f) => /^turns-.+\.json$/.test(f)).sort()) {
      const version = file.slice('turns-'.length, -'.json'.length);
      const claudeFile = path.join(dir, `score-${version}.json`);
      const claude = fs.existsSync(claudeFile) ? readJson(claudeFile) : [];
      add(version, id, scoreVisit(household.key, play(readJson(path.join(dir, file))), claude));
    }
  }
  for (const [name, demo] of [['demo (Hindi)', DEMO_HI], ['demo (Kannada)', DEMO_KN]]) {
    const { turns, key } = demoVisit(demo);
    add(name, name, scoreVisit(key, play(turns)));
  }
  return { homes, results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const folder = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--json')) || path.join(RUNS, 'households');
  const { homes, results } = run(folder);
  const half = Math.ceil(homes.length / 2);
  const first = new Set(homes.slice(0, half));
  const out = [`# Quick answers on ${homes.length} lab households\n`, `Target precision per field: ${pct(TARGET, 1)}. Precision counts an answer for someone who is not in the key as wrong.\n`];
  for (const [version, { answers, final }] of Object.entries(results)) {
    out.push(`## ${version} (${new Set(answers.map((a) => a.household).concat(final.map((r) => r.household))).size} households)\n`, table(answers, final), '');
    if (homes.length > 1 && !version.startsWith('demo')) {
      const [a, b] = [(r) => first.has(r.household), (r) => !first.has(r.household)];
      out.push(`First half (${homes[0]} to ${homes[half - 1]}):\n`, table(answers.filter(a), final.filter(a)), '', `Second half (${homes[half]} to ${homes.at(-1)}):\n`, table(answers.filter(b), final.filter(b)), '');
    }
    out.push('By rule:\n', ruleTable(answers), '');
  }
  console.log(out.join('\n'));
  if (args.includes('--errors')) {
    for (const [version, { answers }] of Object.entries(results)) {
      for (const a of answers.filter((x) => x.outcome === 'wrong' || x.outcome === 'extra person')) {
        console.log(`${version} ${a.household} turn ${a.turn} ${a.field}=${a.value} want=${a.want} member=${a.member} [${a.rule}] quote="${a.quote}"\n    ${a.text}`);
      }
    }
  }
  const json = args[args.indexOf('--json') + 1];
  if (args.includes('--json') && json) fs.writeFileSync(json, JSON.stringify(results, null, 1));
}
