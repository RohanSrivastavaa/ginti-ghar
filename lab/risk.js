// Learns the risk score in public/risk.js from the lab's scored households, and measures
// whether it helps. It reads the saved sheets, transcripts and score files, and calls no API.
//   node lab/risk.js [runs folder]
// The runs folder defaults to lab/runs. It writes public/risk-weights.json and prints the
// numbers that docs/risk.md explains.
//
// One row per answer that the key scores right or wrong. The model learns only from the
// answers that were green: those passed Claude's own "sure", the quote check and the number
// checks, so what is left to learn is which of them are wrong all the same.
//
// Every fact is worked out from the final sheet and the whole transcript. That is what the
// app knows when the enumerator reviews a finished sheet, not when an answer first appears;
// docs/risk.md lists the facts this matters for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELDS, crossChecks, needsReview, looksWrong } from '../public/schema.js';
import { answerFeatures } from '../public/risk.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEIGHTS = path.join(HERE, '..', 'public', 'risk-weights.json');
const RUN_DAY = new Date('2026-12-10'); // the lab ran on 9 and 10 December; cross-checks turn a year into an age from this day
const FOLDS = 10;
const LAMBDAS = [0.3, 1, 3, 10, 30];
const THRESHOLDS = [0.02, 0.05, 0.1, 0.2, 0.3, 0.4];
// The threshold is the one that does the most good when a wrong answer caught is worth this
// many added reviews. Today's red marks ask for about 20 reviews for each wrong answer they
// catch (the report prints the figure), so this asks more of the model than of today's checks.
const REVIEWS_PER_CATCH = 10;
const TOPS = [50, 100, 150, 200, 400];
// Facts about how an answer is written that were chosen after reading the lab's silent
// errors. Held-out households cannot undo that, so the report also shows the model without them.
const CHOSEN_LATER = ['two_works', 'edu_plain_studying', 'edu_course_year', 'one_language', 'name_one_word'];
const RESAMPLES = 1000;
const SEED = 2027;

// A random number generator with a seed, so every run prints the same intervals.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- the rows ----------

// How the app heard this version of the talk. The noise (clean, home, far) is left out:
// the app cannot know it.
const howHeard = (arm, turns) => ({ engine: arm.startsWith('scribe') ? 'scribe' : arm.startsWith('local') ? 'local' : 'script', labels: turns.some((t) => t.voice) });

// The person on the sheet that the scorer paired with a member of the key: the one whose
// answers are exactly what the score file says the app gave that member.
function personFor(persons, rows) {
  const given = rows.filter((r) => r.got !== null && r.got !== undefined);
  const hits = persons.filter((p) => given.every((r) => String(p[r.field]) === String(r.got)));
  return hits.length === 1 ? hits[0] : null;
}

function loadRows(runs) {
  const rows = [];
  let unpaired = 0;
  const homes = path.join(runs, 'households');
  for (const home of fs.readdirSync(homes).sort()) {
    for (const file of fs.readdirSync(path.join(homes, home)).filter((f) => /^score-.+\.json$/.test(f)).sort()) {
      const arm = file.slice(6, -5);
      const read = (name) => JSON.parse(fs.readFileSync(path.join(homes, home, `${name}-${arm}.json`), 'utf8'));
      const scored = read('score');
      const { persons } = read('sheet');
      const turns = read('turns');
      const heard = turns.map((t) => (t.voice ? `[${t.voice}] ${t.text}` : t.text)).join(' '); // as lab/replay.js sends it
      const how = howHeard(arm, turns);
      const clashes = crossChecks(persons, RUN_DAY);
      const members = new Map();
      for (const r of scored.filter((s) => s.member !== null && s.personFound)) members.set(r.member, [...(members.get(r.member) || []), r]);
      for (const answers of members.values()) {
        const person = personFor(persons, answers);
        for (const r of answers.filter((a) => /^(right|wrong) /.test(a.outcome))) {
          if (!person) { unpaired += 1; continue; }
          rows.push({
            home, arm, field: r.field,
            wrong: r.outcome.startsWith('wrong'),
            // Red as the app shows it (fieldChip in public/app.js): Claude unsure, quote not found,
            // a number check failed, or an ID number with the wrong count of digits.
            red: needsReview(person, r.field) || looksWrong(FIELDS.find((f) => f.key === r.field), person[r.field]),
            clash: clashes.some((c) => c.id === person.id && c.key === r.field), // red in the app too: answers disagree
            x: answerFeatures({ person, key: r.field, persons, heard, how, clashes }),
          });
        }
      }
    }
  }
  return { rows, unpaired };
}

