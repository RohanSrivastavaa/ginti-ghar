// Scores a real visit against a key the owner typed by hand, with no API calls. The
// owner exports the spreadsheet from the app and writes the true answers in a key file
// (see example/real-key.example.json). Each answer in the key ends up as one of: right
// and green, right but red, wrong and red (caught), wrong and green (a silent error, the
// one that matters most), or left empty. Red means marked to check. Answers the app
// filled that the key does not have are counted as extras.
//
// Two answers are the same only when they match ignoring case and extra spaces. Nothing
// else is taken to mean the same, so the key lists every spelling it accepts.
//   node lab/realscore.js <export.csv> <key.json>
import fs from 'node:fs';
import { FIELDS, looksWrong, maskAadhaar } from '../public/schema.js';

const HEAD = (f) => `Q${f.q} ${f.label}`;
const BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));
const BY_LABEL = new Map(FIELDS.map((f) => [f.label, f]));

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const asList = (v) => (Array.isArray(v) ? v : [v]).map((x) => String(x ?? ''));

// A spreadsheet file as rows of cells. Reads the app's export, and the same file saved
// again from a spreadsheet: quoted or bare cells, either line ending, a byte-order mark.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (c === '"') quoted = !quoted;
    else if (quoted) cell += c;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// The people on an exported sheet, each with their answers by field and which answers were
// red. The screen shows an answer red when it is listed under "To check", and also when a
// number has the wrong count of digits (looksWrong), which the export does not list.
export function readSheet(text) {
  const [head = [], ...rows] = parseCsv(text);
  const missing = [...FIELDS.map(HEAD), 'To check'].filter((h) => !head.includes(h));
  if (missing.length) throw new Error(`This is not the app's export: it has no column "${missing[0]}".`);
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => {
    const answers = {};
    for (const f of FIELDS) {
      // The export puts an apostrophe before a cell that starts like a formula. It is not part of the answer.
      const value = (r[head.indexOf(HEAD(f))] ?? '').replace(/^'(?=[=+\-@])/, '');
      if (value.trim()) answers[f.key] = value;
    }
    const listed = (r[head.indexOf('To check')] ?? '').split(';').map((l) => l.trim()).filter(Boolean).map((label) => {
      if (!BY_LABEL.has(label)) throw new Error(`"To check" names "${label}", which is not a field on the sheet.`);
      return BY_LABEL.get(label).key;
    });
    const red = FIELDS.filter((f) => listed.includes(f.key) || (answers[f.key] && looksWrong(f, answers[f.key]))).map((f) => f.key);
    return { name: answers.name ?? '', answers, red };
  });
}

// The key file: { "people": [{ "name": ..., "answers": { "<field>": answer } }] }. A name or
// an answer may be a list of the spellings it accepts. Fields are the keys in FIELDS.
export function readKey(json) {
  if (!Array.isArray(json?.people) || !json.people.length) throw new Error('The key has no "people" list.');
  return json.people.map((p, i) => {
    const names = asList(p.name).filter((n) => norm(n));
    if (!names.length) throw new Error(`Person ${i + 1} in the key has no name.`);
    const answers = Object.entries(p.answers ?? {}).map(([field, value]) => {
      if (!BY_KEY.has(field)) throw new Error(`${names[0]}: "${field}" is not a field on the sheet.`);
      const accepted = asList(value);
      // An empty answer in the key would say nothing about what is true, so leave the field out instead.
      if (!accepted.length || accepted.some((a) => !norm(a))) throw new Error(`${names[0]}: the answer for "${field}" is empty. Leave the field out instead.`);
      return { field, accepted };
    });
    return { names, answers };
  });
}

// Whether the app's answer is one the key accepts. An Aadhaar number is exported with only
// its last four digits, so only those are compared.
export function same(field, got, accepted) {
  const shown = field === 'aadhaar' && /^XXXX XXXX (\d{4})$/.exec(got.trim());
  if (shown) return accepted.some((a) => a.replace(/\D/g, '').slice(-4) === shown[1]);
  return accepted.some((a) => norm(a) === norm(got));
}

