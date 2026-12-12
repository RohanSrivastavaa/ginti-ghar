// Learns the risk score in public/risk.js from the lab's scored households, and measures
// whether it helps. It reads the saved sheets, transcripts and score files, and calls no API.
//   node lab/risk.js [runs folder]
// The runs folder defaults to lab/runs. It writes public/risk-weights.json and prints the
// numbers that docs/risk.md explains.
//
// One row per answer that the key scores right or wrong. The model learns only from the
// answers that were green: those passed Claude's own "sure", the quote check and the number
// checks, so what is left to learn is which of them are wrong all the same.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossChecks } from '../public/schema.js';
import { answerFeatures } from '../public/risk.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEIGHTS = path.join(HERE, '..', 'public', 'risk-weights.json');
const RUN_DAY = new Date('2026-12-10'); // the lab ran on 9 and 10 December; cross-checks turn a year into an age from this day
const FOLDS = 10;
const LAMBDAS = [0.3, 1, 3, 10, 30];
const THRESHOLDS = [0.02, 0.05, 0.1, 0.2];
const TOPS = [50, 100, 150, 200, 400];
const SHOWN = 0.1; // the threshold docs/risk.md recommends, shown question by question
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
            red: r.red, // red in the lab: Claude unsure, quote not found, or a number check failed
            clash: clashes.some((c) => c.id === person.id && c.key === r.field), // red in the app as well: answers disagree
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

// Every household goes into one of the folds, with all its versions of the talk, so a
// household is never in training and testing at once. Returns each row's risk from the
// model that did not see its household.
function crossValidate(rows, names, lambda, fold) {
  const index = new Map(names.map((n, i) => [n, i]));
  const out = new Float64Array(rows.length);
  for (let f = 0; f < FOLDS; f += 1) {
    const train = rows.filter((r) => fold.get(r.home) !== f);
    const w = fit(train.map((r) => sparse(r.x, index)), train.map((r) => Number(r.wrong)), names.length, lambda);
    rows.forEach((r, i) => { if (fold.get(r.home) === f) out[i] = predict(w, sparse(r.x, index)); });
  }
  return out;
}

const logLoss = (ps, rows) => -rows.reduce((s, r, i) => s + Math.log(r.wrong ? ps[i] : 1 - ps[i]), 0) / rows.length;

// ---------- what it would change ----------

// Silent errors, wrong answers caught, and right answers made red, for one way of marking red.
function counts(rows, red) {
  const c = { silent: 0, caught: 0, needless: 0 };
  for (const r of rows) {
    if (r.wrong) c[red(r) ? 'caught' : 'silent'] += 1;
    else if (red(r)) c.needless += 1;
  }
  return c;
}

