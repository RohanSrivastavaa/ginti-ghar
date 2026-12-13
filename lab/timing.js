// How much time talking saves over typing, as a model: a keystroke-level estimate for the
// lab's made-up households, not a measurement of a real visit. It reads the answer keys and
// score files and calls no API.
//   node lab/timing.js [--from <households folder>] [--form said] [--show h001]
// The households folder defaults to lab/runs/households. `--form said` counts only the
// answers each script gives, instead of the whole form. `--show` prints one household's
// counts and seconds, for working the arithmetic by hand. docs/timing.md explains the numbers.
//
// Both ways, the enumerator has the same conversation with the family.
// Typing: the enumerator fills a standard manual phone census form with the same 40 questions
// and 7 sections, and only part of that typing can happen while the family talks.
// Ginti: the app fills the sheet from the conversation, and the enumerator checks each red
// answer (after family links and consistency checks), types missing or wrong answers in the
// per-field answer box, adds any missed member via the conversation box, removes extra people,
// and approves each member.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENUMS, FIELDS, SECTIONS, linkFamily, looksWrong, markClashes, needsReview, requiredFor } from '../public/schema.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Published figures, in seconds unless named otherwise. Each setting takes every figure one way:
// `forTyping` the way that makes typing look best, `forGinti` the way that makes Ginti look best.
// - typingWpm: Palin et al., "How do people type on mobile devices? Observations from a study
//   with 37,000 volunteers", MobileHCI 2019, https://doi.org/10.1145/3338286.3340120, Table 4:
//   36.2 words a minute on average, 39.6 for ages 10 to 19 (the fastest), 28.9 for ages 40 to 49.
//   A word is five characters.
// - tap: one finger tap on a phone screen, Bi, Li and Zhai, "FFitts law: modeling finger touch
//   with Fitts' law", CHI 2013, https://doi.org/10.1145/2470654.2466180, Table 4: 0.385 s for a
//   7.2 mm target 20 mm away, 0.430 s for one 30 mm away, 0.462 s for a 4.8 mm target 30 mm away.
// - mental: the keystroke-level model's pause to think or find something on the screen: 1.35 s in
//   Card, Moran and Newell, CACM 1980, https://doi.org/10.1145/358886.358895, kept for phones by
//   Holleis et al., CHI 2007, https://doi.org/10.1145/1240624.1240851. Kieras's guide recommends
//   1.2 s: https://www.cs.umd.edu/~golbeck/INST631/KSM.pdf
// - speechWpm: words a minute of conversation, both sides, over the whole call: 196 on average
//   and 111 in the slowest call of English Switchboard, Yuan, Liberman and Cieri, Interspeech 2006,
//   https://www.ldc.upenn.edu/sites/default/files/interspeech2006-towards-integrated-understanding.pdf
//   150 is our own central value, for a doorstep talk with a stranger.
// Our assumptions, with no published figure behind them:
// - overlap: the share of the typing done while the family is still talking.
// - reask: whether an answer typed by hand in Ginti is asked again first.
// Measured in the lab:
// - heard: the version of the lab visit whose red and missed answers Ginti leaves to check. The
//   score files count them for the script, read as written, for all households. Audio left more,
//   and that is applied as a factor measured on the households voiced both ways (audioFactors):
//   `scribe-home` is speech to text on audio with home noise, `local-home` the app's own server
//   model on the same audio, the version that left the most.
export const SETTINGS = {
  forTyping: { typingWpm: 39.6, tap: 0.385, mental: 1.2, speechWpm: 111, overlap: 0.5, reask: true, heard: 'local-home' },
  central: { typingWpm: 36.2, tap: 0.43, mental: 1.35, speechWpm: 150, overlap: 0.25, reask: true, heard: 'scribe-home' },
  forGinti: { typingWpm: 28.9, tap: 0.462, mental: 1.35, speechWpm: 196, overlap: 0, reask: false, heard: 'script' },
};