// ---------- the model ----------

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

// Solves A x = b for a symmetric positive definite A (Cholesky).
function solve(A, b) {
  const n = b.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let s = A[i][j];
      for (let k = 0; k < j; k += 1) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) { let s = b[i]; for (let k = 0; k < i; k += 1) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i -= 1) { let s = y[i]; for (let k = i + 1; k < n; k += 1) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

// A row's facts as [index, value] pairs in the order of `names`.
export const sparse = (x, index) => Object.entries(x).filter(([name]) => index.has(name)).map(([name, v]) => [index.get(name), v]);

// Logistic regression with an L2 penalty `lambda` on every weight but the bias, fitted by
// Newton's method. Returns the weights, with the bias last.
export function fit(xs, ys, d, lambda) {
  const w = new Float64Array(d + 1);
  for (let step = 0; step < 50; step += 1) {
    const g = new Float64Array(d + 1);
    const H = Array.from({ length: d + 1 }, () => new Float64Array(d + 1));
    xs.forEach((x, i) => {
      const p = predict(w, x);
      const r = p - ys[i];
      const s = p * (1 - p);
      g[d] += r;
      H[d][d] += s;
      for (const [j, v] of x) {
        g[j] += r * v;
        H[j][d] += s * v;
        H[d][j] += s * v;
        for (const [k, u] of x) H[j][k] += s * v * u;
      }
    });
    for (let j = 0; j < d; j += 1) { g[j] += lambda * w[j]; H[j][j] += lambda; }
    H[d][d] += 1e-9;
    const move = solve(H, g);
    let most = 0;
    for (let j = 0; j <= d; j += 1) { w[j] -= move[j]; most = Math.max(most, Math.abs(move[j])); }
    if (most < 1e-9) break;
  }
  return w;
}

export function predict(w, x) {
  let z = w[w.length - 1];
  for (const [j, v] of x) z += w[j] * v;
  return sigmoid(z);
}

// The chance that a wrong answer gets a higher risk than a right one.
function auc(scores, ys) {
  const order = scores.map((s, i) => [s, ys[i]]).sort((a, b) => a[0] - b[0]);
  let rank = 0; let sumWrong = 0; let wrong = 0;
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j += 1;
    const mid = rank + (j - i + 1) / 2;
    for (let k = i; k < j; k += 1) if (order[k][1]) { sumWrong += mid; wrong += 1; }
    rank += j - i;
    i = j;
  }
  const right = order.length - wrong;
  return (sumWrong - (wrong * (wrong + 1)) / 2) / (wrong * right);
}

// The rows' facts as [index, value] pairs, keeping the facts `keep` allows, with what the
// fitting needs. `foldOf` is each row's fold.
function prepare(rows, keep, foldOf) {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r.x)))].filter(keep).sort();
  const index = new Map(names.map((n, i) => [n, i]));
  return { names, index, xs: rows.map((r) => sparse(r.x, index)), ys: rows.map((r) => Number(r.wrong)), foldOf };
}

// For the rows numbered in `idx`: each one's risk from a model fitted on the rows of the
// other folds among them. A household's versions of the talk are all in one fold, so a
// household is never in training and testing at once.
function heldOut(idx, data, lambda) {
  const out = new Float64Array(idx.length);
  for (const f of new Set(idx.map((i) => data.foldOf[i]))) {
    const train = idx.filter((i) => data.foldOf[i] !== f);
    const w = fit(train.map((i) => data.xs[i]), train.map((i) => data.ys[i]), data.names.length, lambda);
    idx.forEach((i, k) => { if (data.foldOf[i] === f) out[k] = predict(w, data.xs[i]); });
  }
  return out;
}

const logLoss = (ps, ys) => -ys.reduce((s, y, i) => s + Math.log(y ? ps[i] : 1 - ps[i]), 0) / ys.length;

// The penalty whose held-out risks fit the rows in `idx` best.
function choosePenalty(idx, data) {
  const ys = idx.map((i) => data.ys[i]);
  const tried = LAMBDAS.map((lambda) => { const ps = heldOut(idx, data, lambda); return { lambda, ps, loss: logLoss(ps, ys) }; });
  return { ...tried.reduce((a, b) => (b.loss < a.loss ? b : a)), tried };
}