// Pairs each person in the key with the person of the same name on the sheet, and scores
// every answer. When a name fits more than one person it stops instead of picking one.
export function score(sheet, key) {
  const rows = [];
  const used = new Set();
  const missing = [];
  for (const member of key) {
    const found = sheet.filter((p) => member.names.some((n) => norm(n) === norm(p.name)));
    if (found.length > 1) throw new Error(`${found.length} people on the sheet are named "${found[0].name}", so it cannot tell which one the key means. Delete the rows of other visits from the file.`);
    const person = found[0];
    if (person && used.has(person)) throw new Error(`Two people in the key match "${person.name}" on the sheet.`);
    if (person) used.add(person);
    else missing.push(member.names[0]);
    for (const { field, accepted } of member.answers) {
      const got = person?.answers[field] ?? null;
      const red = Boolean(person?.red.includes(field));
      const outcome = got === null ? 'empty' : `${same(field, got, accepted) ? 'right' : 'wrong'} ${red ? 'red' : 'green'}`;
      rows.push({ member: member.names[0], field, got, accepted, red, outcome });
    }
    // The name is how the person was found, so it is not counted again as an extra.
    for (const field of Object.keys(person?.answers ?? {})) {
      if (field === 'name' || member.answers.some((a) => a.field === field)) continue;
      rows.push({ member: member.names[0], field, got: person.answers[field], accepted: null, red: person.red.includes(field), outcome: 'extra' });
    }
  }
  const unkeyed = sheet.filter((p) => !used.has(p)).map((p) => p.name || '(no name)');
  return { rows, missing, unkeyed };
}

const pct = (n, of) => (of ? ` (${((100 * n) / of).toFixed(1)}%)` : '');
// An Aadhaar number from the key shows with only its last four digits, as it does everywhere else.
const quote = (field, value) => `"${field === 'aadhaar' ? maskAadhaar(value) : value}"`;

// A short plain summary, then every mismatch: what the app had and what the key says.
export function report({ rows, missing, unkeyed }) {
  const n = (outcome) => rows.filter((r) => r.outcome === outcome).length;
  const keyed = rows.length - n('extra');
  const filled = keyed - n('empty');
  const right = n('right green') + n('right red');
  const sure = n('right green') + n('wrong green');
  const label = (field) => BY_KEY.get(field).label;
  const lines = [
    `Answers in the key: ${keyed}`,
    `Filled by the app: ${filled}${pct(filled, keyed)}`,
    `Right: ${right} of ${filled} filled${pct(right, filled)}`,
    `Silent errors: ${n('wrong green')} of ${sure} answers not marked to check${pct(n('wrong green'), sure)}`,
    '',
    `  right, not marked to check  ${n('right green')}`,
    `  right, marked to check      ${n('right red')}`,
    `  wrong, marked to check      ${n('wrong red')} (caught)`,
    `  wrong, not marked           ${n('wrong green')} (silent errors)`,
    `  left empty                  ${n('empty')}`,
    `  filled, not in the key      ${n('extra')}`,
  ];
  if (missing.length || unkeyed.length) lines.push('');
  if (missing.length) lines.push(`In the key but not on the sheet: ${missing.join(', ')}`);
  if (unkeyed.length) lines.push(`On the sheet but not in the key: ${unkeyed.join(', ')}`);
  const wrong = rows.filter((r) => r.outcome.startsWith('wrong'));
  lines.push('', wrong.length ? 'Mismatches:' : 'Mismatches: none');
  for (const r of wrong) {
    lines.push(`  ${r.member}, ${label(r.field)}: the app had ${quote(r.field, r.got)}, the key says ${r.accepted.map((a) => quote(r.field, a)).join(' or ')}. ${r.red ? 'Marked to check.' : 'Not marked: a silent error.'}`);
  }
  const empty = rows.filter((r) => r.outcome === 'empty' && !missing.includes(r.member));
  if (empty.length) lines.push('', 'Left empty:');
  for (const member of new Set(empty.map((r) => r.member))) {
    lines.push(`  ${member}: ${empty.filter((r) => r.member === member).map((r) => label(r.field)).join(', ')}`);
  }
  return lines.join('\n');
}

if (import.meta.main) {
  const [csv, keyFile] = process.argv.slice(2);
  if (!csv || !keyFile) {
    console.error('Usage: node lab/realscore.js <export.csv> <key.json>');
    process.exit(1);
  }
  try {
    const sheet = readSheet(fs.readFileSync(csv, 'utf8'));
    const key = readKey(JSON.parse(fs.readFileSync(keyFile, 'utf8')));
    console.log(report(score(sheet, key)));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