// Answers no script in the lab ever gives, or gives once for the whole house, stood in for when
// a member's script does not give them. The scripts give one mobile number a household, so the
// other members are taken to have none. A voter ID (EPIC) number has 10 characters.
export const STAND_INS = {
  nationality: 'Indian',
  permanent_address: 'same as here',
  bank_accounts: '1',
  voter_id: 'ABC1234567',
  passport: 'none',
  mobile: 'none',
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

// How long a typical typed answer to each question is: the median length of that answer
// across all the answer keys. It stands in for an answer a member's script does not give.
export function typicalLengths(keys) {
  const lengths = new Map();
  for (const member of keys.flat()) {
    for (const { field, value } of member.answers) lengths.set(field, [...(lengths.get(field) || []), String(value).length]);
  }
  return new Map([...lengths].map(([field, list]) => [field, median(list)]));
}

// The answers on one member's form, each with how many characters typing it takes.
// The full form asks every question schema.js asks of this member, given what the key says
// about them, and any other question the key answers. `said` keeps only the key's answers.
export function formAnswers(member, typical, form = 'full') {
  const said = Object.fromEntries(member.answers.map((a) => [a.field, String(a.value)]));
  const fields = form === 'said' ? Object.keys(said) : [...new Set([...requiredFor(said).map((f) => f.key), ...Object.keys(said)])];
  const chars = (field) => (field in said ? said[field].length : field in STAND_INS ? STAND_INS[field].length : typical.get(field) ?? 0);
  return fields.map((field) => ({ field, chars: chars(field) }));
}

// What filling answers by hand takes: a question with two or three options shown is one tap
// (yes or no, male, female or other), one with more is a pick from a list, and anything else
// is typed character by character.
export function entryCounts(answers) {
  const counts = { fields: 0, texts: 0, chars: 0, taps: 0, lists: 0 };
  for (const { field, chars } of answers) {
    counts.fields += 1;
    const options = ENUMS[field]?.length;
    if (!options) {
      counts.texts += 1;
      counts.chars += chars;
    } else if (options <= 3) counts.taps += 1;
    else counts.lists += 1;
  }
  return counts;
}

// The form shows each member's questions under the headings in SECTIONS, one screen each.
const sectionOf = (field) => SECTIONS.filter((s) => s.from <= FIELDS.find((f) => f.key === field).q).length;
export const screensOf = (answers) => new Set(answers.map((a) => sectionOf(a.field))).size;

// Everything typing the household's form takes: its members, the screens moved through, and the answers.
export function typedCounts(key, typical, form = 'full') {
  const forms = key.map((member) => formAnswers(member, typical, form));
  return { members: key.length, screens: forms.reduce((sum, f) => sum + screensOf(f), 0), ...entryCounts(forms.flat()) };
}

// Red answers as the app computes them: after family links and consistency checks,
// counting every field on matched members that needs review or has a wrong digit length.
export function appReds(persons, extraNames = []) {
  const extra = [...extraNames];
  let total = 0;
  // Extra people are named as on the sheet, before a family link adds a surname.
  for (const [i, person] of markClashes(linkFamily(persons)).entries()) {
    const at = extra.indexOf(persons[i].name);
    if (at >= 0) {
      extra.splice(at, 1);
      continue;
    }
    total += FIELDS.filter((f) => needsReview(person, f.key) || looksWrong(f, person[f.key])).length;
  }
  return total;
}

// What is left for the enumerator once Ginti has filled the sheet, from a lab score file
// and (when available) the saved app sheet: red answers to check, answers left empty or
// wrong to type in the answer box, people the app added who are not in the house, and
// members it missed (who must be introduced via the conversation box before filling fields).
export function gintiCounts(rows, sheet = null) {
  const toType = rows.filter((r) => r.outcome === 'empty' || r.outcome === 'wrong red').map((r) => ({ field: r.field, chars: String(r.want).length }));
  const extraNames = rows.filter((r) => r.outcome === 'extra person').map((r) => r.got);
  const red = sheet ? appReds(sheet.persons, extraNames) : rows.filter((r) => ['right red', 'wrong red', 'extra red'].includes(r.outcome)).length;
  const missed = [...new Set(rows.filter((r) => r.personFound === false).map((r) => r.member))];
  const missedChars = missed.reduce((sum, member) => {
    const nameRow = rows.find((r) => r.personFound === false && r.member === member && r.field === 'name');
    return sum + String(nameRow?.want ?? member ?? '').length;
  }, 0);
  return {
    red,
    toType: entryCounts(toType),
    extraPersons: extraNames.length,
    missedMembers: missed.length,
    missedChars,
  };
}

export const charSeconds = (s) => 60 / (s.typingWpm * 5);

// Filling answers by hand: for each, a tap to open it and a moment to think; then a typed
// answer's characters and a tap to save it, one tap on an option, or a look along a list and a tap.
export function entrySeconds(c, s) {
  return c.fields * (s.tap + s.mental) + c.texts * s.tap + c.chars * charSeconds(s) + c.taps * s.tap + c.lists * (s.mental + s.tap);
}

// Typing the whole form: for each member a tap to add them and a moment to think, a swipe
// (timed as a tap) to each new screen, and every answer.
export const typedSeconds = (t, s) => t.members * (s.tap + s.mental) + t.screens * s.tap + entrySeconds(t, s);

// The enumerator's own work in Ginti. Each member is approved: a tap to open their card,
// a scroll and glance at each section heading on it, and a tap on Approve. Each red answer
// is opened, looked at and confirmed. Each answer left empty or wrong is typed or picked in
// the per-field answer box, after being asked again when `reask` is set. A person who is not
// in the house is removed and confirmed. The app has no tap-to-add-member button, so a missed
// member is typed into the conversation box (`#typeBox`: open talk panel, tap box and think,
// type name, tap Add, close talk panel) so Claude creates their card, and their fields are
// then filled in the answer box. `scale` stretches answer-by-answer work to the whole form,
// and `factors` stretches each kind of work as audio did in the lab.
export function gintiSeconds(t, g, s, { scale = 1, askSeconds = 0, factors = { red: 1, toType: 1, people: 1 }, redSeconds } = {}) {
  const approve = t.members * 2 * s.tap + t.screens * (s.tap + s.mental);
  const perRed = redSeconds ?? (2 * s.tap + s.mental);
  const check = factors.red * g.red * perRed;
  const type = factors.toType * (entrySeconds(g.toType, s) + (s.reask ? g.toType.fields * askSeconds : 0));
  const missed = g.missedMembers * (4 * s.tap + s.mental) + (g.missedChars ?? 0) * charSeconds(s);
  const people = factors.people * (g.extraPersons * (2 * s.tap + s.mental) + missed);
  return approve + scale * (check + type) + people;
}

// One household under one setting, in seconds. The script only gives some of the form's answers,
// so its conversation is stretched to the whole form at the same talk per answer, and Ginti's
// checking/typing on unobserved fields is scaled by `unobservedRate` relative to observed fields.
// Typing done while the family talks is not counted twice, but no more of it than the talk lasts.
// `factors` holds audioFactors for each version of the visit heard as audio.
export function visitSeconds(home, s, factors = {}, { unobservedRate = 1, redSeconds } = {}) {
  const scaleTalk = home.formFields / home.saidFields;
  const scale = 1 + unobservedRate * (scaleTalk - 1);
  const askSeconds = (hWordsPerField(home) / s.speechWpm) * 60;
  const talk = scaleTalk * home.words / s.speechWpm * 60;
  const entry = typedSeconds(home.typed, s);
  const typed = talk + entry - Math.min(s.overlap * entry, talk);
  const ginti = talk + gintiSeconds(home.typed, home.ginti.script, s, { scale, askSeconds, factors: factors[s.heard], redSeconds });
  return { talk, entry, typed, ginti };
}

const hWordsPerField = (home) => home.words / home.saidFields;

// How much more checking Ginti left when the lab heard one version of the visit as audio than
// when it read the script, summed over the households scored both ways, for each kind of work.
export function audioFactors(homes, arm) {
  const parts = { red: (g) => g.red, toType: (g) => g.toType.fields, people: (g) => g.extraPersons + g.missedMembers };
  const voiced = homes.filter((home) => home.ginti[arm]);
  const sum = (version, part) => voiced.reduce((total, home) => total + part(home.ginti[version]), 0);
  return Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, sum('script', part) ? sum(arm, part) / sum('script', part) : 1]));
}