// The threshold that does the most good on held-out risks: a wrong answer caught counts 1,
// and every added review, right or wrong, costs 1 / REVIEWS_PER_CATCH.
function chooseThreshold(ps, ys) {
  const good = (t) => ps.reduce((sum, p, i) => sum + (p >= t ? ys[i] - 1 / REVIEWS_PER_CATCH : 0), 0);
  return THRESHOLDS.reduce((a, b) => (good(b) > good(a) ? b : a));
}

// Nested cross-validation. For each fold, the penalty and the threshold are chosen by
// cross-validation on the other nine folds alone, and the model fitted on those nine scores
// the fold. Nothing about a household helps pick the settings it is scored with.
function nested(data) {
  const n = data.xs.length;
  const risk = new Float64Array(n);
  const cut = new Float64Array(n);
  const chosen = [];
  for (let f = 0; f < FOLDS; f += 1) {
    const train = [...Array(n).keys()].filter((i) => data.foldOf[i] !== f);
    const { lambda, ps } = choosePenalty(train, data);
    const threshold = chooseThreshold(ps, train.map((i) => data.ys[i]));
    const w = fit(train.map((i) => data.xs[i]), train.map((i) => data.ys[i]), data.names.length, lambda);
    for (let i = 0; i < n; i += 1) if (data.foldOf[i] === f) { risk[i] = predict(w, data.xs[i]); cut[i] = threshold; }
    chosen.push({ lambda, threshold });
  }
  return { risk, cut, chosen };
}

// ---------- what it would change ----------

// Silent errors, wrong answers caught, right answers made red, and every answer to review,
// for one way of marking red.
function counts(rows, red) {
  const c = { silent: 0, caught: 0, needless: 0 };
  for (const r of rows) {
    if (r.wrong) c[red(r) ? 'caught' : 'silent'] += 1;
    else if (red(r)) c.needless += 1;
  }
  return { ...c, reviews: c.caught + c.needless };
}

// Each rule's counts summed over households drawn again with replacement, for 95%
// intervals. The risks and thresholds stay as the held-out models gave them; the models are
// not fitted again for each draw. The changes are against the first rule.
function intervals(rows, rules, random) {
  const byHome = new Map();
  for (const r of rows) byHome.set(r.home, [...(byHome.get(r.home) || []), r]);
  const per = [...byHome.values()].map((list) => rules.map((rule) => counts(list, rule)));
  const draws = rules.map(() => ({ silent: [], reviews: [], dSilent: [], dReviews: [] }));
  for (let b = 0; b < RESAMPLES; b += 1) {
    const sum = rules.map(() => ({ silent: 0, reviews: 0 }));
    for (let n = 0; n < per.length; n += 1) {
      per[Math.floor(random() * per.length)].forEach((c, k) => { sum[k].silent += c.silent; sum[k].reviews += c.reviews; });
    }
    sum.forEach((s, k) => {
      draws[k].silent.push(s.silent);
      draws[k].reviews.push(s.reviews);
      draws[k].dSilent.push(s.silent - sum[0].silent);
      draws[k].dReviews.push(s.reviews - sum[0].reviews);
    });
  }
  const range = (list) => { const s = [...list].sort((a, b) => a - b); return [s[Math.floor(s.length * 0.025)], s[Math.floor(s.length * 0.975)]]; };
  return draws.map((d) => Object.fromEntries(Object.entries(d).map(([k, list]) => [k, range(list)])));
}

// ---------- made-up answers the tests score again ----------

