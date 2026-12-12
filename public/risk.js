// How likely a green answer is to be wrong all the same. A small model, learned in the test
// lab (lab/risk.js, explained in docs/risk.md), weighs plain facts the app already has about
// an answer: which question it is, how it is written, how many of the person's other
// answers are red, and how the talk was heard. It never changes an answer: an answer it
// finds risky turns red for the enumerator to check (markRisky).
import { FIELDS, hasBaselineReview, isConfirmed, looksWrong, crossChecks, scoredRiskOf } from './schema.js';

const NAMES = ['name', 'spouse_name', 'father_name', 'mother_name'];
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const LETTERS = /[\p{L}\p{M}]/gu;

// Red from the app's own checks is what the model learned from.
function memberFacts(person, clashed) {
  const answers = FIELDS.filter((f) => filled(person[f.key]));
  const red = new Set(answers.filter((f) => hasBaselineReview(person, f.key) || looksWrong(f, person[f.key])).map((f) => f.key));
  return {
    count: answers.length, red, clashed,
    filledClashes: answers.filter((f) => clashed.has(f.key)).length,
    unnamed: !filled(person.name) || person.name.trim().startsWith('('),
    child: /^\d{1,3}$/.test(String(person.age ?? '').trim()) && Number(person.age) < 18,
    head: String(person.relation ?? '').trim().toLowerCase() === 'head',
  };
}

function sharedFacts(members, heard, how) {
  const count = members.reduce((sum, m) => sum + m.count, 0);
  const red = members.reduce((sum, m) => sum + m.red.size, 0);
  const talk = String(heard).replace(/\[[^\]]*\]/g, ' ');
  const letters = talk.match(LETTERS) || [];
  return {
    home_red_share: count ? red / count : 0,
    big_home: members.length >= 6,
    heard_scribe: how.engine === 'scribe',
    heard_local: how.engine === 'local',
    no_voice_labels: !how.labels,
    latin_share: letters.length ? letters.filter((c) => /[a-z]/i.test(c)).length / letters.length : 0,
    correction_said: /nahi,? nahi|nahin,? nahin|नहीं,? नहीं|नही,? नही|ਨਹੀਂ,? ਨਹੀਂ|galat|गलत|ਗਲਤ|sorry|सॉरी|matlab|मतलब|ਮਤਲਬ/i.test(talk),
  };
}

// Each fact about one answer, as a number from 0 to 1. The lab uses the same
// feature calculation as the app, with the sheet and transcript as inputs.
export function answerFeatures({ person, key, persons, heard = '', how = {}, clashes = [] }) {
  const member = (p) => memberFacts(p, new Set(clashes.filter((c) => c.id === p.id).map((c) => c.key)));
  return featuresOf(person, key, member(person), sharedFacts(persons.map(member), heard, how));
}

function featuresOf(person, key, member, shared) {
  const value = String(person[key] ?? '').trim();
  const passed = value.split('(')[0]; // for schooling, what is in brackets is being studied, not passed
  const others = member.count - Number(Boolean(value));
  const clash = member.clashed.has(key);
  const x = {
    [`field:${key}`]: 1,
    // The census wants the main work only, so two kinds of work in one answer may be one too many.
    two_works: ['occupation', 'industry'].includes(key) && /,|\band\b|\balso\b|&|\/|\+/i.test(value),
    // Someone at school now has passed the class before the one they are in. A plain
    // "Class 9" for them may be the class they are in.
    edu_plain_studying: key === 'education_level' && !value.includes('(') && person.attending === 'attending',
    // "B.Sc. second year" is the course being studied, and the level passed is Class 12.
    edu_course_year: key === 'education_level' && /\b(year|studying|pursuing|sem(ester)?)\b/i.test(passed),
    one_language: key === 'other_languages' && !/,|\band\b|&|\//i.test(value) && !/^(none|not stated)$/i.test(value),
    name_one_word: NAMES.includes(key) && !value.startsWith('(') && value.split(/\s+/).length === 1,
    not_stated: /^(not stated|none|unknown|don'?t know)$/i.test(value),
    long_value: value.split(/\s+/).length >= 4,
    brackets: value.includes('('),
    clash,
    person_clash: member.filledClashes > Number(clash && Boolean(value)),
    person_red_share: others ? (member.red.size - Number(member.red.has(key))) / others : 0,
    unnamed: member.unnamed,
    child: member.child,
    head: member.head,
    ...shared,
  };
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Number(v)]).filter(([, v]) => v !== 0));
}