export const sizeGroup = (members) => (members >= 5 ? '5+' : String(members));

// Average minutes per household in each size group and overall, under one setting.
// The share saved is the time saved over the time typing takes, both summed over the group.
export function summarize(homes, s, factors = {}, options = {}) {
  const groups = new Map(['1', '2', '3', '4', '5+', 'all'].map((g) => [g, []]));
  for (const home of homes) {
    const v = visitSeconds(home, s, factors, options);
    groups.get(sizeGroup(home.typed.members)).push(v);
    groups.get('all').push(v);
  }
  return new Map([...groups].map(([group, visits]) => {
    const total = (part) => visits.reduce((sum, v) => sum + v[part], 0);
    const minutes = (part) => (visits.length ? total(part) / visits.length / 60 : null);
    const typed = minutes('typed');
    const ginti = minutes('ginti');
    return [group, { households: visits.length, talk: minutes('talk'), typed, ginti, saved: visits.length ? typed - ginti : null, share: visits.length ? 1 - total('ginti') / total('typed') : null }];
  }));
}

// ---------- reading the lab ----------

const AUDIO_ARMS = ['scribe-home', 'scribe-far', 'local-home'];

// Words said by people in the conversation. A TV in the room is left out.
export const wordsSaid = (lines) => lines.filter((l) => l.speaker !== 'TV').reduce((sum, l) => sum + l.text.split(/\s+/).filter(Boolean).length, 0);