// Three made-up households. The tests check that public/risk.js gives these the same
// facts and the same risk as this file did when it wrote the weights.
const EXAMPLES = [
  {
    persons: [
      { id: 'p1', name: 'Harbans Gill', relation: 'head', sex: 'male', age: '47', work_status: 'main worker', occupation: 'farmer, also drives a tractor on hire', industry: 'crop farming' },
      { id: 'p2', name: 'Gurleen', relation: 'daughter', sex: 'female', age: '13', attending: 'attending', literate: 'yes', education_level: 'Class 8', review: ['age'] },
    ],
    heard: '[family] ਮੈਂ Harbans, ਖੇਤੀ ਕਰਦਾ ਹਾਂ, tractor ਵੀ ਚਲਾਉਂਦਾ ਹਾਂ। [family 2] ਮੈਂ ਅੱਠਵੀਂ ਵਿੱਚ ਹਾਂ।',
    how: { engine: 'scribe', labels: true },
    answers: [['p1', 'occupation'], ['p2', 'education_level'], ['p1', 'name']],
  },
  {
    persons: [
      { id: 'p1', name: 'Saroj Pandey', relation: 'head', sex: 'female', age: '52', marital_status: 'widowed', religion: 'Hindu', other_languages: 'English' },
      { id: 'p2', name: 'Ankit', relation: 'son', sex: 'male', age: '20', attending: 'attending', education_level: 'B.Com second year', father_name: 'Ramakant Pandey' },
    ],
    heard: 'हम सरोज पांडे। नहीं नहीं, बावन साल। बेटा अंकित बी कॉम सेकंड ईयर में है।',
    how: { engine: 'local', labels: false },
    answers: [['p1', 'religion'], ['p1', 'other_languages'], ['p2', 'education_level'], ['p2', 'name']],
  },
  {
    persons: [
      { id: 'p1', name: '(wife of the head)', relation: 'wife', sex: 'female', age: '9', marital_status: 'currently married', mother_tongue: 'Bhojpuri' },
    ],
    heard: 'hamar mehraru, bhojpuri bolela',
    how: { engine: 'script', labels: false },
    answers: [['p1', 'marital_status'], ['p1', 'mother_tongue']],
  },
];

export const exampleFeatures = () => EXAMPLES.flatMap((e) => {
  const clashes = crossChecks(e.persons, RUN_DAY);
  return e.answers.map(([id, key]) => answerFeatures({ person: e.persons.find((p) => p.id === id), key, persons: e.persons, heard: e.heard, how: e.how, clashes }));
});

// ---------- the report ----------

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const share = (n, d) => (d ? pct(n / d) : '–');