// Whether a weights file can be used: a bias, a threshold between 0 and 1, and a number for
// every weight. Anything else, such as an empty or cut-off file, counts as no model at all.
export const usable = (model) => Boolean(model) && Number.isFinite(model.bias)
  && Number.isFinite(model.threshold) && model.threshold > 0 && model.threshold < 1
  && Boolean(model.weights) && typeof model.weights === 'object'
  && !Array.isArray(model.weights) && Object.values(model.weights).every(Number.isFinite);

// The risk, from 0 to 1, that an answer with these facts is wrong. `model` is
// public/risk-weights.json: a weight for each fact, and a bias for when none is there.
export function risk(features, model) {
  let z = model.bias;
  for (const [name, v] of Object.entries(features)) z += (model.weights[name] ?? 0) * v;
  return 1 / (1 + Math.exp(-z));
}

// The facts that have a sentence for the enumerator ("r.<fact>" in i18n.js).
const REASONS = ['edu_plain_studying', 'edu_course_year', 'two_works', 'one_language', 'name_one_word', 'long_value'];

// Why an answer is risky: of the facts with a sentence, the one that adds most to its risk,
// or 'other' when none of them adds anything.
export function reasonOf(features, model) {
  let best = 'other';
  let most = 0;
  for (const name of REASONS) {
    const part = (model.weights[name] ?? 0) * (features[name] ?? 0);
    if (part > most) [best, most] = [name, part];
  }
  return best;
}

// The result stays with the answer so its reason can still be shown when the
// household is reopened. The inputs used to reuse a result live only in memory.
const scoredWith = new WeakMap();

export function riskyOf(person, key) {
  const score = scoredRiskOf(person, key);
  return score?.fact && !isConfirmed(person, key) ? score : null;
}

// Only answers heard in the visit can get a new score. Baseline red answers are
// already covered, but a previous score can still be refreshed as the sheet changes.
export function markRisky(persons, { model, heard = '', how = {}, sourceOf }) {
  if (!usable(model)) return { persons, scored: [] };
  const clashes = new Map();
  for (const { id, key } of crossChecks(persons)) {
    if (!clashes.has(id)) clashes.set(id, new Set());
    clashes.get(id).add(key);
  }
  const members = persons.map((p) => memberFacts(p, clashes.get(p.id) || new Set()));
  const shared = sharedFacts(members, heard, how);
  const sharedInputs = JSON.stringify(shared);
  const scored = [];
  const next = persons.map((person, i) => {
    const member = members[i];
    const inputs = JSON.stringify([sharedInputs, member.count, [...member.red], [...member.clashed],
      member.filledClashes, member.unnamed, member.child, member.head]);
    let revised = person;
    for (const { key } of FIELDS) {
      const previous = scoredRiskOf(person, key);
      if (!filled(person[key]) || isConfirmed(person, key) || !sourceOf(person, key)?.turns?.length) continue;
      if (!previous && member.red.has(key)) continue;
      const attending = key === 'education_level' && person.attending === 'attending';
      const used = previous && scoredWith.get(previous);
      if (used?.model === model && used.inputs === inputs && used.attending === attending) continue;
      const features = featuresOf(person, key, member, shared);
      const high = risk(features, model) >= model.threshold;
      const score = { value: person[key], fact: high ? reasonOf(features, model) : null };
      scoredWith.set(score, { model, inputs, attending });
      if (revised === person) revised = { ...person, risky: { ...person.risky } };
      revised.risky[key] = score;
      if (high && !previous?.fact) delete revised.approved;
      scored.push({ id: person.id, key });
    }
    return revised;
  });
  return { persons: scored.length ? next : persons, scored };
}