export function readHomes(from, form = 'full') {
  const raw = fs.readdirSync(from).filter((h) => fs.existsSync(path.join(from, h, 'score-script.json'))).sort().map((id) => {
    const read = (name) => JSON.parse(fs.readFileSync(path.join(from, id, name), 'utf8'));
    const arms = ['script', ...AUDIO_ARMS].filter((arm) => fs.existsSync(path.join(from, id, `score-${arm}.json`)));
    const scores = Object.fromEntries(arms.map((arm) => [arm, read(`score-${arm}.json`)]));
    const sheets = Object.fromEntries(arms.filter((arm) => fs.existsSync(path.join(from, id, `sheet-${arm}.json`))).map((arm) => [arm, read(`sheet-${arm}.json`)]));
    return { id, household: read('household.json'), scores, sheets };
  });
  const typical = typicalLengths(raw.map((r) => r.household.key));
  return raw.map(({ id, household, scores, sheets }) => ({
    id,
    words: wordsSaid(household.lines),
    saidFields: household.key.reduce((sum, m) => sum + m.answers.length, 0),
    formFields: household.key.reduce((sum, m) => sum + formAnswers(m, typical, form).length, 0),
    typed: typedCounts(household.key, typical, form),
    ginti: Object.fromEntries(Object.entries(scores).map(([arm, rows]) => [arm, gintiCounts(rows, sheets[arm] ?? null)])),
  }));
}

const round = (n, places = 1) => (n === null ? '' : (Math.abs(n) < 0.5 / 10 ** places ? 0 : n).toFixed(places));