function run(runs = path.join(HERE, 'runs')) {
  const { rows: all, unpaired } = loadRows(runs);
  const today = (r) => r.red || r.clash;
  const rows = all.filter((r) => !today(r)); // green, as the app shows them
  const homes = [...new Set(all.map((r) => r.home))];
  const random = seeded(SEED);
  const shuffled = homes.map((h) => [random(), h]).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
  const fold = new Map(shuffled.map((h, i) => [h, i % FOLDS]));
  const foldOf = rows.map((r) => fold.get(r.home));
  const out = [];
  const say = (...lines) => out.push(...lines);
  const range = (ci, key) => ` (${ci[key][0]} to ${ci[key][1]})`;
  const now = counts(all, today);

  say('# Risk model: lab numbers', '');
  say(`${homes.length} households, ${new Set(all.map((r) => `${r.home} ${r.arm}`)).size} runs, ${all.length} scored answers (${unpaired} more could not be paired with a person on the sheet and are left out).`);
  say(`Green as the app shows them: ${rows.length}, of which ${now.silent} wrong. Red: ${now.reviews}, of which ${now.caught} wrong, so today's red marks ask for ${(now.reviews / now.caught).toFixed(1)} reviews for each wrong answer they catch.`);
  say(`The cross-checks in schema.js, run on each final sheet, found ${all.filter((r) => r.clash).length} scored answers that disagree with another.`, '');

  // Each model is tested by nested cross-validation; the second and third leave facts out to show what they add.
  const variants = [
    ['Every fact', () => true],
    ['Every fact but the five chosen after reading the errors', (n) => !CHOSEN_LATER.includes(n)],
    ['The question alone', (n) => n.startsWith('field:')],
  ].map(([name, keep]) => ({ name, ...nested(prepare(rows, keep, foldOf)) }));
  const [main, generic] = variants;

  say('## Settings chosen inside each training fold', '', `A threshold is chosen to do the most good when a wrong answer caught is worth ${REVIEWS_PER_CATCH} added reviews.`, '');
  say(`| Fold | ${variants.slice(0, 2).map((v) => `${v.name}: lambda, threshold`).join(' | ')} |`, '| --- | --- | --- |');
  for (let f = 0; f < FOLDS; f += 1) say(`| ${f + 1} | ${variants.slice(0, 2).map((v) => `${v.chosen[f].lambda}, ${v.chosen[f].threshold}`).join(' | ')} |`);
  say('');

  const ys = rows.map((r) => r.wrong);
  const rate = ys.filter(Boolean).length / ys.length;
  say('## How well it ranks green answers (nested, held-out households)', '', '0.5 is a coin toss.', '');
  say('| Model | Area under the ROC curve | Log loss |', '| --- | --- | --- |');
  for (const v of variants) say(`| ${v.name} | ${auc([...v.risk], ys).toFixed(3)} | ${logLoss(v.risk, ys).toFixed(5)} |`);
  say(`| One rate for every answer | 0.500 | ${logLoss(rows.map(() => rate), ys).toFixed(5)} |`, '');

  // If the model may turn only K more answers red, the K riskiest green ones: how many of them are wrong.
  say('## Wrong answers among the K riskiest green answers (nested, held-out households)', '');
  say(`| Model | ${TOPS.map((k) => `K = ${k}`).join(' | ')} |`, `| --- | ${TOPS.map(() => '---').join(' | ')} |`);
  const tieBreak = seeded(SEED + 2);
  for (const v of variants) {
    // Answers with the same risk come in a random order, so no household is first by its name.
    const order = [...v.risk].map((p, i) => [p, rows[i].wrong, tieBreak()]).sort((a, b) => b[0] - a[0] || a[2] - b[2]);
    say(`| ${v.name} | ${TOPS.map((k) => order.slice(0, k).filter(([, wrong]) => wrong).length).join(' | ')} |`);
  }
  say('');

  // Every scored answer, red or green. A red answer stays red whatever its risk.
  const green = new Map(rows.map((r, i) => [r, i]));
  const byModel = (v) => (r) => today(r) || (green.has(r) && v.risk[green.get(r)] >= v.cut[green.get(r)]);
  const rules = [
    ['Today', today],
    ['Today plus one written rule: a plain class for someone at school', (r) => today(r) || Boolean(r.x.edu_plain_studying)],
    ['Today plus model (penalty and threshold chosen inside each training fold)', byModel(main)],
    ['The same, without the five facts chosen after reading the errors', byModel(generic)],
  ];
  const ci = intervals(all, rules.map(([, rule]) => rule), seeded(SEED + 1));
  say('## What it would change (nested, held-out households)', '');
  say('Counts are answers summed over every run. Added reviews count every answer the rule adds to today\'s red ones, right or wrong. Intervals (95%) come from drawing households again with replacement, with the held-out risks and thresholds kept fixed.', '');
  say('| Rule | Silent errors (wrong, green) | Wrong caught | Answers to review | Added reviews | Of the added, wrong | Change in silent errors |', '| --- | --- | --- | --- | --- | --- | --- |');
  rules.forEach(([name, rule], k) => {
    const c = counts(all, rule);
    say(`| ${name} | ${c.silent}${range(ci[k], 'silent')} | ${c.caught} | ${c.reviews}${range(ci[k], 'reviews')} | ${k ? `+${c.reviews - now.reviews}${range(ci[k], 'dReviews')}` : ''} | ${k ? c.caught - now.caught : ''} | ${k ? `${c.silent - now.silent}${range(ci[k], 'dSilent')}` : ''} |`);
  });
  say('');

  say('## Fixed thresholds (exploratory)', '', 'Every fact, risks from the nested test. Picking one of these rows after seeing them would use the same folds twice; the table above does not.', '');
  say('| Threshold | Silent errors | Added reviews | Of the added, wrong |', '| --- | --- | --- | --- |');
  for (const t of THRESHOLDS) {
    const c = counts(all, (r) => today(r) || (green.has(r) && main.risk[green.get(r)] >= t));
    say(`| ${t} | ${c.silent} | +${c.reviews - now.reviews} | ${c.caught - now.caught} |`);
  }
  say('');

  const turned = rows.filter(byModel(main));
  say('## What the model turns red, by question (nested)', '', '| Question | Green answers | Turned red | Of them wrong | Silent errors left |', '| --- | --- | --- | --- | --- |');
  for (const field of [...new Set(turned.map((r) => r.field))]) {
    const list = rows.filter((r) => r.field === field);
    const on = turned.filter((r) => r.field === field);
    say(`| ${field} | ${list.length} | ${on.length} | ${on.filter((r) => r.wrong).length} | ${list.filter((r) => r.wrong).length - on.filter((r) => r.wrong).length} |`);
  }
  const kinds = [['are a plain class for someone at school', (r) => r.x.edu_plain_studying], ['name two kinds of work', (r) => !r.x.edu_plain_studying && r.x.two_works], ['are something else', (r) => !r.x.edu_plain_studying && !r.x.two_works]];
  say('', `Of the ${turned.length} answers turned red, ${kinds.map(([what, is]) => `${turned.filter(is).length} ${what} (${turned.filter((r) => is(r) && r.wrong).length} wrong)`).join(', ')}.`, '');

  say('## By version of the talk (nested)', '', '| Version | Answers | Silent errors today | With the model | Added reviews | Of the added, wrong |', '| --- | --- | --- | --- | --- | --- |');
  for (const arm of [...new Set(all.map((r) => r.arm))]) {
    const list = all.filter((r) => r.arm === arm);
    const before = counts(list, today);
    const after = counts(list, byModel(main));
    say(`| ${arm} | ${list.length} | ${before.silent} | ${after.silent} | +${after.reviews - before.reviews} | ${after.caught - before.caught} |`);
  }
  say('');

  say('## Calibration (green answers, nested, held-out households)', '', '| Risk | Answers | Average risk | Share wrong | Wrong |', '| --- | --- | --- | --- | --- |');
  const edges = [0, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.4, 1.0001];
  for (let b = 0; b < edges.length - 1; b += 1) {
    const inBin = rows.map((r, i) => [r, main.risk[i]]).filter(([, p]) => p >= edges[b] && p < edges[b + 1]);
    if (!inBin.length) continue;
    const wrong = inBin.filter(([r]) => r.wrong).length;
    say(`| ${edges[b]} to ${Math.min(edges[b + 1], 1)} | ${inBin.length} | ${pct(inBin.reduce((s, [, p]) => s + p, 0) / inBin.length)} | ${share(wrong, inBin.length)} | ${wrong} |`);
  }
  say('');

  // The model kept: its penalty and threshold chosen by cross-validation on every green
  // answer, then trained on all of them. Weights are rounded before the examples are scored,
  // so the file and the examples agree exactly.
  const data = prepare(rows, () => true, foldOf);
  const { lambda, ps, tried } = choosePenalty([...rows.keys()], data);
  const threshold = chooseThreshold(ps, data.ys);
  say('## The model kept', '', '| lambda | held-out log loss |', '| --- | --- |', ...tried.map((t) => `| ${t.lambda} | ${t.loss.toFixed(5)} |`), '');
  say(`Chosen on every green answer: lambda ${lambda}, threshold ${threshold}.`, '');
  const { names, index } = data;
  const w = fit(data.xs, data.ys, names.length, lambda).map((v) => Math.round(v * 1e4) / 1e4);
  say('A weight is how much the fact moves the log-odds of being wrong; the odds are multiplied by e to the weight.', '');
  say('| Fact | Weight | Odds × | Green answers with it | Share wrong with it | Share wrong without it |', '| --- | --- | --- | --- | --- | --- |');
  const shareWhere = (name, has) => { const list = rows.filter((r) => Boolean(r.x[name]) === has); return share(list.filter((r) => r.wrong).length, list.length); };
  for (const name of [...names].sort((a, b) => w[index.get(b)] - w[index.get(a)])) {
    const wi = w[index.get(name)];
    say(`| ${name} | ${wi.toFixed(2)} | ${Math.exp(wi).toFixed(2)} | ${rows.filter((r) => r.x[name]).length} | ${shareWhere(name, true)} | ${shareWhere(name, false)} |`);
  }
  say(`| (bias) | ${w[names.length].toFixed(2)} | | | | |`, '');

  const examples = exampleFeatures().map((features) => ({ features, risk: predict(w, sparse(features, index)) }));
  const model = {
    about: 'Learned by lab/risk.js from simulated households voiced by computer; see docs/risk.md. Gives a risk from 0 to 1 that a green answer is wrong.',
    households: homes.length,
    answers: rows.length,
    wrong: now.silent,
    lambda,
    threshold,
    bias: w[names.length],
    weights: Object.fromEntries(names.map((n) => [n, w[index.get(n)]])),
    examples,
  };
  fs.writeFileSync(WEIGHTS, `${JSON.stringify(model, null, 1)}\n`);
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(run(process.argv[2]));