// Each rule's counts summed over households drawn again with replacement, for 95%
// intervals. The changes are against the first rule.
function intervals(rows, rules, random) {
  const byHome = new Map();
  for (const r of rows) byHome.set(r.home, [...(byHome.get(r.home) || []), r]);
  const per = [...byHome.values()].map((list) => rules.map((rule) => counts(list, rule)));
  const draws = rules.map(() => ({ silent: [], needless: [], dSilent: [], dNeedless: [] }));
  for (let b = 0; b < RESAMPLES; b += 1) {
    const sum = rules.map(() => ({ silent: 0, needless: 0 }));
    for (let n = 0; n < per.length; n += 1) {
      per[Math.floor(random() * per.length)].forEach((c, k) => { sum[k].silent += c.silent; sum[k].needless += c.needless; });
    }
    sum.forEach((s, k) => {
      draws[k].silent.push(s.silent);
      draws[k].needless.push(s.needless);
      draws[k].dSilent.push(s.silent - sum[0].silent);
      draws[k].dNeedless.push(s.needless - sum[0].needless);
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
  const rows = all.filter((r) => !r.red); // green in the lab
  const names = [...new Set(rows.flatMap((r) => Object.keys(r.x)))].sort();
  const homes = [...new Set(all.map((r) => r.home))];
  const random = seeded(SEED);
  const shuffled = homes.map((h) => [random(), h]).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
  const fold = new Map(shuffled.map((h, i) => [h, i % FOLDS]));
  const out = [];
  const say = (...lines) => out.push(...lines);

  say('# Risk model: lab numbers', '');
  say(`${homes.length} households, ${new Set(all.map((r) => `${r.home} ${r.arm}`)).size} runs, ${all.length} scored answers (${unpaired} more could not be paired with a person on the sheet and are left out).`);
  say(`Green in the lab: ${rows.length}, of which ${rows.filter((r) => r.wrong).length} wrong. Red in the lab: ${all.length - rows.length}, of which ${all.filter((r) => r.red && r.wrong).length} wrong.`, '');

  // The penalty is chosen by how well each household's answers are predicted by a model that did not see it.
  say('## Penalty', '', '| lambda | held-out log loss |', '| --- | --- |');
  let best = null;
  for (const lambda of LAMBDAS) {
    const loss = logLoss(crossValidate(rows, names, lambda, fold), rows);
    say(`| ${lambda} | ${loss.toFixed(5)} |`);
    if (!best || loss < best.loss) best = { lambda, loss };
  }
  const lambda = best.lambda;
  const ys = rows.map((r) => r.wrong);
  // The same model with fewer facts, to see what each kind of fact adds.
  const heldOut = (keep) => crossValidate(rows.map((r) => ({ ...r, x: Object.fromEntries(Object.entries(r.x).filter(([n]) => keep(n))) })), names.filter(keep), lambda, fold);
  const held = heldOut(() => true);
  const variants = [
    ['Every fact', held],
    ['Every fact but the five chosen after reading the errors', heldOut((n) => !CHOSEN_LATER.includes(n))],
    ['The question alone', heldOut((n) => n.startsWith('field:'))],
  ];
  const rate = ys.filter(Boolean).length / ys.length;
  say('', `Chosen: lambda ${lambda}, used for every model below.`, '');
  say('## How well it ranks green answers (held-out households)', '', '0.5 is a coin toss.', '');
  say('| Model | Area under the ROC curve | Log loss |', '| --- | --- | --- |');
  for (const [name, ps] of variants) say(`| ${name} | ${auc([...ps], ys).toFixed(3)} | ${logLoss(ps, rows).toFixed(5)} |`);
  say(`| One rate for every answer | 0.500 | ${logLoss(rows.map(() => rate), rows).toFixed(5)} |`, '');

  // If the model may turn only K more answers red, the K riskiest green ones: how many of them are wrong.
  say('## Wrong answers among the K riskiest green answers (held-out households)', '');
  say(`| Model | ${TOPS.map((k) => `K = ${k}`).join(' | ')} |`, `| --- | ${TOPS.map(() => '---').join(' | ')} |`);
  const tieBreak = seeded(SEED + 2);
  for (const [name, ps] of variants) {
    // Answers with the same risk come in a random order, so no household is first by its name.
    const order = [...ps].map((p, i) => [p, rows[i].wrong, tieBreak()]).sort((a, b) => b[0] - a[0] || a[2] - b[2]);
    say(`| ${name} | ${TOPS.map((k) => order.slice(0, k).filter(([, wrong]) => wrong).length).join(' | ')} |`);
  }
  say('');

  // Every scored answer, red or green, with its held-out risk (a red answer stays red whatever its risk).
  const riskOf = new Map(rows.map((r, i) => [r, held[i]]));
  const today = (r) => r.red || r.clash;
  const rules = [
    ['Today', today],
    ['Today plus one written rule: a plain class for someone at school', (r) => today(r) || Boolean(r.x.edu_plain_studying)],
    ...THRESHOLDS.map((t) => [`Today plus model, risk ${t} or more`, (r) => today(r) || riskOf.get(r) >= t]),
  ];
  const ci = intervals(all, rules.map(([, rule]) => rule), seeded(SEED + 1));
  say('## What it would change (all runs, held-out households)', '');
  say(`Today is what the lab marked red (Claude unsure, quote not found, a number check failed) plus the cross-checks in schema.js, run on each final sheet. The cross-checks found ${all.filter((r) => r.clash).length} scored answers that disagree with another, ${all.filter((r) => r.clash && !r.red).length} of them green.`, '');
  say('Counts are answers summed over every run. Intervals (95%) come from drawing households again with replacement; the change is against today.', '');
  say('| Rule | Silent errors (wrong, green) | Wrong caught | Right but red | Change in silent errors | Change in right but red |', '| --- | --- | --- | --- | --- | --- |');
  const now = counts(all, today);
  rules.forEach(([name, rule], k) => {
    const c = counts(all, rule);
    const r = (key) => ` (${ci[k][key][0]}–${ci[k][key][1]})`;
    say(`| ${name} | ${c.silent}${r('silent')} | ${c.caught} | ${c.needless}${r('needless')} | ${k ? `${c.silent - now.silent}${r('dSilent')}` : ''} | ${k ? `+${c.needless - now.needless}${r('dNeedless')}` : ''} |`);
  });
  say('');

  say(`## What the model turns red at risk ${SHOWN} or more, by question`, '', '| Question | Green answers | Turned red | Of them wrong | Silent errors left |', '| --- | --- | --- | --- | --- |');
  for (const field of [...new Set(rows.map((r) => r.field))]) {
    const list = rows.filter((r) => r.field === field && !today(r));
    const on = list.filter((r) => riskOf.get(r) >= SHOWN);
    if (on.length) say(`| ${field} | ${list.length} | ${on.length} | ${on.filter((r) => r.wrong).length} | ${list.filter((r) => r.wrong).length - on.filter((r) => r.wrong).length} |`);
  }
  const turned = rows.filter((r) => !today(r) && riskOf.get(r) >= SHOWN);
  const kinds = [['are a plain class for someone at school', (r) => r.x.edu_plain_studying], ['name two kinds of work', (r) => !r.x.edu_plain_studying && r.x.two_works], ['are something else', (r) => !r.x.edu_plain_studying && !r.x.two_works]];
  say('', `Of the ${turned.length} answers turned red, ${kinds.map(([what, is]) => `${turned.filter(is).length} ${what} (${turned.filter((r) => is(r) && r.wrong).length} wrong)`).join(', ')}.`, '');

  say('## By version of the talk', '', `| Version | Answers | Silent errors today | ${THRESHOLDS.map((t) => `At ${t}: silent, added reds`).join(' | ')} |`, `| --- | --- | --- | ${THRESHOLDS.map(() => '---').join(' | ')} |`);
  for (const arm of [...new Set(all.map((r) => r.arm))]) {
    const list = all.filter((r) => r.arm === arm);
    const before = counts(list, today);
    say(`| ${arm} | ${list.length} | ${before.silent} | ${THRESHOLDS.map((t) => { const c = counts(list, (r) => today(r) || riskOf.get(r) >= t); return `${c.silent}, +${c.needless - before.needless}`; }).join(' | ')} |`);
  }
  say('');

  say('## Calibration (green answers, held-out households)', '', '| Risk | Answers | Average risk | Share wrong | Wrong |', '| --- | --- | --- | --- | --- |');
  const edges = [0, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.4, 1.0001];
  for (let b = 0; b < edges.length - 1; b += 1) {
    const inBin = rows.map((r, i) => [r, held[i]]).filter(([, p]) => p >= edges[b] && p < edges[b + 1]);
    if (!inBin.length) continue;
    const wrong = inBin.filter(([r]) => r.wrong).length;
    say(`| ${edges[b]}–${Math.min(edges[b + 1], 1)} | ${inBin.length} | ${pct(inBin.reduce((s, [, p]) => s + p, 0) / inBin.length)} | ${share(wrong, inBin.length)} | ${wrong} |`);
  }
  say('');

  // The model kept: trained on every green answer. Weights are rounded before the examples are scored, so the file and the examples agree exactly.
  const index = new Map(names.map((n, i) => [n, i]));
  const w = fit(rows.map((r) => sparse(r.x, index)), ys.map(Number), names.length, lambda).map((v) => Math.round(v * 1e4) / 1e4);
  say('## The facts and their weights (model trained on every green answer)', '');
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
    wrong: rows.filter((r) => r.wrong).length,
    lambda,
    bias: w[names.length],
    weights: Object.fromEntries(names.map((n) => [n, w[index.get(n)]])),
    examples,
  };
  fs.writeFileSync(WEIGHTS, `${JSON.stringify(model, null, 1)}\n`);
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(run(process.argv[2]));