function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const homes = readHomes(option('--from', path.join(HERE, 'runs', 'households')), option('--form', 'full'));
  const factors = Object.fromEntries(AUDIO_ARMS.map((arm) => [arm, audioFactors(homes, arm)]));
  console.log(`${homes.length} households.`);
  for (const [arm, f] of Object.entries(factors)) console.log(`${arm}: ${homes.filter((h) => h.ginti[arm]).length} households, ${Object.entries(f).map(([k, v]) => `${k} ×${v.toFixed(2)}`).join(', ')}`);
  const sums = (part) => homes.reduce((total, h) => total + part(h), 0);
  console.log(`Members ${sums((h) => h.typed.members)}, answers said ${sums((h) => h.saidFields)}, form answers ${sums((h) => h.formFields)}, words ${sums((h) => h.words)}`);
  console.log(`Typing: ${['screens', 'fields', 'texts', 'chars', 'taps', 'lists'].map((part) => `${part} ${sums((h) => h.typed[part])}`).join(', ')}`);
  console.log(`Ginti, from the script: red ${sums((h) => h.ginti.script.red)}, to type ${sums((h) => h.ginti.script.toType.fields)} (${sums((h) => h.ginti.script.toType.chars)} characters), people added ${sums((h) => h.ginti.script.extraPersons)}, members missed ${sums((h) => h.ginti.script.missedMembers)} (${sums((h) => h.ginti.script.missedChars)} name characters)`);
  const runs = Object.fromEntries(Object.entries(SETTINGS).map(([name, s]) => [name, summarize(homes, s, factors)]));
  const empty = (n) => (n ? '' : ' (no household this size in the lab)');

  console.log('\nTime saved per household across selected scenarios: central (forTyping to forGinti).\n\n| People | Households | Saved, min | Saved, % |\n|---|---|---|---|');
  for (const [group, c] of runs.central) {
    const range = (part, times, places) => `${round(c[part] * times, places)} (${round(runs.forTyping.get(group)[part] * times, places)} to ${round(runs.forGinti.get(group)[part] * times, places)})`;
    console.log(c.households ? `| ${group} | ${c.households} | ${range('saved', 1, 1)} | ${range('share', 100, 0)} |` : `| ${group} | 0${empty(0)} | | |`);
  }
  for (const [name, run] of Object.entries(runs)) {
    console.log(`\n${name} scenario, minutes per household.\n\n| People | Talk | Typing | Ginti | Saved | Saved, % |\n|---|---|---|---|---|---|`);
    for (const [group, r] of run) if (r.households) console.log(`| ${group} | ${round(r.talk)} | ${round(r.typed)} | ${round(r.ginti)} | ${round(r.saved)} | ${round(r.share * 100, 0)} |`);
  }

  // One figure at a time at its two ends, the others central: which figures the range comes from.
  console.log('\nAll households, one figure changed at a time from central.\n\n| Figure | Set for typing | Saved, min (%) | Set for Ginti | Saved, min (%) |\n|---|---|---|---|---|');
  for (const figure of Object.keys(SETTINGS.central)) {
    const ends = ['forTyping', 'forGinti'].map((end) => {
      const r = summarize(homes, { ...SETTINGS.central, [figure]: SETTINGS[end][figure] }, factors).get('all');
      return `${SETTINGS[end][figure]} | ${round(r.saved)} (${round(r.share * 100, 0)})`;
    });
    console.log(`| ${figure} | ${ends.join(' | ')} |`);
  }

  // Extrapolation sensitivity: unobserved field error/red rate vs review time per red answer.
  const redTimes = [2.21, 5, 10, 15];
  console.log('\nExtrapolation sensitivity (central scenario), saved minutes (%): unobserved field rate vs review time per red answer.\n\n| Unobserved rate | ' + redTimes.map((r) => `${r} s/red`).join(' | ') + ' |\n|---|' + redTimes.map(() => '---').join('|') + '|');
  for (const unobservedRate of [0.5, 1, 1.5, 2]) {
    const cells = redTimes.map((redSeconds) => {
      const r = summarize(homes, SETTINGS.central, factors, { unobservedRate, redSeconds }).get('all');
      return `${round(r.saved)} (${round(r.share * 100, 0)})`;
    });
    console.log(`| ${unobservedRate}× | ${cells.join(' | ')} |`);
  }
  const show = option('--show');
  const home = homes.find((h) => h.id === show);
  if (home) {
    console.log(`\n${home.id}:`, JSON.stringify({ words: home.words, saidFields: home.saidFields, formFields: home.formFields, typed: home.typed, ginti: home.ginti.script }));
    for (const [name, s] of Object.entries(SETTINGS)) console.log(name, JSON.stringify(visitSeconds(home, s, factors)));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
