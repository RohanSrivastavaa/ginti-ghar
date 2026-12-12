// How likely a green answer is to be wrong all the same. A small model, learned in the test
// lab (lab/risk.js, explained in docs/risk.md), weighs plain facts the app already has about
// an answer: which question it is, how it is written, how many of the person's other
// answers are red, and how the talk was heard. It never changes an answer: an answer it
// finds risky turns red for the enumerator to check (markRisky).
import { FIELDS, needsReview, setReview, looksWrong, crossChecks } from './schema.js';

const NAMES = ['name', 'spouse_name', 'father_name', 'mother_name'];
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const LETTERS = /[\p{L}\p{M}]/gu;

// Each fact about one answer, as a number from 0 to 1, keyed by name. Facts that are 0 are
// left out. `persons` is the whole sheet, `heard` is everything heard at this household so
// far, `how` is { engine: 'scribe', 'local' or 'script', labels: true when voices were told
// apart }, and `clashes` is what crossChecks() in schema.js found on the sheet.
export function answerFeatures({ person, key, persons, heard = '', how = {}, clashes = [] }) {
  const value = String(person[key] ?? '').trim();
  const passed = value.split('(')[0]; // for schooling, what is in brackets is being studied, not passed
  const red = (p, f) => needsReview(p, f.key) || looksWrong(f, p[f.key]);
  const others = FIELDS.filter((f) => f.key !== key && filled(person[f.key]));
  const sheet = persons.flatMap((p) => FIELDS.filter((f) => filled(p[f.key])).map((f) => red(p, f)));
  const clashed = (k) => clashes.some((c) => c.id === person.id && c.key === k);
  const talk = String(heard).replace(/\[[^\]]*\]/g, ' ');
  const letters = talk.match(LETTERS) || [];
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
    clash: clashed(key),
    person_clash: others.some((f) => clashed(f.key)),
    person_red_share: others.length ? others.filter((f) => red(person, f)).length / others.length : 0,
    unnamed: !filled(person.name) || person.name.trim().startsWith('('),
    child: /^\d{1,3}$/.test(String(person.age ?? '').trim()) && Number(person.age) < 18,
    head: String(person.relation ?? '').trim().toLowerCase() === 'head',
    home_red_share: sheet.length ? sheet.filter(Boolean).length / sheet.length : 0,
    big_home: persons.length >= 6,
    heard_scribe: how.engine === 'scribe',
    heard_local: how.engine === 'local',
    no_voice_labels: !how.labels,
    latin_share: letters.length ? letters.filter((c) => /[a-z]/i.test(c)).length / letters.length : 0,
    correction_said: /nahi,? nahi|nahin,? nahin|नहीं,? नहीं|नही,? नही|ਨਹੀਂ,? ਨਹੀਂ|galat|गलत|ਗਲਤ|sorry|सॉरी|matlab|मतलब|ਮਤਲਬ/i.test(talk),
  };
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Number(v)]).filter(([, v]) => v !== 0));
}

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

// Turns red each green answer whose risk is at least the model's threshold. The model was
// measured on finished sheets, so the whole sheet is scored again after each stretch of talk
// (docs/risk.md). `sourceOf(person, key)` is where the app has an answer from (state.sources
// in app.js). Only answers heard in the talk are scored, never one typed in by hand or filled
// from a family link. What the model found is kept with that source as `risk`: { fact, ok }.
// - An answer the enumerator has checked stays checked for as long as it stays the same. A
//   new value comes with a new source.
// - A red mark the model put there is taken off again when the risk falls, unless the
//   enumerator has checked it or a cross-check has marked it too.
// With no model, nothing changes. Returns the new sheet, and each `risk` to keep with its
// source as { id, key, risk }; a null risk is one to drop.
export function markRisky(persons, { model, heard = '', how = {}, sourceOf }) {
  if (!model) return { persons, risks: [] };
  const next = persons.map((p) => ({ ...p }));
  // The facts are worked out with the model's own red marks taken off, so one mark does not
  // raise the risk of the answers around it.
  const mine = (p, key) => { const was = sourceOf(p, key)?.risk; return Boolean(was && !was.ok && needsReview(p, key)); };
  const seen = next.map((p) => ({ ...p, review: p.review?.filter((key) => !mine(p, key)) }));
  const clashes = crossChecks(seen);
  const risks = [];
  next.forEach((p, i) => {
    for (const field of FIELDS) {
      const key = field.key;
      const source = sourceOf(p, key);
      if (!filled(p[key]) || !source?.turns) continue;
      const was = source.risk;
      if (was?.ok) continue;
      if (was && !needsReview(p, key)) { risks.push({ id: p.id, key, risk: { ...was, ok: true } }); continue; } // the enumerator checked it
      if (!was && (needsReview(p, key) || looksWrong(field, p[key]))) continue; // red already
      const features = answerFeatures({ person: seen[i], key, persons: seen, heard, how, clashes });
      const high = risk(features, model) >= model.threshold;
      if (high && !was) {
        setReview(p, key, true);
        risks.push({ id: p.id, key, risk: { fact: reasonOf(features, model), ok: false } });
      } else if (!high && was && !p.clash?.[key]) {
        setReview(p, key, false);
        risks.push({ id: p.id, key, risk: null });
      }
    }
  });
  return { persons: next, risks };
}

// Why the model turned an answer red, while it is red for that reason: { fact }, or null.
export const riskyOf = (person, key, source) => (source?.risk && !source.risk.ok && needsReview(person, key) ? source.risk : null);
