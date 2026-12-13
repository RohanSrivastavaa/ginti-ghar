import { tidyHomes, FIELDS, KEYS, ENUMS, SECTIONS, requiredFor, missingFor, looksWrong, needsReview, reviewKeys, setReview, confirmValue, forgetReviewState, scoredRiskOf, setShown, maskAadhaar, progress, applyUpdates, linkFamily, markClashes, clashOf, keepApprovals, quoteFound, askList, readback, encodeShare, decodeShare, toCsv } from './schema.js';
// Read through the module, not named above, so an older schema.js still kept on the phone
// (sw.js) cannot stop the app from starting: the sheet then shows no suggested surname.
import * as sheet from './schema.js';
import { LANGS, t, language, savedLanguage, setLanguage, rightToLeft } from './i18n.js';
import { DEMO, DEMO_HOUSE, demoShown } from './demo.js';
import { DEMO as DEMO_KN, DEMO_HOUSE as DEMO_HOUSE_KN, demoShown as demoShownKn } from './demo-kn.js';
import { SHOWCASE_HOUSE, SHOWCASE_ENUMERATOR, showcaseVisit, checkStretch } from './showcase.js';
import { recognise, labelOf, voiceOf, nameVoices, joinTurns, wordsHeard, transcriptOf, turnsIn, mainVoice, recorderType, TICK_MS, LOUD, clipCutter, vadMode, clipQueue, within, heldStore, finishedClips, withClaude, sendAgain, retryDelay, splitText, fitting, typedNumber, jsonLines, addAnswer } from './voiceprints.js';
import { markRisky, riskyOf, usable } from './risk.js';
import { scheduleHtml } from './schedule.js';
import { addQuickPreview, streamPreview, settlePreview, rollbackHeld, applyPreview } from './quick.js';
import { startLive, liveLanguage, voiceAt, handoff, startRun, taskLine } from './live.js';
import qrcode from '/vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const INTRO_MAX_SECONDS = 10;
const INTRO_MIN_SECONDS = 2; // a shorter sample is not enough to recognise a voice
const GAP_SECONDS = 2;       // silence between the introduction and a clip, so they come back as separate lines
const RATE = 16000;          // samples per second of the audio sent when voices are told apart
const CONTEXT_CHARS = 700; // how much earlier conversation Claude gets, to follow the thread
const SLOW_MS = 15000; // a wait for Claude longer than this is said on screen, so a slow network does not look like a frozen app
// On a crowded network a request can stall without failing, and nothing would come back. A
// request with no answer by these times is given up, and sent again (fill), or its clip kept
// on the phone to send again (clipRecorded). Each is longer than the server itself may take:
// it gives Claude 60 seconds and one more try, and Sarvam 25 seconds, a short wait and one more
// try, so a slow answer still on its way is never given up by the phone.
const EXTRACT_MS = 130000;
const SPEECH_MS = 60000;
const timeout = (ms) => AbortSignal.timeout?.(ms); // an older browser just waits, as before
// A clip is given this long to become text, decoding and every request included, so one that is
// stuck never holds up the clips after it (clipRecorded). Reading a clip back gets the first part.
const CLIP_MS = 75000;
const DECODE_MS = 10000;
const AGES = ['age', 'age_at_marriage']; // answers that are a number of years
const DEMO_LINE_MS = 2500; // how long a demo line stays up when its recording cannot be played
const DEMO_GAP_MS = 400;   // the pause between one demo line and the next
const DEMO_SAID_MS = 1500; // how long the last bubble stays once its line has been heard
const DEMO_LAND_S = 0.4;   // an answer lands this long after the words that gave it

const state = {
  persons: [],
  enumerator: '',  // the enumerator's name, once they have introduced themselves
  firstClip: null, // the first clip of the visit, which may turn out to be the introduction
  intro: null,     // the introduction as sound samples, kept in memory for this visit so the enumerator's voice can be recognised
  voices: [],      // each voice met in this visit, as a voiceprint (see voiceprints.js). Kept in memory only.
  introVoice: -1,  // the voice heard most in the stretch where the enumerator introduced themselves
  fresh: {},       // fields filled by the latest stretch, shown in green
  sources: {},     // for each person and field, the part of the conversation it came from and the family's exact words for it (this visit only, never saved)
  stage: '',       // what the app is doing with the last thing heard: 'heard', 'understanding', 'filled' or 'nothing'
  stageCount: 0,   // how many answers the last stretch filled
  skip: 0,         // how far the enumerator has stepped through the questions still to ask
  showTalk: false, // whether the whole conversation is open, or only its latest line
  answer: null,    // the answer opened for a closer look: { personId, key }
  open: {},        // which person cards the enumerator has opened or closed
  config: { llm: true, stt: true }, // replaced by what the server says once it answers
  listening: false,
  page: 'talk',
  lines: [],       // the conversation as heard: { who, text }, who is empty until Claude has read it
  waiting: [],     // lines heard, not yet read by Claude
  backoff: null,   // while waiting lines are to be sent again after a passing failure: { timer, tries, since } (fill)
  read: '',        // already read by Claude
  filling: false,  // a request to Claude is in flight
  preview: null,   // answers from the extraction stream, shown until the whole reply comes
  demoPart: 'talk', // then 'playing', then 'done'
  demoPaused: false,
  ready: false,    // true once the buttons have been wired up
  configured: false, // true once the server has said what this copy can do. Nothing live (mic, typing, Claude) starts before.
  borrowedName: false, // the enumerator's name came from the demo visit or Try it, and goes when that visit does
  guide: null,     // while the phone asks a few questions itself: { at, asking, speaking, typing, waiting }
  household: null, // which house the sheet on screen belongs to
  saved: [],       // every household kept on this phone
  held: {},        // for each household, how many clips are waiting on this phone for a connection
  catching: false, // the waiting clips are being read into the sheet now
  setupOpen: false, // on a phone, the note about missing keys has been opened from its button
  viewing: false,  // true when the page shows a sheet shared by code
};
const PAGES = ['homes', 'talk', 'ask', 'share']; // in the order a visit goes through them
const STAGE_MS = 4000; // how long the mic or the line stays green after answers land

// ---------- households saved on this phone ----------

// Each household is { id, house, building, block, status, persons }, kept in the
// browser's own storage on this phone and nowhere else. status is 'pending' until
// the enumerator marks it 'entered' in the official census app.
const STORE = 'households';
const newHousehold = () => ({ id: `h${Date.now()}`, house: '', building: '', block: '', status: 'pending', demo: false }); // a demo visit sets `demo` to true

function loadHouseholds() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || [];
  } catch {
    return [];
  }
}

function storeHouseholds() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state.saved));
  } catch { /* storage is full or switched off: the sheet still works, it just is not kept */ }
}

// Keeps the household on screen in the saved list. A new one nothing has been put in is not saved.
function saveHousehold() {
  if (state.viewing) return; // a sheet opened from someone's code is only being looked at
  if (state.household.showcase) return; // the sample household is made up, so it stays out of Homes and the export
  const home = state.household;
  const record = { ...home, persons: state.persons };
  const at = state.saved.findIndex((h) => h.id === home.id);
  const empty = !state.persons.length && !home.house && !home.building && !home.block && !state.held[home.id];
  if (at >= 0 && empty) state.saved.splice(at, 1);
  else if (at >= 0) state.saved[at] = record;
  else if (!empty) state.saved.unshift(record);
  else return;
  storeHouseholds();
}

// ---------- recordings kept while there is no connection ----------

// With no signal a clip cannot be turned into text, so it waits in the phone's own
// storage (IndexedDB, which can hold sound), tagged with its household. Once a clip
// has been read into the sheet it is deleted.
const STORE_MS = 5000; // the phone's storage answers in a moment; one that has not in this long has failed
let clipStore;
function clips(mode) {
  clipStore ||= new Promise((resolve, reject) => {
    const open = indexedDB.open('gintighar', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('clips', { autoIncrement: true });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return clipStore.then((db) => db.transaction('clips', mode).objectStore('clips'));
}
const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// Gives way once everything asked of a store's transaction is written, and fails if it was not.
const written = (store) => new Promise((resolve, reject) => {
  const { transaction } = store;
  transaction.oncomplete = () => resolve();
  transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('Not written.'));
});

// The clips on the phone, read and deleted each within STORE_MS. A clip read into the sheet, or
// left out for good, is never sent again, even when deleting it failed (heldStore in voiceprints.js).
const stored = heldStore({
  read: () => within((async () => {
    const store = await clips('readonly');
    const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
    return values.map((value, i) => ({ key: keys[i], ...value }));
  })(), STORE_MS),
  remove: (keys) => within((async () => {
    const store = await clips('readwrite');
    for (const key of keys) store.delete(key);
    await written(store);
  })(), STORE_MS),
});

// Every waiting clip as { key, home, bytes, type, first, faint }, oldest first.
const heldClips = () => stored.waiting();

// `run` is the visit the clip was recorded in: a problem keeping it is said only while that visit is on screen.
// `signal` says the clip queue has given up on keeping it (clipQueue): it is then not written, and
// a write already started is undone, so it can never land behind a clip recorded after it.
async function holdClip(home, clip, first, faint, run = visitRun, signal) {
  const stop = new AbortController();
  const quit = () => stop.abort();
  signal?.addEventListener('abort', quit);
  if (signal?.aborted) quit();
  const wanted = () => {
    if (stop.signal.aborted) throw new Error('No longer kept.');
  };
  try {
    await within((async () => {
      const bytes = await clip.arrayBuffer();
      wanted();
      const store = await clips('readwrite');
      wanted();
      stop.signal.addEventListener('abort', () => {
        try {
          store.transaction.abort();
        } catch { /* already written, so in its place, before any clip recorded after it */ }
      });
      store.add({ home, bytes, type: clip.type, first, faint });
      await written(store);
    })(), STORE_MS, stop);
    state.held[home] = (state.held[home] || 0) + 1;
  } catch {
    if (run === visitRun && !signal?.aborted) notice(t('heldFull')); // given up on, it is left out with its own notice (clipRecorded)
  } finally {
    signal?.removeEventListener('abort', quit);
  }
  drawTranscript(); // the start card gives way to the note about what is waiting
  render();
}

// Waiting clips of this household that are done: read into the sheet, or left out for good.
// They are not waiting any more, and are deleted.
function finishClips(keys, home) {
  if (!keys.length) return;
  stored.finish(keys);
  state.held[home] = Math.max(0, (state.held[home] || 0) - keys.length);
  render();
}

// Deletes waiting clips: the ones with these keys, or every clip of the households given.
async function dropClips(keys, homes = []) {
  try {
    for (const clip of await heldClips()) {
      if (keys.includes(clip.key) || homes.includes(clip.home)) finishClips([clip.key], clip.home);
    }
  } catch { /* nothing could be read, so nothing was there to delete */ }
}

let stopListening = null;

// A phone that locks its screen stops the microphone, so the screen is kept on while
// listening, where the browser can. The system lets go of it when the app is hidden.
let awake = null;
function keepAwake(on) {
  // A lock refused, as it is while the app is hidden, is asked for again the next time.
  if (on) awake ??= navigator.wakeLock?.request('screen').then((lock) => { lock.onrelease = () => { awake = null; }; return lock; }, () => { awake = null; return null; });
  else if (awake) { awake.then((lock) => lock?.release()); awake = null; }
}
let demoTimers = []; // the demo visit's waits still running
let demoRun = 0;     // goes up when the demo starts or the visit is cleared, which stops a demo still playing
let visitRun = 0;    // goes up whenever the visit on screen is cleared: a clip that answers later for an earlier visit is dropped
let micAsked = 0;    // goes up each time the microphone is asked for, and when the visit changes or Try it stops: only the latest request may open it
let warmedRun = -1;  // the visit the server was last told is starting (/api/warm)
const demoSound = new Audio(); // plays the demo's recordings, one line at a time
let demoResume = null; // while a paused demo waits between two lines: what lets it carry on
let languageLoading = null; // a language just picked, while its words load: the demo waits for it before choosing its visit
let clipCount = 0;   // numbers each clip, so its voices can find its lines when they arrive
let lastSpoke = 0;   // when the mic last heard someone speak
let lastSoft = 0;    // and when it last heard someone talk softly (clipCutter)
let regain = null;   // a recording a call or a locked screen took away, to open again once the app is back on screen (micLost)
let extracting = null; // the request to Claude in flight, stopped when the visit changes (clearVisit)
let livePartials = null; // with live words on: each sentence still being said, by its number, as its words so far (openLive)
let stageTimer = null;

// ---------- telling the enumerator what happened, without making them look ----------

// What the app is doing with the last thing it heard. It shows as the colour of
// the mic and of the recording line, and is read out to a screen reader.
function setStage(stage, count = 0) {
  clearTimeout(stageTimer);
  state.stage = stage;
  state.stageCount = count;
  if (stage === 'filled' || stage === 'nothing') stageTimer = setTimeout(() => setStage(''), STAGE_MS);
  $('stage').textContent = { heard: t('stageHeard'), understanding: t('stageUnderstanding'), filled: t('stageFilled', { n: count }), nothing: t('stageNothing') }[stage] || '';
  $('dock').dataset.stage = stage;
}

// The recording line, inside the dark pill the mic becomes: three overlapping waves in
// saffron, blue and green that swell with the voice and lie nearly flat in silence. It
// turns green for a moment when answers land, and ripples by itself while the app is
// working something out.
let waveFrame = null;
let waveHeard = 0;  // the latest sound level, from 0 to 1
let waveShown = 0;  // the level the line is drawn at, which eases towards waveHeard
let wavePhase = 0;
function drawWave() {
  const canvas = $('wave');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const sharp = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * sharp)) {
    canvas.width = Math.round(width * sharp);
    canvas.height = Math.round(height * sharp);
  }
  const pen = canvas.getContext('2d');
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  pen.clearRect(0, 0, width, height);
  // With no sound level to go on (the browser's own listening), or while working, the line ripples gently.
  // Where less motion has been asked for, it is drawn once, at rest, and stays still.
  const still = lessMotion.matches;
  const target = still ? 0.3 : state.stage === 'understanding' || !state.config.stt || state.demoPart === 'playing' || (state.guide && !state.listening) ? 0.3 + 0.15 * Math.sin(wavePhase / 3) : waveHeard;
  waveShown = still ? target : waveShown + (target - waveShown) * 0.18;
  if (!still) wavePhase += 0.07 + waveShown * 0.2;
  $('dock').style.setProperty('--level', waveShown.toFixed(2)); // the glow around the pill follows the voice too
  const colours = state.stage === 'filled' ? ['#4ade80', '#86efac', '#4ade80'] : ['#fb923c', '#60a5fa', '#4ade80'];
  const reach = (height / 2 - 3) * (0.06 + 0.94 * waveShown);
  colours.forEach((colour, layer) => {
    pen.beginPath();
    for (let x = 0; x <= width; x += 2) {
      const along = x / width;
      const pinned = Math.sin(Math.PI * along); // held flat at both ends
      const y = height / 2 + Math.sin(along * Math.PI * (2 + layer * 1.3) + wavePhase * (1 + layer * 0.35) + layer * 2) * reach * pinned * (1 - layer * 0.22);
      if (x === 0) pen.moveTo(x, y);
      else pen.lineTo(x, y);
    }
    pen.strokeStyle = colour;
    pen.globalAlpha = 0.9 - layer * 0.15;
    pen.lineWidth = 3 - layer * 0.5;
    pen.lineCap = 'round';
    pen.stroke();
  });
  pen.globalAlpha = 1;
}

const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
function animateWave() {
  drawWave();
  waveFrame = requestAnimationFrame(animateWave);
}

// A short buzz on a phone when answers land, so the enumerator can keep looking at
// the family. A double buzz means one of them needs checking.
function buzz(needsChecking) {
  try {
    // A browser refuses to buzz until the screen has been tapped once.
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(needsChecking ? [40, 60, 40] : 30);
  } catch { /* this phone cannot buzz: the screen still shows it */ }
}

// Called when a stretch of talk has changed the sheet. `changed` lists the fields
// per person, `turns` is that stretch of the conversation, and `quotes` holds the
// family's exact words behind each answer, where they were found in what was heard.
function landed(changed, turns, quotes = {}, checks = {}, more = {}) {
  let count = 0;
  for (const [id, keys] of Object.entries(changed)) {
    for (const key of keys) {
      count += 1;
      (state.sources[id] ||= {})[key] = { turns, quote: quotes[id]?.[key], checks: checks[id]?.[key], ...more };
    }
  }
  markRisks(); // the learned check may turn an answer that just landed red too
  const needsChecking = Object.entries(changed).some(([id, keys]) => {
    const person = state.persons.find((p) => p.id === id);
    return person && keys.some((key) => needsReview(person, key) || looksWrong(FIELDS.find((f) => f.key === key), person[key]));
  });
  setStage(count ? 'filled' : 'nothing', count);
  if (count) buzz(needsChecking);
}

// ---------- drawing ----------

function note(text) {
  const p = document.createElement('p');
  p.className = 'empty';
  p.textContent = text;
  return p;
}

// One line of the conversation as a bubble.
function bubble(line) {
  // A line Claude has not read yet has no speaker and shows as plain text.
  const p = el('p', `turn ${line.who ? line.who.toLowerCase() : 'raw'}`);
  if (line.who === 'Enumerator') p.append(el('small', '', state.enumerator ? `${state.enumerator} · ${t('enumerator')}` : t('enumerator')));
  // The person's name, once their voice is known. A demo line also carries it in its visit's
  // own script, shown while the screen is in that language, so a change of language redraws it.
  else if (line.who === 'Family') p.append(el('small', '', line.shown?.[language()] || line.name || t('family')));
  p.append(line.who === 'Note' ? t('noted', { name: line.name }) : line.text);
  return p;
}

// Opens one answer for a closer look: the words it came from, and a way to
// correct it by hand. A wrong census answer is worse than an empty one, so the
// enumerator should be able to check any of them in one tap. A refused approval opens the
// first red answer this way too (openFirstRed), with how it was made already shown.
function openAnswer(personId, field, refused = false) {
  const person = state.persons.find((p) => p.id === personId);
  if (!person) return;
  const value = person[field.key];
  state.answer = { personId, key: field.key, household: state.household.id };
  $('answerWho').textContent = person.name || t('newMember');
  // The answer as the sheet shows it: in the screen's language, and an Aadhaar number with only its last four digits.
  $('answerLabel').textContent = value ? `${t(`f.${field.key}`)}: ${shown(person, field.key)}` : t(`f.${field.key}`);
  $('answerQuestion').textContent = `Q${field.q} · ${t(`q.${field.key}`)}`;

  // The sample household is only looked at, and so is an approved member until the approval is
  // taken back: their answers show where they came from and how they were made, and nothing on
  // the card can change them.
  const sample = Boolean(state.household.showcase);
  const readOnly = sample || Boolean(person.approved);
  $('answerReview').hidden = !needsReview(person, field.key);
  $('answerOk').hidden = readOnly;
  const source = state.sources[personId]?.[field.key];
  const box = $('answerSource');
  box.textContent = '';
  // An answer that does not agree with another one says which, in a sentence.
  const clash = clashOf(person, field.key);
  if (clash) box.append(el('p', 'clashnote', t(`c.${clash.rule}`, clash.args)));
  // So does an answer the learned check turned red (markRisks).
  const risky = riskyOf(person, field.key);
  if (risky) box.append(el('p', 'clashnote', `${t('r.risky')} ${t(`r.${risky.fact}`)}`));
  if (value && source?.byHand) box.append(el('small', '', t('answerByHand')));
  else if (value && source?.turns?.length) {
    if (source.quote) {
      // The exact words come first, with who said them when they sit inside one turn.
      const said = source.turns.find((turn) => quoteFound(source.quote, turn.text));
      const who = said && (said.who === 'Enumerator' ? state.enumerator || t('enumerator') : said.name || t('family'));
      const words = el('p', 'quote', `“${source.quote}”`);
      if (who) words.append(el('small', '', who));
      box.append(el('small', '', t('answerWords')), words);
    }
    box.append(el('small', '', t('answerHeard')), ...source.turns.map(bubble));
  }
  else if (value && !person.linked?.[field.key]) box.append(el('small', '', t('answerNoSource')));
  const working = value && workingOf(person, field, source);
  if (working) box.append(working);

  // A question with fixed answers gets one button per answer. Anything else is typed.
  const options = ENUMS[field.key];
  const choices = $('answerChoices');
  choices.textContent = '';
  for (const option of readOnly ? [] : options || []) {
    const choice = el('button', 'choice' + (value === option ? ' on' : ''), t(`o.${option}`));
    choice.type = 'button';
    choice.addEventListener('click', () => setAnswer(option));
    choices.append(choice);
  }
  $('answerForm').hidden = Boolean(options) || readOnly;
  // A suggested surname is in the box, so Save keeps it as the name and a change takes it off.
  $('answerInput').value = prefillOf(person, field.key);
  state.answer.prefill = $('answerInput').value;
  state.answer.seen = answerState(person, field.key);
  $('answerInput').inputMode = AGES.includes(field.key) ? 'numeric' : ''; // a phone shows its number keys for an age
  $('answerInput').setAttribute('aria-label', t(`f.${field.key}`));
  $('answerClear').hidden = !value || readOnly;
  $('answer').hidden = false;
  inertBehind(true);
  // It opens at its top, however far down it was left last time, so the answer and why it is red show first.
  $('answer').querySelector('.answercard').scrollTop = 0;
  if (refused && working) working.open = true;
  // After a tap the keyboard starts in the box for a correction, scrolled into view.
  // Anywhere else, and after a refused approval, it starts on the heading, so a phone's keyboard
  // does not cover why the answer is red.
  if (!refused && !options && !readOnly) $('answerInput').focus();
  else $('answerLabel').focus({ preventScroll: true });
}

// Makes everything but the open answer, up to the page itself, inert or not, so neither the
// keyboard nor a tap reaches the sheet or the tabs behind it.
function inertBehind(inert) {
  for (let node = $('answer'); node !== document.body; node = node.parentElement) {
    for (const other of node.parentElement.children) if (other !== node) other.inert = inert;
  }
}

// How an answer was made, a step at a time: what Claude was given, with long numbers
// hidden, and each check this app's own code ran on what came back. A tick is a check
// passed, a cross is one that failed and made the answer red.
function workingOf(person, field, source) {
  const checks = source?.checks;
  const linked = person.linked?.[field.key];
  const surname = field.key === 'name' && surnameFor(person, language());
  if (!checks && !linked && !surname) return null;
  const box = el('details', 'working');
  box.append(el('summary', '', t('w.title')));
  if (linked) box.append(el('p', '', t('w.linked')));
  if (surname) box.append(el('p', '', t('w.surname')));
  if (!checks) return box;
  if (source.sent) box.append(el('small', '', t('w.sent')), el('p', 'sent', source.sent));
  const list = el('ul');
  const row = (ok, text) => {
    const line = el('li', ok ? 'ok' : 'no', text);
    line.prepend(el('b', '', ok ? '✓' : '✗'));
    list.append(line);
  };
  row(checks.quoted, t('w.quoted'));
  row(checks.sure, t('w.sure'));
  if ('heard' in checks) row(checks.heard, t('w.digits'));
  if ('length' in checks) row(checks.length, t('w.length', { n: field.digits }));
  if ('checkDigit' in checks) row(checks.checkDigit, t('w.checkDigit'));
  if (source.faint) row(false, t('w.clear'));
  row(!clashOf(person, field.key), t('w.agrees'));
  const score = scoredRiskOf(person, field.key);
  if (score) row(!score.fact, t('w.risk'));
  box.append(list);
  return box;
}

function closeAnswer() {
  const open = state.answer;
  if (open) inertBehind(false);
  $('answer').hidden = true;
  state.answer = null;
  // The keyboard goes back to the answer's chip. A change made here draws the sheet again, so
  // the chip is found once that is done, in the same household.
  if (open) setTimeout(() => open.household === state.household.id && document.querySelector(`.chip[data-answer="${open.personId} ${open.key}"]`)?.focus());
}

// Whether Save writes the box. An answer heard again while the card was open is kept over
// what the box was opened with, unless something was typed into it.
const keepsTyped = (person, open, typed) => answerState(person, open.key) === open.seen || typed !== open.prefill;

// What the open card was showing: the box, the answer under it, and whether it was red.
const answerState = (person, key) => JSON.stringify([prefillOf(person, key), person?.[key] ?? null, Boolean(person && needsReview(person, key))]);

// What the box opens with: the answer, and for a name the surname suggested beside it.
const prefillOf = (person, key) => (person && key === 'name' && surnameFor(person) ? `${person.name} ${surnameFor(person)}` : person?.[key]) || '';

// Sets, or with nothing given clears, the answer that is open. An answer the
// enumerator has set by hand has been checked, so it is no longer in question.
function setAnswer(value) {
  const { personId, key } = state.answer;
  const person = state.persons.find((p) => p.id === personId);
  let clean = (value || '').trim();
  // An age is kept as its number, so the questions that depend on it still show: "30 years" is 30.
  // With no number in it, or two, nothing is saved and the card says to type the number.
  if (clean && AGES.includes(key)) {
    clean = typedNumber(clean);
    if (clean === null) {
      $('answerSource').querySelector('.typenumber')?.remove();
      $('answerSource').prepend(el('p', 'clashnote typenumber', t('typeNumber')));
      $('answerInput').focus();
      return;
    }
  }
  if (person) {
    forgetReviewState(person, key);
    if (clean) person[key] = clean;
    else delete person[key];
    confirmValue(person, key);
  }
  // An answer cleared by hand stays empty: a family link does not fill it again (keepClears).
  if (person) person.cleared = clean ? person.cleared?.filter((k) => k !== key) : [...new Set([...(person.cleared || []), key])];
  if (person && !person.cleared?.length) delete person.cleared;
  if (person) setShown(person, key); // what was typed is what shows
  (state.sources[personId] ||= {})[key] = { byHand: true };
  closeAnswer();
  recheck();
  render();
}

// The enumerator has checked an answer the app was unsure of, and it is right.
function confirmAnswer() {
  const person = state.persons.find((p) => p.id === state.answer.personId);
  if (person) confirmValue(person, state.answer.key);
  closeAnswer();
  recheck();
  render();
}

// After a change made by hand, the family links are made again, so a corrected name or a
// removed spouse carries through to the answers copied from it, and the answers are compared
// with each other again. A member approved before a new red mark needs approving again.
function recheck() {
  state.persons = keepApprovals(state.persons, markClashes(keepClears(linkFamily(state.persons))));
  markRisks();
}

// The learned check for answers that passed every other check but are still likely wrong
// (public/risk.js, docs/risk.md). Its weights come with the app. If they cannot be loaded,
// nothing is scored and the app works as it did without it.
let riskModel = null;
fetch('/risk-weights.json').then((reply) => (reply.ok ? reply.json() : null)).then((model) => {
  if (usable(model)) riskModel = model;
}).catch(() => {});

// Refreshes scores for answers heard in this visit. The sample household is only looked at.
// A member approved before a new red mark needs approving again.
function markRisks() {
  if (!riskModel || state.household?.showcase) return;
  const how = { engine: state.config.localSpeech ? 'local' : 'scribe', labels: state.voices.some((voice) => voice.role !== 'enumerator') };
  const heard = state.lines.map((line) => line.text || '').join(' ');
  const { persons } = markRisky(state.persons, { model: riskModel, heard, how, sourceOf: (person, key) => state.sources[person.id]?.[key] });
  if (persons !== state.persons) state.persons = keepApprovals(state.persons, persons);
}

// Takes back what a family link filled into an answer the enumerator cleared by hand
// (`person.cleared`, setAnswer). An answer heard in the conversation is never taken back.
function keepClears(persons) {
  for (const person of persons) {
    for (const key of person.cleared || []) {
      if (!person.linked?.[key]) continue;
      delete person[key];
      delete person.linked[key];
      setReview(person, key, false);
    }
    if (person.linked && !Object.keys(person.linked).length) delete person.linked;
  }
  return persons;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// The surname suggested beside a member's name (linkFamily), or null.
const surnameFor = (person, lang) => sheet.surnameFor?.(person, lang) ?? null;

// An answer as the sheet shows it: a fixed option in the screen's language, an Aadhaar
// number with only its last four digits, and anything else as Claude wrote it for a
// reader of this language, when it did. What is stored stays in plain English.
function shown(person, key) {
  const value = person[key];
  if (!value) return value;
  if (key === 'aadhaar') return maskAadhaar(value);
  if (ENUMS[key]?.includes(value)) return t(`o.${value}`);
  // A name shows with the surname suggested for it (linkFamily), which is never stored.
  const surname = key === 'name' && surnameFor(person, language());
  return [person.shown?.[language()]?.[key] || value, surname].filter(Boolean).join(' ');
}

// One answer on the sheet. An empty one shows as "+ Label", ready to be filled by hand.
// A dashed border marks an answer that can still change before the whole reply comes.
function fieldChip(person, field, editable, fresh, provisional = false, preview = false, offline = false) {
  const value = person[field.key];
  const wrong = looksWrong(field, value);
  const unsure = needsReview(person, field.key);
  editable &&= !provisional;
  // An answer to check is red, and says so in words as well as colour.
  const chip = el(editable ? 'button' : 'span', 'chip' + (value ? ' on' : '') + (fresh && !provisional ? ' new' : '') + (wrong || unsure ? ' review' : '') + (field.key === 'name' && surnameFor(person, language()) ? ' surname' : ''));
  if (fresh && preview) chip.style.animation = 'none';
  if (provisional) {
    chip.style.borderStyle = 'dashed';
    if (!wrong && !unsure) chip.style.borderColor = 'var(--soft)';
  }
  const badge = value && offline ? el('i', '', t('heardOffline')) : '';
  if (badge) {
    badge.style.background = 'var(--warn-bg)';
    badge.style.color = 'var(--warn-ink)';
  }
  if (editable) {
    chip.type = 'button';
    chip.dataset.answer = `${person.id} ${field.key}`; // found again by a refused approval (openFirstRed), and when its answer closes
  }
  const label = t(`f.${field.key}`);
  if (value) chip.append(`${label}: `, el('b', '', shown(person, field.key)), wrong ? ` ${t('digits', { n: field.digits })}` : '', unsure ? el('i', '', t('check')) : '', badge);
  else chip.textContent = `+ ${label}`;
  if (editable) chip.addEventListener('click', () => openAnswer(person.id, field));
  return chip;
}

// How many of a person's answers are red: the app was unsure, or a number is the wrong length.
const redCount = (person) => FIELDS.filter((f) => needsReview(person, f.key) || looksWrong(f, person[f.key])).length;
// The first red answer, in the order the card shows its answers.
const firstRed = (person) => FIELDS.find((f) => needsReview(person, f.key) || looksWrong(f, person[f.key]));

// A refused approval opens the first red answer, as a tap on it would, so the enumerator lands
// on what to fix instead of looking for it. The answer is scrolled into view first, so it is
// there when the answer closes.
function openFirstRed(person) {
  const field = firstRed(person);
  if (!field) return;
  document.querySelector(`.chip[data-answer="${person.id} ${field.key}"]`)?.scrollIntoView({ block: 'center' });
  openAnswer(person.id, field, true);
}

// A person folds down to one line: name, age and relation, and how much is filled.
function personCard(person, editable, provisional, saved, preview, offlineKeys = new Set()) {
  const onSheet = Boolean(saved);
  const sample = Boolean(state.household.showcase); // the sample household is only looked at
  const canEdit = editable && onSheet && !saved.approved;
  const canOpen = editable && onSheet; // an approved member's answers still open, to be looked at (openAnswer)
  const card = el('details', 'person');
  if (!onSheet) card.style.outline = '1px dashed var(--soft)';
  card.open = !editable || Boolean(onSheet && state.open[person.id]);

  const required = requiredFor(person);
  const needed = new Set(required.map((f) => f.key));
  const freshKeys = [...(saved ? state.fresh[person.id] || [] : []), ...provisional];

  const summary = el('summary');
  if (editable && onSheet) summary.addEventListener('click', () => { state.open[person.id] = !card.open; });
  // For a saved member, the headline and counts agree with the saved sheet until the final reply.
  const headline = saved || person;
  const name = shown(headline, 'name');
  const who = el('div', 'who');
  const strong = el('strong', '', name || t('newMember'));
  const surname = surnameFor(headline, language());
  if (surname) strong.replaceChildren(name.slice(0, -surname.length), el('span', 'surname', surname));
  who.append(strong, el('span', '', [headline.age && t('years', { n: headline.age }), shown(headline, 'relation')].filter(Boolean).join(' · ')));
  const counts = el('div', 'counts');
  if (saved) {
    const total = preview ? requiredFor(saved).length : required.length;
    const done = total - missingFor(saved).length;
    counts.append(el('span', 'count' + (done === total ? ' full' : ''), t('ofCount', { a: done, b: total })));
    const toCheck = reviewKeys(saved).length;
    if (toCheck) counts.append(el('span', 'count review', t('toCheck', { n: toCheck })));
    if (saved.approved) counts.append(el('span', 'count full', t('approved')));
  }
  summary.append(el('span', 'avatar', [...(name || '?')][0].toUpperCase()), who, counts);
  // While the card is folded, what was just heard about this person still shows.
  const freshFields = FIELDS.filter((f) => freshKeys.includes(f.key));
  if (freshFields.length) {
    const line = el('div', 'freshline');
    for (const field of freshFields) line.append(fieldChip(person, field, false, true, provisional.includes(field.key), preview, offlineKeys.has(field.key)));
    summary.append(line);
  }
  card.append(summary);

  const fields = el('div', 'fields');
  let section;
  for (const field of FIELDS) {
    if (!person[field.key] && !needed.has(field.key)) continue;
    const here = SECTIONS.findLast((s) => field.q >= s.from);
    if (here !== section) {
      section = here;
      fields.append(el('h4', '', t(`s.${here.from}`)));
    }
    fields.append(fieldChip(person, field, canOpen, freshKeys.includes(field.key), provisional.includes(field.key), preview, offlineKeys.has(field.key)));
  }
  if (canEdit && !sample) {
    const remove = el('button', 'remove', t('remove'));
    remove.type = 'button';
    remove.addEventListener('click', () => {
      if (!confirm(t('removeConfirm', { name: saved.name || t('newMember') }))) return;
      state.persons = state.persons.filter((p) => p.id !== person.id);
      recheck();
      render();
    });
    fields.append(remove);
  }
  // In the sample, approving only shows that a member with red answers cannot be approved: nothing changes.
  if (editable && onSheet && !provisional.length && !(sample && saved.approved)) {
    // Approving says the enumerator has checked this member with the family. Red answers come first.
    const approve = el('button', person.approved ? '' : 'primary', t(person.approved ? 'unapprove' : 'approve', { name: person.name || t('newMember') }));
    approve.type = 'button';
    approve.addEventListener('click', () => {
      const red = redCount(saved);
      if (!saved.approved && red) {
        notice(t('approveCheck', { n: red }));
        return openFirstRed(saved);
      }
      if (sample) return;
      if (saved.approved) delete saved.approved;
      else saved.approved = true;
      state.open[person.id] = !saved.approved; // an approved card folds away
      notice('');
      render();
    });
    fields.append(approve);
  }
  card.append(fields);
  return card;
}

function drawSheet(target, editable) {
  target.textContent = '';
  const preview = editable && Boolean(state.preview);
  const applied = preview ? applyPreview(state.persons, state.preview, state.sources) : { persons: state.persons, changed: {}, quickChanged: {} };
  // Learned warnings already on the sheet still apply to the same values. Scoring runs once
  // answers land in state.persons, so provisional values cannot affect the learned warnings.
  const persons = preview ? markClashes(applied.persons) : applied.persons;
  const offline = !navigator.onLine || !state.config.llm || Boolean(state.backoff) || !state.filling;
  if (!persons.length) target.append(note(t('nobody')));
  for (const person of persons) {
    const saved = preview ? state.persons.find((p) => p.id === person.id) || null : person;
    const provisional = new Set(applied.changed[person.id]);
    // A new answer can also change the review status of an answer already on the sheet.
    if (preview && saved) {
      for (const key of new Set([...reviewKeys(person), ...reviewKeys(saved)])) {
        if (needsReview(person, key) !== needsReview(saved, key)) provisional.add(key);
      }
    }
    const offlineKeys = offline ? new Set(applied.quickChanged[person.id]) : new Set();
    target.append(personCard(person, editable, [...provisional], saved, preview, offlineKeys));
  }
}

// One fold-away row per person. Only the first row starts open.
function askRow(key, who, fields, first) {
  const row = el('details', 'askrow');
  row.open = state.open[key] ?? first;
  const name = el('summary');
  name.addEventListener('click', () => { state.open[key] = !row.open; }); // remember only what the enumerator chose
  name.append(el('strong', '', who), el('span', 'count', String(fields.length)));
  row.append(name);
  // Each gap shows as the question itself, ready to read out.
  for (const field of fields) {
    const item = el('p', 'ask');
    item.append(el('span', 'qno', `Q${field.q}`), el('span', '', t(`q.${field.key}`)), el('small', '', t(`f.${field.key}`)));
    row.append(item);
  }
  return row;
}

// The next question to ask: gaps shared by the whole family first, then each person's.
// Gives no `ask` when nothing is missing.
function nextAsk() {
  const { everyone, people } = askList(state.persons);
  const asks = [
    ...everyone.map((field) => ({ who: t('wholeFamily'), field })),
    ...people.flatMap(({ person, fields }) => fields.map((field) => ({ who: shown(person, 'name') || t('newMember'), field }))),
  ];
  const at = asks.length ? state.skip % asks.length : 0;
  return { ask: asks[at], at, of: asks.length };
}

function drawAsk() {
  const box = $('ask');
  box.textContent = '';
  $('next').hidden = true;
  if (state.guide?.asking) {
    // While the phone asks its own few questions, the card says in a few words what it is asking.
    $('nextWho').textContent = state.enumerator || t('enumerator');
    $('nextText').textContent = state.guide.asking;
    $('next').hidden = false;
  }
  if (!state.persons.length) {
    box.append(note(t('askEmpty')));
    return;
  }
  const { everyone, people } = askList(state.persons);
  if (!everyone.length && !people.length) {
    box.append(note(t('askDone')));
    return;
  }
  // One gap at a time also shows at the top of the visit, as the next thing to ask.
  // The arrow beside it steps on to the following one.
  if (!state.guide?.asking) {
    const { ask, at, of } = nextAsk();
    $('nextWho').textContent = `${t('askNext')} · ${ask.who} · ${at + 1}/${of}`;
    $('nextText').textContent = t(`q.${ask.field.key}`);
    $('next').hidden = false;
  }
  if (everyone.length) box.append(askRow('ask:family', t('wholeFamily'), everyone, true));
  for (const { person, fields } of people) box.append(askRow(`ask:${person.id}`, person.name || t('newMember'), fields, !box.children.length));
}

// The conversation stays out of the way, so the screen belongs to the sheet.
// The button beside the mic opens it, with the box for typing.
function drawTranscript() {
  // Until something is said or filled, the start card shows.
  $('welcome').hidden = Boolean(state.guide || state.lines.length || state.persons.length || state.held[state.household.id]);
  $('talkBtn').classList.toggle('on', state.showTalk);
  $('talkPanel').hidden = !state.showTalk;
  $('heard').textContent = '';
  for (const line of state.lines.slice(-30)) $('heard').append(bubble(line));
  // Live words still being said: one grey line for each sentence, until its final takes its place.
  // They are only shown: nothing is read from them.
  for (const text of livePartials?.values() || []) {
    const p = el('p', 'turn raw', text);
    p.style.fontStyle = 'italic';
    p.setAttribute('aria-hidden', 'true'); // read out once settled, not at every change
    $('heard').append(p);
  }
  $('heard').scrollTop = $('heard').scrollHeight;
}

// The Homes page: every household saved on this phone, newest first.
function drawHomes() {
  const box = $('homes');
  box.textContent = '';
  const people = state.saved.reduce((sum, h) => sum + h.persons.length, 0);
  $('homesCount').textContent = state.saved.length ? t('homesCount', { a: state.saved.length, b: people }) : '';
  $('homesTab').textContent = state.saved.length || '';
  $('exportBtn').hidden = $('deleteAllBtn').hidden = !state.saved.length;
  $('fillAllBtn').hidden = !state.config.stt || !Object.values(state.held).some(Boolean);
  if (!state.saved.length) box.append(note(t('homesEmpty')));
  for (const home of state.saved) {
    const card = el('div', 'home' + (home.id === state.household.id ? ' current' : ''));
    const head = home.persons.find((p) => p.relation === 'head') || home.persons[0];
    const { done, total } = progress(home.persons);
    const open = el('button', 'homeopen');
    open.type = 'button';
    open.append(
      el('strong', '', [home.house && t('houseLabel', { n: home.house }), (head && shown(head, 'name')) || t('noHead')].filter(Boolean).join(' · ')),
      el('span', '', t('peopleFilled', { a: home.persons.length, b: done, c: total })),
    );
    const toCheck = home.persons.reduce((sum, p) => sum + reviewKeys(p).length, 0);
    if (toCheck) open.append(el('span', 'tocheck', t('toCheck', { n: toCheck })));
    if (state.held[home.id]) open.append(el('span', 'waiting', t('heldWaiting', { n: state.held[home.id] })));
    open.addEventListener('click', () => openHousehold(home.id));
    // Tap the mark once the household has been typed into the official app.
    const mark = el('button', `mark ${home.status}`, t(home.status));
    mark.type = 'button';
    mark.addEventListener('click', () => {
      home.status = home.status === 'pending' ? 'entered' : 'pending';
      if (home.id === state.household.id) state.household.status = home.status;
      storeHouseholds();
      drawHomes();
    });
    const remove = el('button', 'remove', t('deleteHouse'));
    remove.type = 'button';
    remove.addEventListener('click', () => {
      if (!confirm(t('deleteHouseConfirm'))) return;
      state.saved = state.saved.filter((h) => h.id !== home.id);
      storeHouseholds();
      dropClips([], [home.id]);
      if (home.id === state.household.id) clearVisit();
      drawTranscript();
      render();
    });
    card.append(open, mark, remove);
    box.append(card);
  }
}

function showPage(name) {
  // A page later in the visit slides in from the right, an earlier one from the left.
  $('pages').dataset.dir = PAGES.indexOf(name) < PAGES.indexOf(state.page) ? 'back' : 'forward';
  state.page = name;
  for (const page of document.querySelectorAll('.page')) page.hidden = page.dataset.page !== name;
  for (const tab of document.querySelectorAll('.tabs button')) tab.classList.toggle('on', tab.dataset.page === name);
  $('dock').hidden = name === 'share';
}

function render() {
  saveHousehold();
  drawHomes();
  // Once the house is known it shows as one line above the sheet.
  const { house, building, block } = state.household;
  const where = [house && t('houseLabel', { n: house }), building && `${t('buildingNo')} ${building}`, block && `${t('blockNo')} ${block}`].filter(Boolean).join(' · ');
  $('houseLine').hidden = !where || state.viewing;
  $('houseText').textContent = where;
  // With no connection the recording waits on the phone, and the next household can be started.
  const waiting = state.held[state.household.id] || 0;
  $('held').hidden = !waiting;
  $('held').textContent = t(state.catching ? 'heldFilling' : 'heldNote', { n: waiting });
  $('nextHeldBtn').hidden = !waiting || Boolean(state.persons.length);
  $('sheet').hidden = !state.persons.length && !state.lines.length;
  drawSheet($('sheet'), true);
  drawAsk();
  const { done, total } = progress(state.persons);
  $('progress').textContent = total ? t('left', { n: total - done }) : '';
  $('askCount').textContent = total ? total - done : '';
  $('sheetCount').textContent = state.persons.length || '';
  $('meter').hidden = !total;
  $('meterText').textContent = t('filled', { a: done, b: total });
  $('meterBar').style.width = `${total ? (done / total) * 100 : 0}%`;
  const voiceKnown = state.intro || state.voices.some((voice) => voice.role === 'enumerator');
  $('enumerator').textContent = state.enumerator ? `${state.enumerator}\n${t(voiceKnown ? 'voiceKnown' : 'enumerator')}` : '';
  keepAwake(state.listening);
  // The mic starts the recording. While it runs, the same button is a small pill with the line in it, and stops it.
  // While the demo visit plays, or the phone asks the questions itself, the mic looks the way it does in a real visit: listening.
  // Not while Try it is still asking whether it may listen.
  const hearing = state.listening || (state.demoPart === 'playing' && !state.demoPaused) || Boolean(state.guide && !state.guide.typing && $('consentAsk').hidden);
  $('mic').setAttribute('aria-label', hearing ? t('micOn') : state.enumerator || state.lines.length ? t('micStart') : t('micIntro'));
  $('dock').classList.toggle('listening', hearing);
  // Only while sound is really being taken in: not in the demo, and not while Try it's phone speaks.
  $('dock').classList.toggle('recording', state.listening && !state.guide?.speaking);
  // The sample household takes no live input: no mic and no typing, so nothing from it reaches Claude.
  $('mic').hidden = $('typeForm').hidden = Boolean(state.household.showcase);
  if (hearing && !waveFrame) animateWave();
  if (!hearing && waveFrame) {
    cancelAnimationFrame(waveFrame);
    waveFrame = null;
    waveHeard = waveShown = 0;
    $('dock').style.removeProperty('--level');
  }
  $('readBtn').hidden = $('finishBtn').hidden = $('toSheet').hidden = !state.persons.length;
  // Once the enumerator is known, the start card stops asking for an introduction.
  $('introBlock').hidden = Boolean(state.enumerator);
  $('readyBlock').hidden = !state.enumerator;
  // Which key is not set is a note for whoever is trying the app out. It stays behind a small "i"
  // button, shown only when a key is not set: beside the demo button on a wide screen, in the top bar on a phone.
  const { llm, stt, localSpeech, limited = [] } = state.config;
  const claudeNote = llm ? '' : t(limited.includes('claude') ? 'limitClaude' : 'noClaude');
  // Speech: Sarvam, or this server's own model, or the browser's own recognition, in that order.
  const speechNote = localSpeech ? t(limited.includes('speech') ? 'limitSarvamLocal' : 'localSpeech')
    : stt ? ''
    : limited.includes('speech') ? t('limitSarvam')
    : llm ? t('noSarvam') : t('noSarvamToo').trim();
  $('setup').textContent = [claudeNote, speechNote].filter(Boolean).join(' ');
  $('setupBtn').hidden = !$('setup').textContent;
  $('setupBtn').classList.toggle('on', state.setupOpen);
  $('setup').hidden = !$('setup').textContent || !state.setupOpen;
  // The demo visit can always be played: beside the phone on a wide screen, inside the app on a phone.
  $('demoBtn').hidden = state.viewing || !state.ready;
  $('demoBtn').textContent = t(state.demoPart !== 'playing' ? 'demo1' : state.demoPaused ? 'demoResume' : 'demoPause'); // it can be played again once it has ended
  $('showcaseBtn').hidden = state.viewing || !state.ready;
  $('guideBtn').hidden = state.viewing || !state.configured || !state.config.llm; // filling the sheet from live answers needs Claude
  $('guideBtn').textContent = t(state.guide ? 'guideStop' : 'guideStart');
}

function notice(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

// ---------- from conversation to sheet ----------

function heard(text, who) {
  const line = { who, text };
  state.lines.push(line);
  drawTranscript();
  return line;
}

// The enumerator has introduced themselves: remember the name and say so in the conversation.
function meet(name) {
  if (!name || state.enumerator) return;
  state.enumerator = name;
  state.lines.push({ who: 'Note', name });
  drawTranscript();
  // With voiceprints, the voice that gave the introduction is now known as the enumerator's.
  // Without them, the introduction itself is kept and sent along with each later clip.
  if (state.voices[state.introVoice]) state.voices[state.introVoice].role = 'enumerator';
  else if (state.firstClip && !state.config.voice) keepIntro(state.firstClip);
  render();
}

// ---------- telling voices apart ----------

// Any recorded clip as plain sound samples.
async function toSamples(clip) {
  return within((async () => {
    const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await clip.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * RATE), RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  })(), DECODE_MS); // a browser that cannot read it back in time is treated as one that cannot read it
}

// Sound samples as a WAV file, which is simple enough to build by hand.
function toWav(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const write = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);        // plain samples
  view.setUint16(22, 1, true);        // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);       // 16 bits per sample
  write(36, 'data');
  view.setUint32(40, length * 2, true);
  let at = 44;
  for (const part of parts) {
    for (const sample of part) {
      view.setInt16(at, Math.max(-1, Math.min(1, sample)) * 32767, true);
      at += 2;
    }
  }
  return new Blob([view], { type: 'audio/wav' });
}

// The enumerator's introduction becomes the sample of their voice. Without one
// the app carries on telling speakers apart by their words alone.
async function keepIntro(clip) {
  const run = visitRun;
  try {
    const samples = (await toSamples(clip)).slice(0, RATE * INTRO_MAX_SECONDS);
    if (run !== visitRun) return; // the visit changed meanwhile: its introduction is not the next visit's
    if (samples.length < RATE * INTRO_MIN_SECONDS) return;
    state.intro = samples;
    render();
  } catch { /* this browser could not read the clip back */ }
}

// Sends a clip with the introduction in front, so the speech service can say
// which lines are in the enumerator's voice. Gives nothing back if that fails. `signal` is the clip's (clipSignal).
async function transcribeWithVoices(clip, signal) {
  const { intro } = state;
  try {
    const body = toWav([intro, new Float32Array(RATE * GAP_SECONDS), await toSamples(clip)]);
    const reply = await fetch(`/api/transcribe?intro=${intro.length / RATE}&gap=${GAP_SECONDS}`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body, signal: clipSignal(signal, SPEECH_MS) });
    return reply.ok ? await reply.json() : null;
  } catch {
    return null;
  }
}

// Send everything heard since the last request. Speech keeps arriving while
// Claude is working, so it piles up in `waiting` and goes in the next request.
async function fill() {
  // While the waiting lines are to be sent again after a passing failure, new ones join them and
  // wait too, so a busy server is not asked again sooner than it was told.
  if (state.filling || !state.waiting.length || state.backoff?.timer) return;
  // A live final still waiting for its voice (openLive) holds back itself and every line after it.
  const held = state.waiting.findIndex((line) => line.waitVoice);
  if (held === 0) return;
  // A line whose voice was recognised carries a label for Claude.
  const said = state.waiting.slice(0, held === -1 ? undefined : held).map((line) => (line.voice ? `[${line.voice}] ${line.text}` : line.text));
  // No more goes in one request than the server takes. The rest goes straight after.
  const batch = state.waiting.splice(0, fitting(said));
  const utterance = said.slice(0, batch.length).join(' ');
  state.filling = true;
  const run = visitRun; // the visit these words were heard in
  const lang = language(); // answers also come back written for a reader of the screen's language
  const faint = batch.some((line) => line.faint);
  setStage('understanding');
  render();
  let ok = false;
  let next = false; // a stretch the server will never take is dropped, and the rest goes on
  const slow = setTimeout(() => notice(t('slowNet')), SLOW_MS);
  // The request never got through, or stalled and was given up: worth sending again.
  const lost = () => { throw Object.assign(new Error(t('noServer')), { later: true }); };
  // Given up after EXTRACT_MS, or at once when the visit changes, so the next household's words
  // never wait behind it.
  const request = new AbortController();
  extracting = request;
  const giveUp = setTimeout(() => request.abort(new DOMException('No answer in time.', 'TimeoutError')), EXTRACT_MS);
  try {
    const reply = await fetch('/api/extract?stream=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ persons: state.persons.map(({ cleared, confirmed, risky, ...person }) => person), context: state.read.slice(-CONTEXT_CHARS), utterance, enumerator: state.enumerator, labels: batch.some((line) => line.visit) ? 'visit' : 'stretch', show: lang === 'en' ? '' : LANGS.find(([code]) => code === lang)[2] }),
      signal: request.signal,
    }).catch(lost);
    // Each answer shows while the rest is still being written (provisional). An error, or an
    // older server, answers all at once in plain JSON.
    const streamed = reply.ok && reply.headers.get('content-type')?.startsWith('application/x-ndjson');
    const data = streamed
      ? await readExtraction(reply.body, run, lang, faint).catch(lost)
      : await reply.json().catch((error) => (['TimeoutError', 'AbortError'].includes(error.name) ? lost() : {}));
    if (run !== visitRun) return; // the enumerator has moved on to another household, so this is not for the sheet on screen
    if (data.error === 'limit_reached') limitReached('claude');
    // A streamed reply that failed after it began says so, with its status, in its last line.
    if (!reply.ok || data.error) throw Object.assign(new Error(data.error === 'limit_reached' ? t('limitClaude') : data.message || 'The server could not process that.'), { later: sendAgain(data.status || reply.status) && data.error !== 'limit_reached' });
    for (const update of data.updates) update.lang = lang;
    // Whatever was filled from talk the phone could barely hear needs checking, all of it.
    if (faint) {
      for (const update of data.updates) update.unsure = Object.keys(update);
    }
    // An answer cleared by hand is filled again only from words found in what was heard (applyUpdates).
    const result = applyUpdates(state.persons, data.updates, data.remove_ids);
    // Spouse and parent names the family never says out loud. A member approved before these changes needs approving again.
    state.persons = keepApprovals(state.persons, markClashes(keepClears(linkFamily(result.persons))));
    state.fresh = result.changed;
    state.read += ` ${utterance}`;
    // Claude has worked out whose voice one of the family voices is: it keeps that name for the visit.
    nameVoices(state.voices, data.speakers, state.persons);
    let stretch = batch;
    if (data.turns?.length) {
      // Swap what was heard for the same words split into questions and answers.
      // Turns from a single clip keep its tag, so that clip's voices can still confirm them.
      const clip = batch.every((line) => line.clip && line.clip === batch[0].clip) ? batch[0].clip : undefined;
      stretch = data.turns.map((turn) => ({ who: turn.who === 'enumerator' ? 'Enumerator' : 'Family', text: turn.text, clip, name: voiceOf(state.voices, turn.voice)?.name }));
      state.lines.splice(state.lines.indexOf(batch[0]), batch.length, ...stretch);
      drawTranscript();
    }
    landed(result.changed, stretch, result.quotes, result.checks, { sent: data.sent, faint });
    // A clip kept on the phone is done once Claude has read every line of it, in this very stretch.
    finishClips(finishedClips(batch, state.waiting), state.household.id);
    // The voice heard most in the words the introduction was found in is the enumerator's.
    if (data.enumerator_name && !state.enumerator) state.introVoice = mainVoice(batch);
    meet(data.enumerator_name);
    state.firstClip = null; // only the very first thing said can be the introduction
    notice('');
    state.backoff = null;
    ok = true;
  } catch (error) {
    if (run !== visitRun) return; // the visit has changed: its words are not tried again with the next household's
    setStage('');
    // Words the server could not take for a passing reason (no connection, too busy) are sent
    // again by themselves, a little later each time, for about a minute. Then they wait, with
    // the notice, and go with the next thing heard. Words it will never take, such as a request
    // too large, are not sent again: they stay in the conversation, unread, and the words after
    // them go on.
    if (error.later) {
      state.waiting.unshift(...batch);
      const backoff = (state.backoff ||= { tries: 0, since: Date.now() });
      const wait = retryDelay(backoff.tries, Date.now() - backoff.since, Math.random());
      if (wait === null) state.backoff = null;
      else {
        backoff.tries += 1;
        backoff.timer = setTimeout(() => {
          if (state.backoff !== backoff) return; // the visit has changed, or the words have gone
          backoff.timer = null;
          fill();
        }, wait);
      }
    } else {
      next = true;
      finishClips(finishedClips(batch, state.waiting), state.household.id); // left out for good, so not kept on the phone either
    }
    notice(error.message);
  } finally {
    clearTimeout(slow);
    clearTimeout(giveUp);
    // A request from a visit that has ended leaves the new visit's own requests alone.
    if (run === visitRun) {
      state.filling = false;
      state.preview = settlePreview(state.preview, { waiting: state.waiting, llm: state.config.llm });
      extracting = null;
    }
  }
  render();
  if (ok || next) fill();
  if (state.guide && batch.some((line) => line.voice !== 'enumerator')) {
    if (ok) {
      state.guide.again = false;
      guideWhenQuiet();
    } else if (next) guideRefused();
  }
}

// Claude may revise an answer later in the same reply. Only the final line can settle the sheet.
async function readExtraction(body, run, lang, faint) {
  const merged = [];
  for await (const line of jsonLines(body)) {
    if (run !== visitRun) return;
    if (line.done) return line.done;
    if (line.error) return line;
    if (!line.answer) continue;
    addAnswer(merged, line.answer);
    state.preview = streamPreview(state.preview, merged.filter(Boolean).map((update) => ({ ...update, lang, ...(faint && { unsure: Object.keys(update) }) })));
    drawPreviewSoon();
  }
  throw new Error('The extraction reply ended before its final line.');
}

// Answers often come several in a moment: the sheet is drawn once for them, before the next frame.
let drawing = 0;
function drawPreviewSoon() {
  drawing ||= requestAnimationFrame(() => {
    drawing = 0;
    if (state.preview) drawSheet($('sheet'), true);
  });
}

// `said` is one or more pieces of the conversation: { text, voice }. voice is
// 'enumerator' or 'family…' when whose voice it is was recognised, and `visit` is true
// when that label holds for the whole visit (voiceprints) and not just this clip.
// `faint` is true when the clip they came from was hard to hear, and `held` is the key of
// the clip kept on the phone they came from, if they did (fillHeld).
let quickLineCount = 0;

function understand(said, faint, held) {
  if (state.household.showcase) return; // nothing said or typed goes into the sample household, or on to Claude
  // While the phone asks the questions itself, everything the mic hears is the family.
  if (state.guide) said = said.map((piece) => ({ ...piece, voice: 'family', visit: false }));
  const beforeCount = state.lines.length;
  const lines = [];
  for (const { text, voice, visit, speaker, seconds, waitVoice } of said) {
    // A piece longer than a request can carry, such as a long paste, becomes several lines.
    for (const clean of splitText(text)) {
      const line = heard(clean, voice && (voice === 'enumerator' ? 'Enumerator' : 'Family'));
      line.id = (quickLineCount += 1);
      line.voice = voice;
      line.visit = visit; // its voice label holds for the whole visit
      line.name = visit ? voiceOf(state.voices, voice)?.name : undefined;
      line.faint = faint;
      if (held != null) line.held = held;
      Object.assign(line, { speaker, seconds }); // which of the known voices said it, and for how long (byVoiceprint)
      if (waitVoice) line.waitVoice = true; // a live final, which goes on to Claude once its voice is known (openLive)
      lines.push(line);
    }
  }
  if (!lines.length) return;
  // The voices of this clip are still on their way: tag its lines so they can be found.
  const voices = said.find((piece) => piece.voices)?.voices;
  if (voices) {
    const clip = (clipCount += 1);
    for (const line of lines) line.clip = clip;
    voices.then((result) => result && confirmVoices(clip, result.turns));
  }
  for (let i = 0; i < lines.length; i += 1) {
    state.preview = addQuickPreview({
      preview: state.preview,
      line: lines[i],
      person: lines[i].visit ? voiceOf(state.voices, lines[i].voice)?.person : undefined,
      before: state.lines.slice(0, beforeCount + i),
      persons: state.persons,
      sources: state.sources,
    });
  }
  if (!state.config.llm) {
    // No Claude key or budget: show the conversation and any offline quick answers.
    state.showTalk = true;
    drawTranscript();
    render();
    notice(t(state.config.limited?.includes('claude') ? 'limitClaude' : 'noClaudeTyped'));
    return lines;
  }
  const queued = state.filling || Boolean(state.backoff?.timer) || lines.some((line) => line.waitVoice);
  state.waiting.push(...lines);
  fill();
  // Queued or backed-off speech, and a live final waiting for its voice, return from fill() early
  // without rendering, so schedule a redraw for any quick answers added to state.preview.
  if (queued && state.preview) {
    $('sheet').hidden = !state.persons.length && !state.lines.length;
    drawPreviewSoon();
  }
  return lines;
}

// The voices of a clip have arrived. If its words are still waiting for Claude, they
// are swapped for the voice-labelled turns, which Claude reads as a hint. If they are
// already on the sheet, the voice labels replace Claude's guesses in the conversation,
// as long as both split the clip into the same number of turns.
function confirmVoices(clip, turns) {
  const lines = state.lines.filter((line) => line.clip === clip);
  if (!lines.length || !turns?.length) return; // another household is on screen now
  const label = (who) => (who === 'enumerator' ? 'Enumerator' : 'Family');
  const at = state.waiting.indexOf(lines[0]);
  if (lines.length === 1 && at !== -1) {
    const voiced = turns.map((turn) => ({ who: label(turn.who), text: turn.text, voice: turn.who, faint: lines[0].faint, held: lines[0].held, clip }));
    state.waiting.splice(at, 1, ...voiced);
    state.lines.splice(state.lines.indexOf(lines[0]), 1, ...voiced);
  } else if (lines.length === turns.length && !lines.some((line) => state.waiting.includes(line))) {
    lines.forEach((line, i) => { line.who = label(turns[i].who); });
  } else {
    return;
  }
  drawTranscript();
}

// On a wide screen the demo line being played shows in a bubble beside the phone:
// the enumerator on one side, the family on the other.
// Called with nothing, it clears both bubbles.
function showSaid(line) {
  document.body.classList.toggle('demoing', Boolean(line));
  for (const box of document.querySelectorAll('.said')) {
    const speaking = Boolean(line) && box.id === (line.who === 'Enumerator' ? 'saidEnumerator' : 'saidFamily');
    box.classList.toggle('now', speaking); // the other person's last line stays, faded
    if (speaking) {
      // The words not said yet show faintly, and fill in as the recording plays.
      const turn = bubble(line);
      turn.lastChild.replaceWith(el('span', 'spoken'), el('span', 'coming', line.text));
      box.replaceChildren(turn);
    }
    if (!line) box.textContent = '';
  }
}

// How much of the demo line now playing has been said, from 0 to 1, shown in its bubble.
function showSpoken(text, done) {
  const turn = document.querySelector('.said.now .turn');
  if (!turn) return;
  const cut = done >= 1 ? text.length : text.indexOf(' ', Math.round(done * text.length)) + 1 || text.length; // up to the end of a word
  turn.querySelector('.spoken').textContent = text.slice(0, cut);
  turn.querySelector('.coming').textContent = text.slice(cut);
}

// Plays one recording and settles a moment after it has been heard.
// If it cannot be played, the line just stays up long enough to read.
function playSound(file) {
  return new Promise((done) => {
    const wait = (ms) => demoTimers.push(setTimeout(done, ms));
    demoSound.onended = () => wait(DEMO_GAP_MS);
    demoSound.onerror = () => wait(DEMO_LINE_MS);
    demoSound.src = file;
    demoSound.play().catch(() => wait(DEMO_LINE_MS));
  });
}

// The recorded demo visits: Kannada plays on a Kannada screen, and Hindi on every other.
// `lang` is the screen language whose own script a visit's names and answers are shown in.
const DEMOS = [
  { lang: 'kn', lines: DEMO_KN, house: DEMO_HOUSE_KN, shown: demoShownKn, audio: 'demo-audio-kn' },
  { lang: 'hi', lines: DEMO, house: DEMO_HOUSE, shown: demoShown, audio: 'demo-audio' },
];
const demoVisit = () => DEMOS.find((demo) => demo.lang === language()) || DEMOS.find((demo) => demo.lang === 'hi');
const demoFile = (demo, number) => `${demo.audio}/${String(number).padStart(2, '0')}.mp3`;

// The demo button plays the demo visit. While it plays, the same button pauses it and carries on.
function demoButton() {
  if (state.demoPart !== 'playing') return playDemo();
  state.demoPaused = !state.demoPaused;
  if (state.demoPaused) {
    demoSound.pause();
  } else {
    if (!demoSound.ended) demoSound.play().catch(() => {}); // carry on from the middle of a line
    demoResume?.();
    demoResume = null;
  }
  render();
}

// A demo step's answers, put through the checks the server runs on a live reply (checkStretch
// in showcase.js), so each is red for the same reasons a live answer would be, and its card
// shows how it was made. `turns` is the part of the conversation it came from, `earlier` what
// was said before it.
function checkedStep(step, turns, earlier) {
  const reply = step.updates.map((u) => ({ id: u.id, set: FIELDS.filter((f) => u[f.key]).map((f) => ({ field: f.key, quote: step.after, value: u[f.key], sure: !u.unsure?.includes(f.key), shown: null })) }));
  return checkStretch({ turns: turns.map((turn) => ({ voice: turn.who.toLowerCase(), text: turn.text })), reply }, earlier).updates;
}

async function playDemo() {
  // The screen's language chooses the visit, so a language still loading is waited for. Once
  // chosen, the visit plays to its end, its recordings with its own words, whatever the screen
  // changes to meanwhile; only how its names and answers are written follows the screen.
  while (languageLoading) await languageLoading; // a language picked meanwhile is waited for too
  stopGuide();
  if (state.listening) toggleListening(); // the mic must not hear the demo
  // The demo is a household of its own: whatever is on the sheet is put away first, and
  // an earlier run of the demo is replaced rather than saved a second time. The visit is
  // cleared even when the sheet is empty, so a question or a microphone still open for it goes too.
  clearVisit();
  state.saved = state.saved.filter((home) => !home.demo);
  state.demoPart = 'playing';
  // The demo plays on the visit page, whatever the phone was showing.
  if ($('screen').classList.contains('signedout')) openApp(false);
  closeAnswer();
  showPage('talk');
  const demo = demoVisit();
  Object.assign(state.household, demo.house, { demo: true, consent: { given: true, at: new Date().toISOString() } }); // the demo family says yes as soon as the enumerator asks
  const run = (demoRun += 1);
  for (const [i, line] of demo.lines.entries()) {
    const said = heard(line.heard, line.who);
    said.name = line.name; // which of the family is speaking
    if (line.name) said.shown = { [demo.lang]: demo.shown(line).name }; // and the name in the visit's own script (bubble)
    drawTranscript();
    showSaid(said);
    render();
    // Each step of the line: how far into it the words that give its answers end.
    const steps = (line.steps || []).map((step) => ({ ...step, at: (line.heard.indexOf(step.after) + step.after.length) / line.heard.length }));
    // The question just before an answer belongs to the same part of the conversation.
    const before = demo.lines[i - 1]?.who === 'Enumerator' ? [{ who: 'Enumerator', text: demo.lines[i - 1].heard }] : [];
    // `done` is how much of the line has been said, from 0 to 1. Every step whose words
    // have been said lands: the enumerator's name, or answers on the sheet.
    const fresh = {}; // every answer this line has given so far stays marked as just heard
    const land = (done) => {
      while (steps.length && steps[0].at <= done) {
        const step = steps.shift();
        if (step.enumerator && !state.enumerator) state.borrowedName = true;
        meet(step.enumerator);
        if (step.updates) {
          const checked = checkedStep(step, [...before, said], demo.lines.slice(0, i).map((l) => l.heard).join(' '));
          // Each answer keeps the visit's own script beside the English, and the sheet shows it while the screen is in that language.
          const result = applyUpdates(state.persons, checked.map((u, j) => ({ ...u, lang: demo.lang, shown: demo.shown(step.updates[j]) })));
          state.persons = result.persons;
          for (const [id, keys] of Object.entries(result.changed)) fresh[id] = [...new Set([...(fresh[id] || []), ...keys])];
          state.fresh = fresh;
          landed(result.changed, [...before, said], result.quotes, result.checks);
        }
        render();
      }
    };
    // While the recording plays, the bubble follows the voice and the sheet follows the words.
    const following = setInterval(() => {
      if (run !== demoRun || !demoSound.duration) return;
      showSpoken(line.heard, demoSound.currentTime / demoSound.duration);
      land((demoSound.currentTime - DEMO_LAND_S) / demoSound.duration);
    }, 100);
    demoTimers.push(following);
    await playSound(demoFile(demo, i + 1));
    clearInterval(following);
    if (state.demoPaused) await new Promise((go) => { demoResume = go; });
    if (run !== demoRun) return; // the visit was cleared while this line was playing
    showSpoken(line.heard, 1);
    land(1); // whatever is left, and everything when the recording could not be played
  }
  state.demoPart = 'done';
  demoTimers.push(setTimeout(showSaid, DEMO_SAID_MS));
  render();
}

// ---------- a sample household that shows every check ----------

// Opens the made-up household from showcase.js on a filled sheet. It needs no keys and no
// connection. Like the demo it is a household of its own: whatever is on the sheet is put
// away first. It is only looked at: it is never saved, and takes no live input (render).
function openShowcase() {
  stopGuide();
  clearVisit(); // also stops the microphone, and a demo visit still playing
  if ($('screen').classList.contains('signedout')) openApp(false);
  const { persons, lines, read, sources } = showcaseVisit();
  Object.assign(state.household, SHOWCASE_HOUSE, { showcase: true });
  Object.assign(state, { persons, lines, read, sources });
  // Its enumerator leaves with it, as the demo's does, and never replaces one who has introduced themselves.
  if (!state.enumerator) Object.assign(state, { enumerator: SHOWCASE_ENUMERATOR, borrowedName: true });
  showPage('talk');
  drawTranscript();
  render();
}

// ---------- the phone asks, the visitor answers ----------

// For someone trying the app alone on a copy with keys. The enumerator's part is played
// from six recordings, each asking a few simple things at once, the way an enumerator
// talks, and a last one that thanks the family. The visitor answers aloud as the family,
// in as many breaths as they like, and the sheet fills from what they say the usual way.
// The mic is off while a recording plays, so only the answers are heard. It is a taste of
// a visit, not a whole one: what the sheet still lacks stays on the To ask page.
// scripts/voice-asks.mjs voices these words, so a line changed here is voiced again there.
const GUIDE_ASKS = [
  {
    file: 'ask-audio/start.mp3',
    words: 'नमस्ते जी, मैं राहुल वर्मा, जनगणना से आया हूँ। यह फ़ोन हमारी बात सुनकर फ़ॉर्म भरेगा। सबसे पहले घर के मुखिया के बारे में बताइए: उनका पूरा नाम, उम्र, क्या काम करते हैं, और कहाँ तक पढ़े हैं।',
    short: 'मुखिया का नाम, उम्र, काम और पढ़ाई',
    enumerator: 'Rahul Verma',
  },
  {
    file: 'ask-audio/others.mp3',
    words: 'ठीक है। अब बताइए, घर में और कौन-कौन रहता है? सबके नाम, उम्र, और मुखिया से उनका रिश्ता।',
    short: 'घर में और कौन-कौन: नाम, उम्र, रिश्ता',
  },
  {
    file: 'ask-audio/study-work.mp3',
    words: 'अच्छा। अब बाकी सब के बारे में: कौन कहाँ तक पढ़ा है, कौन अभी स्कूल या कॉलेज जाता है, और कौन क्या काम करता है?',
    short: 'बाकी सबकी पढ़ाई और काम',
  },
  {
    file: 'ask-audio/marriage.mp3',
    words: 'घर में किस-किस की शादी हुई है? किसकी शादी किस उम्र में हुई थी, और उनके पति या पत्नी का नाम क्या है?',
    short: 'किसकी शादी हुई, किस उम्र में, किससे',
  },
  {
    file: 'ask-audio/birthplace.mp3',
    words: 'सब लोग कहाँ पैदा हुए थे? कोई कहीं और से आकर यहाँ रहने लगा है, तो कहाँ से आया, क्यों आया, और यहाँ कितने साल से है?',
    short: 'जन्म कहाँ हुआ, कहाँ से आए, कितने साल से यहाँ',
  },
  {
    file: 'ask-audio/language.mp3',
    words: 'घर में कौन सी भाषा बोलते हैं, और किसको कौन सी दूसरी भाषा आती है? और आख़िरी बात, क्या किसी को देखने, सुनने, बोलने या चलने में कोई दिक़्क़त है?',
    short: 'भाषाएँ, और किसी को कोई दिक़्क़त',
  },
  // Said once the last answer has been read. It asks nothing, so Try it ends with it.
  {
    file: 'ask-audio/thanks.mp3',
    words: 'बहुत धन्यवाद जी। आपने जो बताया, वो सब फ़ॉर्म में भर गया है।',
    short: 'धन्यवाद',
    last: true,
  },
];
const GUIDE_SETTLE_MS = 1500; // the speaker needs about this long to settle once the microphone has opened
const GUIDE_QUIET_MS = 3500; // the answer is over once nothing has been said for this long (longer than it takes to cut a clip)
const GUIDE_SOFT_MS = 15000; // soft talk alone holds the next question back at most this long, so a murmuring room never stops Try it

function stopGuide() {
  if (!state.guide) return;
  clearInterval(state.guide.waiting);
  state.guide = null;
  regain = null; // a microphone a call took away during it is not opened again either
  $('consentAsk').hidden = true; // a question Try it asked goes with it, so its answer cannot start the mic later
  micAsked += 1; // and so does a microphone it is still waiting for
  demoSound.pause();
  showSaid();
  if (state.listening) toggleListening();
  render();
}

// The microphone cannot be used here: the visitor types the answers instead. `why` is what went wrong.
function guideTypes(why) {
  state.guide.typing = true;
  state.showTalk = true;
  drawTranscript();
  notice([t('noSpeech'), t('consentDeclined')].includes(why) ? why : `${why} ${t('guideType')}`); // those messages already say to type
}

// Says the enumerator's next line: in the conversation, in the bubble beside the phone,
// and aloud. Then listens for the answer. After the last line it stops.
async function guideAsk() {
  const guide = state.guide;
  if (!guide) return;
  const ask = GUIDE_ASKS[guide.at];
  if (!ask) {
    stopGuide();
    notice(t('guideDone'));
    return;
  }
  guide.at += 1;
  guide.asking = ask.short;
  // The microphone stays open while the phone speaks, and takes nothing in (listenWithSarvam
  // reads `speaking`). Closing it before a recording and opening it again after makes the
  // browser re-route the speaker a few seconds later, which breaks the recording mid-sentence.
  guide.speaking = true;
  if (state.config.stt && !state.listening && !guide.typing) {
    await toggleListening(); // asked for on the first question, while the tap that started this is fresh
    if (state.guide !== guide) return; // stopped while the microphone was being asked for
    if (!state.listening) guideTypes(t('micDenied'));
    // Opening the microphone also unsettles the speaker for a moment, so the first words
    // of a recording started at once come out broken. The phone waits before it speaks.
    else await new Promise((go) => demoTimers.push(setTimeout(go, GUIDE_SETTLE_MS)));
    if (state.guide !== guide) return; // stopped while waiting
  }
  if (!state.config.stt && state.listening) await toggleListening(); // the browser's own recognition cannot be told to ignore the phone, so it is switched off
  showSaid({ who: 'Enumerator', text: ask.words });
  showSpoken(ask.words, 1);
  render();
  await playSound(ask.file);
  if (state.guide !== guide) return; // stopped while the line was playing
  if (ask.last) return guideAsk(); // a thanks waits for no answer: Try it stops here
  // Once said, the line joins the conversation, straight after the note of his name, so
  // that it and the answer reach Claude as one unbroken stretch.
  if (ask.enumerator && !state.enumerator) state.borrowedName = true;
  meet(ask.enumerator);
  const line = heard(ask.words, 'Enumerator');
  line.voice = 'enumerator';
  state.waiting.push(line);
  guide.speaking = false;
  render();
  if (!state.listening && !guide.typing) toggleListening();
}

// Something the visitor said has been read into the sheet. They may still be answering,
// so the next line waits until everything said has been read and nothing more has been
// said for a few seconds. Soft talk counts too, for GUIDE_SOFT_MS at most.
function guideWhenQuiet() {
  const guide = state.guide;
  const since = Date.now();
  clearInterval(guide.waiting);
  guide.waiting = setInterval(() => {
    if (state.guide !== guide) return clearInterval(guide.waiting);
    const now = Date.now();
    const soft = now - lastSoft < GUIDE_QUIET_MS && now - since < GUIDE_SOFT_MS;
    if (visitClips.size || state.filling || state.waiting.length || now - lastSpoke < GUIDE_QUIET_MS || soft) return;
    clearInterval(guide.waiting);
    guideAsk();
  }, 500);
}

// Claude would never take what the visitor said (a 422 or the like), and the notice says so.
// The phone asks the same question once more, then moves on, so Try it never stays stuck.
function guideRefused() {
  const guide = state.guide;
  guide.again = !guide.again;
  if (guide.again) guide.at -= 1;
  guideWhenQuiet();
}

function guideButton() {
  if (state.guide) return stopGuide();
  // Try it is a household of its own too: it never asks its questions on top of another sheet.
  // Clearing the visit also stops a microphone already on, before the visitor is asked.
  clearVisit();
  if ($('screen').classList.contains('signedout')) openApp(false);
  closeAnswer();
  showPage('talk');
  state.guide = { at: 0 };
  // The visitor is the family here, so the phone asks them first, as it would ask a family.
  // Try it carries on from their answer (guideAnswered).
  $('consentAsk').hidden = false;
  render();
}

// The visitor has said whether the phone may listen. With a no they type the answers instead.
async function guideAnswered(given) {
  const guide = state.guide;
  notice(''); // what an earlier Try it said, such as a no, does not hold for this one
  if (!given) guideTypes(t('consentDeclined'));
  else if (!state.config.stt && !browserListens()) guideTypes(t('noSpeech')); // nothing here could hear them, so they type at once
  else if (!state.config.stt) {
    try {
      // Ask for the microphone now, while the tap on their yes is fresh.
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((track) => track.stop());
    } catch {
      if (state.guide === guide) guideTypes(t('micDenied'));
    }
  }
  if (state.guide === guide) guideAsk();
}

// ---------- listening ----------

function stopWithProblem(message) {
  stopListening?.();
  state.listening = false;
  regain = null;
  render();
  if (state.guide) guideTypes(message); // the visitor can carry on by typing
  else notice(message);
}

// Chrome's own recognition, used when there is no Sarvam key.
function listenWithBrowser() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new Recognition();
  recognition.lang = 'hi-IN';
  recognition.continuous = true;
  let on = true;
  const run = visitRun; // words that arrive after the visit has changed are not for the sheet on screen
  recognition.onresult = (event) => {
    if (run !== visitRun) return;
    lastSpoke = Date.now();
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      if (event.results[i].isFinal) understand([{ text: event.results[i][0].transcript }]);
    }
  };
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    on = false;
    // Some browsers have the recognition switched off: Brave, for one, answers "network".
    const missing = ['network', 'service-not-allowed', 'language-not-supported'].includes(event.error);
    stopWithProblem(missing ? t('noSpeech') : t('micProblem', { error: event.error }));
  };
  recognition.onend = () => on && recognition.start(); // it stops by itself after a silence
  recognition.start();
  return () => {
    on = false;
    recognition.stop();
  };
}

const PAD_SECONDS = 0.15; // a little sound either side of a turn, so no word is clipped
const SHORT_SECONDS = 3;  // a turn shorter than this is sent with the language its voice spoke before

// A clip of a visit that has changed since it was recorded: nothing more of it is sent, and it
// is not taken as heard either, so a clip waiting on the phone stays there.
const visitChanged = () => Object.assign(new Error(t('noServer')), { later: true });
// A clip's own signal, which stops its requests once its visit has ended or its time is up, joined
// with a time limit for one request where the browser can (an older one keeps the clip's alone).
const clipSignal = (signal, ms) => (signal && AbortSignal.any ? AbortSignal.any([signal, timeout(ms)].filter(Boolean)) : signal || timeout(ms));

// The turns the server finds in some sound samples, each with its voiceprint (turnsIn), from
// `path`: /api/voiceprint, with ?words=1 for the words of each turn too. Null when that failed.
async function askTurns(samples, path, signal) {
  try {
    const reply = await fetch(path, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: toWav([samples]), signal: clipSignal(signal, SPEECH_MS) });
    return reply.ok ? turnsIn(await reply.json()) : null;
  } catch {
    return null;
  }
}

// A clip as turns, each with the words (from Sarvam) and whose voice it is (from the
// voiceprints kept for this visit). Gives null when the voices could not be read, or no
// turn was found in the clip, and fails like transcribe() when the words could not be fetched.
// `signal` is the clip's (clipSignal).
async function byVoiceprint(clip, signal) {
  const run = visitRun;
  let samples;
  try {
    samples = await toSamples(clip);
  } catch {
    return null;
  }
  const turnsOf = (path) => askTurns(samples, path, signal);
  // Where the server offers it, the words of each turn come back with the turns, so the clip
  // goes up once. If that fails, takes too long or cannot be read, the clip goes up for its
  // turns alone and each turn for its words, as before.
  let cut = state.config.voiceWords ? await turnsOf('/api/voiceprint?words=1') : null;
  if (run !== visitRun) throw visitChanged(); // its voices must not join the next visit's either
  cut ||= await turnsOf('/api/voiceprint');
  if (run !== visitRun) throw visitChanged();
  // The turn cutter found nobody, as it can in a cough or in soft talk: the clip is heard whole instead.
  if (!cut?.length) return null;
  const who = cut.map((turn) => recognise(state.voices, turn));
  // Turns by the same person that follow one another are sent for their words as one.
  const turns = joinTurns(cut, who);
  // Each turn goes with the language its voice was known to speak before this clip.
  const known = turns.map((turn) => state.voices[turn.voice]?.language);
  const words = await Promise.all(turns.map(async (turn, i) => {
    const voice = state.voices[turn.voice];
    const ready = wordsHeard(turn.heard, known[i], SHORT_SECONDS);
    if (ready) {
      if (voice && ready.language) voice.language = ready.language;
      return ready.text;
    }
    // A short turn gives the speech service too little to tell the language from (a
    // two-second Bhojpuri line came back in Gujarati letters), so it is told the
    // language this voice spoke in its longer turns.
    const short = turn.end - turn.start < SHORT_SECONDS;
    const hint = short && known[i] ? `?language=${known[i]}` : '';
    const from = Math.max(0, Math.round((turn.start - PAD_SECONDS) * RATE));
    const to = Math.min(samples.length, Math.round((turn.end + PAD_SECONDS) * RATE));
    let reply;
    let data;
    if (run !== visitRun) throw visitChanged();
    try {
      reply = await fetch('/api/transcribe' + hint, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: toWav([samples.subarray(from, to)]), signal: clipSignal(signal, SPEECH_MS) });
      data = await reply.json();
    } catch (error) {
      throw Object.assign(new Error(t('noServer')), { later: true, timedOut: error.name === 'TimeoutError' });
    }
    if (run !== visitRun) throw visitChanged(); // what its voices spoke is not the next visit's to keep
    const text = transcriptOf(reply, data);
    if (text !== null && voice && !short && data.language) voice.language = data.language;
    if (text !== null) return text;
    const later = reply.ok || reply.status === 503 || reply.status === 429 || data?.error === 'stt_unreachable';
    throw Object.assign(new Error(data?.message || 'Speech recognition failed.'), { later, limit: data?.error === 'limit_reached' });
  }));
  if (run !== visitRun) throw visitChanged();
  // Until the enumerator's voice is known, a label would only say "some voice", so none is sent.
  const labelled = state.voices.some((voice) => voice.role === 'enumerator');
  return turns.map((turn, i) => ({ text: words[i], voice: labelled ? labelOf(state.voices, turn.voice) : undefined, visit: labelled, speaker: turn.voice, seconds: turn.end - turn.start }));
}

// One clip as pieces of conversation, ready for understand(). It fails with `later`
// true when there was no connection to do it with (try again another time), and
// false when the speech service would not take the clip (it never will). `signal`, the
// clip's own, stops its requests (clipSignal).
async function transcribe(clip, first, signal) {
  const run = visitRun;
  if (first) state.firstClip = clip;
  if (!state.filling) setStage('heard');
  // Where the server can tell voices apart by itself, it cuts the clip into turns and each
  // person keeps one voice for the whole visit. If that step fails, the older way below runs.
  const pieces = state.config.voice ? await byVoiceprint(clip, signal) : null;
  if (pieces) return pieces;
  // A clip of a visit that has ended is not sent again with what the next visit knows, such as its introduction.
  if (run !== visitRun) throw visitChanged();
  // Telling voices apart goes through Sarvam's slow batch service (about 6 seconds),
  // so it runs alongside the quick transcript instead of before it. The sheet fills
  // from the quick one; the voices arrive later and confirm who said what.
  const voices = state.intro ? transcribeWithVoices(clip, signal) : null;
  const voiced = async () => (await voices)?.turns.map((turn) => ({ text: turn.text, voice: turn.who }));
  let reply;
  let data;
  try {
    // Sent as WAV: Sarvam and this server's own model both read it, and the server can count its length exactly.
    const wav = await toSamples(clip).then((samples) => toWav([samples]), () => null); // null if this browser cannot read its own clip back
    reply = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': wav ? 'audio/wav' : clip.type }, body: wav || clip, signal: clipSignal(signal, SPEECH_MS) });
    data = await reply.json();
  } catch (error) {
    const turns = await voiced();
    if (turns) return turns;
    throw Object.assign(new Error(t('noServer')), { later: true, timedOut: error.name === 'TimeoutError' });
  }
  const text = transcriptOf(reply, data);
  if (text !== null) return [{ text, voices }];
  const turns = await voiced();
  if (turns) return turns;
  // A reply that said it worked but could not be used is a passing failure: the clip is kept.
  const later = reply.ok || reply.status === 503 || reply.status === 429 || data?.error === 'stt_unreachable';
  throw Object.assign(new Error(data?.message || 'Speech recognition failed.'), { later, limit: data?.error === 'limit_reached' });
}

// A clip that has just been recorded. It joins its visit's queue (clipQueue in voiceprints.js),
// which turns each clip into text as soon as it is recorded but passes the words on in the order
// the clips were recorded. With no connection, or with earlier clips already waiting on the phone,
// it is kept on the phone behind them instead, and so is a clip that failed for a passing reason,
// with every clip after it. A clip that ran out of time, or that the speech service would never
// take, is left out with a notice, and the rest go on. Its requests are stopped when its time is
// up or its visit ends (`run`), and nothing it says afterwards reaches the next visit.
function clipRecorded(clip, first, faint) {
  const home = state.household.id;
  visitClips.add({ clip, first, faint, home, run: visitRun }, !navigator.onLine || state.held[home] ? null : (signal) => transcribe(clip, first, signal));
}

const newClips = () => clipQueue({
  budget: CLIP_MS,
  holdMs: 2 * STORE_MS, // reading the clip, then writing it
  holding: (item) => !navigator.onLine || Boolean(state.held[item.home]),
  apply: (item, said) => (item.take ? item.take(said) : understand(said, item.faint)), // a live final is taken by its session (openLive)
  hold: async (item, error, signal) => {
    await holdClip(item.home, item.clip, item.first, item.faint, item.run, signal);
    if (!error && item.run === visitRun && !signal.aborted) fillHeld(); // with a connection again, the clips kept on the phone go first
  },
  drop: (item, error) => (error.limit ? speechLimitReached() : notice(t('clipLeftOut'))),
});
let visitClips = newClips(); // the visit's clips not yet in the conversation; a new visit starts a new queue (clearVisit)
// Each listening run hands what it heard, clips and live finals alike, to the visit's queue in the
// order it was said, though a run that has stopped can still bring its last words after the next
// run has begun (handoff in live.js). `visitStop` stops what is still on its way for the visit.
const newHandoff = () => handoff((take) => take());
let visitHandoff = newHandoff();
let visitStop = new AbortController();

// A live final joins the visit's queue like a clip, behind every clip and final before it, and is
// taken by its session (`take`) once those have gone. While clips wait on the phone, or there is
// no connection, it is kept on the phone with them, as a clip of its own audio, and read later.
function finalHeard(final, faint, take) {
  const home = state.household.id;
  visitClips.add({ clip: final.audio, first: false, faint, home, run: visitRun, take }, !navigator.onLine || state.held[home] ? null : () => Promise.resolve(final));
}

// A public copy with keys gives each day and each visitor a budget (src/limits.js). When
// the server says one is used up, the app carries on as if that key were not set.
function limitReached(kind) {
  state.config = { ...state.config, [kind === 'claude' ? 'llm' : 'stt']: false, limited: [...new Set([...(state.config.limited || []), kind])] };
}

// The speech budget ran out in the middle of a visit: the next tap on the mic listens
// with the browser's own recognition.
function speechLimitReached() {
  limitReached('speech');
  regain = null;
  if (state.listening) {
    stopListening?.();
    state.listening = false;
  }
  notice(t('limitSpeechNow'));
  render();
}

const idle = (busy) => new Promise((resolve) => {
  const check = () => (busy() ? setTimeout(check, 150) : resolve());
  check();
});

// Back online: reads the waiting clips of the household on screen into its sheet,
// oldest first. Each is deleted once Claude has read every line of it (finishedClips in
// fill), or at once when it has nothing for Claude. It stops at the first clip that cannot
// be done yet and tries again later. Once the visit changes (`run`), nothing more is done
// here: the clip being read is stopped, and no notice, limit or word of it reaches the next visit.
let replaying = null; // the request for the waiting clip being read now, stopped when the visit changes (clearVisit)
async function fillHeld() {
  const home = state.household.id;
  const run = visitRun;
  if (state.catching || !state.held[home] || !state.config.stt || !navigator.onLine) return;
  const catching = {};
  state.catching = catching;
  render();
  let stuck = false;
  let stop = null;
  try {
    for (const item of (await heldClips()).filter((clip) => clip.home === home)) {
      if (run !== visitRun) return; // the enumerator opened another household: the rest waits
      let said = [];
      let replayed = [];
      try {
        stop = new AbortController();
        replaying = stop;
        said = await within(transcribe(new Blob([item.bytes], { type: item.type }), item.first, stop.signal), CLIP_MS, stop);
      } catch (error) {
        if (run !== visitRun) return;
        stuck = error.later && !error.timedOut;
        if (error.limit) limitReached('speech'); // the clips wait on the phone for another day
        else if (!stuck) notice(t('clipLeftOut')); // it ran out of time, or will never be taken: left out, and the rest go on
      }
      if (run !== visitRun) return;
      if (!stuck) {
        // understand() gives back the lines it made, which went to Claude when Claude reads them.
        const llm = state.config.llm;
        replayed = understand(said, item.faint, item.key) || [];
        if (!replayed.length || !llm) finishClips([item.key], home); // nothing in it for Claude
        // Deleted only once Claude has read it (finishedClips in fill); until then it stays on the phone.
        else await idle(() => run === visitRun && withClaude({ key: item.key, done: stored.done(item.key), waiting: state.waiting, filling: state.filling }));
      }
      if (run !== visitRun) return; // the enumerator opened another household: the rest waits
      // Its lines are known by the clip's key too, as Claude's voices can swap them for others (confirmVoices).
      replayed = [...replayed, ...state.lines.filter((line) => line.held === item.key), ...state.waiting.filter((line) => line.held === item.key)];
      const replayedIds = new Set(replayed.map((line) => line.id).filter(Boolean));
      const replayedClips = new Set(replayed.map((line) => line.clip).filter(Boolean));
      const pendingReplay = state.waiting.some((line) => replayed.includes(line) || replayedIds.has(line.id) || (line.clip && replayedClips.has(line.clip)));
      if (stuck || pendingReplay) {
        // Not read into the sheet: take only this clip's words back out and rebuild its preview.
        stuck = true;
        const rolled = rollbackHeld({
          lines: state.lines,
          waiting: state.waiting,
          preview: state.preview,
          replayed,
          persons: state.persons,
          sources: state.sources,
          llm: state.config.llm,
          personOf: (line) => (line.visit ? voiceOf(state.voices, line.voice)?.person : undefined),
        });
        state.lines = rolled.lines;
        state.waiting = rolled.waiting;
        state.preview = rolled.preview;
        if (!state.waiting.length) {
          clearTimeout(state.backoff?.timer); // the clip is sent again later instead
          state.backoff = null;
        }
        drawTranscript();
        break;
      }
      render();
    }
  } catch {
    stuck = true; // the phone's storage could not be read
  } finally {
    if (replaying === stop) replaying = null;
    if (state.catching === catching) state.catching = false;
    render();
  }
  if (!stuck && run === visitRun) fillHeld(); // clips recorded in the meantime
}

// From the Homes page: every household with clips waiting, one after another.
async function fillAll() {
  for (const home of state.saved.filter((h) => state.held[h.id])) {
    if (state.household.id === home.id) fillHeld();
    else openHousehold(home.id);
    await idle(() => state.catching);
    if (state.held[home.id]) break; // still no connection for it
  }
  showPage('homes');
}

// ---------- live words (?stt=live, docs/live.md) ----------

// Opening the app with ?stt=live, where Sarvam is there, brings the words while people talk: the
// microphone goes to Sarvam's real-time speech to text (public/live.js), and the clips cut as
// always only tell the voices apart. When live words fail, the clips carry the words again, for
// the rest of the visit.
const LIVE_ASKED = new URLSearchParams(location.search).get('stt') === 'live';
const LABEL_WAIT_MS = 1500; // the longest a final waits for its voice before it goes on to Claude without one
const VOICE_SLACK = 0.5;    // a final ends with the half second of quiet that ended it: its voice is known once the clips reach its speech
const FLUSH_TALK_MS = 8000; // a final is asked for after this much talk with no pause in it
const HANDOFF_MS = 8000;    // the longest a stopped run may hold back the next one's words
let liveOffRun = -1;        // the visit in which live words failed
const liveWanted = () => LIVE_ASKED && state.config.stt && !state.config.localSpeech && liveOffRun !== visitRun;

// Live words for the visit `run`, from the microphone's `stream`. Partials show in grey as they
// come (drawTranscript). Each final joins the visit's queue (finalHeard, through `give`, the
// listening run's place in the order), and when its turn comes goes to the instant answers at once
// (understand) and waits for its voice, at most LABEL_WAIT_MS, before going on to Claude (fill).
// The voices come from the clips cut as always, sent to /api/voiceprint for their turns alone
// (`voices`): a final takes the voice that covers most of it (voiceAt). Nothing reaches another
// visit. In Try it, Sarvam hears silence while the phone itself speaks, and a final over that
// audio brings no words (liveSession), whenever it comes. `fail(problem)` is told when live words
// stop working, with what they had not turned into words as clips. Gives { faint, clock(),
// voices(), flush(), end() }, or throws when they cannot start.
async function openLive(stream, run, fail, give) {
  const partials = new Map();
  const turns = [];        // the voices heard in the clips, on the live clock: { start, end, voice }
  let heardTo = -Infinity; // how far along the live clock the voices are known
  const reads = taskLine(() => run === visitRun, visitStop.signal); // clips are read for their voices one at a time, in order
  const pending = [];      // finals waiting for their voice, in order: { lines, start, end, since }
  let started = Date.now();
  // A final's lines take the voice that covers most of it, labelled for Claude as the clip path
  // labels a turn (byVoiceprint): once the enumerator's voice is known, and never in Try it, where
  // all that is heard is the family's (understand).
  const label = ({ lines, start, end }) => {
    const { voice, seconds } = voiceAt(turns, start, end);
    const labelled = !state.guide && voice >= 0 && state.voices.some((known) => known.role === 'enumerator');
    for (const line of lines) {
      delete line.waitVoice;
      if (state.guide) continue;
      Object.assign(line, { speaker: voice, seconds });
      if (!labelled) continue;
      line.voice = labelOf(state.voices, voice);
      line.visit = true;
      line.who = line.voice === 'enumerator' ? 'Enumerator' : 'Family';
      line.name = voiceOf(state.voices, line.voice)?.name;
    }
  };
  // The finals whose voice is known, or that have waited long enough, take it and go on to
  // Claude, in order. With `all`, every one goes now.
  const release = (all = false) => {
    let moved = false;
    while (pending.length) {
      const final = pending[0];
      const known = !state.config.voice || state.guide || !Number.isFinite(final.end) || heardTo >= final.end - VOICE_SLACK;
      if (!all && !known && Date.now() - final.since < LABEL_WAIT_MS) break;
      label(pending.shift());
      moved = true;
    }
    if (moved && run === visitRun) {
      drawTranscript();
      fill();
    }
  };
  const done = () => {
    release(true);
    if (livePartials === partials) livePartials = null;
  };
  // A final whose turn in the visit's queue has come.
  const take = ({ text, start, end }, faint) => {
    if (run !== visitRun) return;
    const lines = understand([{ text, waitVoice: true }], faint);
    if (!lines?.length) return;
    pending.push({ lines, start, end, since: Date.now() });
    setTimeout(release, LABEL_WAIT_MS);
    release();
  };
  const live = {
    faint: false, // someone talked too softly since the last final: what comes of it is marked for checking
    clock: () => (Date.now() - started) / 1000,
    // A clip recorded from `from` to `to` on the live clock: its voices, when it was kept (`sound`).
    // Nothing more of it is read, or sent, once the visit has changed.
    voices(sound, from, to) {
      reads.add(async (signal) => {
        let cut = null;
        if (sound && state.config.voice) {
          try {
            const samples = await toSamples(sound);
            if (signal.aborted || run !== visitRun) return;
            cut = await askTurns(samples, '/api/voiceprint', signal);
          } catch { /* this browser could not read the clip back: no voices from it */ }
        }
        if (run !== visitRun) return; // its voices must not join the next visit's
        for (const turn of cut || []) turns.push({ start: from + turn.start, end: from + turn.end, voice: recognise(state.voices, turn) });
        heardTo = Math.max(heardTo, to);
        release();
      });
    },
    // A sentence has ended: Sarvam is asked for its final now.
    flush: () => session.flush(),
    // The microphone has stopped: the last words still come, and what was not turned into words
    // goes as clips, after them. Resolves once all of it has been handed on.
    end() {
      return session.stop().then((kept) => {
        done();
        for (const sound of kept) give(() => clipRecorded(sound, false, live.faint));
        drawTranscript();
      });
    },
  };
  const session = await startLive({
    stream,
    language: liveLanguage(language()),
    muted: () => Boolean(state.guide?.speaking),
    onPartial({ utterance, text }) {
      if (run !== visitRun || state.guide?.speaking || !text.trim()) return;
      partials.set(utterance, text);
      if (!state.filling) setStage('heard');
      drawTranscript();
    },
    // Every sentence settles here, in order: with its words, or with none and its speech as a clip
    // for the clip path, in its place, or with nothing at all.
    onFinal(final) {
      partials.delete(final.utterance);
      drawTranscript();
      if (run !== visitRun || (!final.text.trim() && !final.clip)) return;
      const { faint } = live;
      live.faint = false;
      if (final.text.trim()) give(() => finalHeard(final, faint, (said) => take(said, faint)));
      else give(() => clipRecorded(final.clip, false, faint));
    },
    onError(problem) {
      done();
      fail(problem);
    },
  });
  started = Date.now(); // the live clock starts with the first sound the session reads
  livePartials = partials;
  return live;
}

// Records the whole visit as a chain of short clips, cut at pauses, because Sarvam's quick
// endpoint takes clips under 30 seconds. Silent clips are dropped. With live words on (openLive)
// the words come from those instead, and each clip only tells the voices apart; when live words
// stop working, the clips carry the words again for the rest of the visit.
async function listenWithSarvam() {
  const run = visitRun; // the visit these clips belong to
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // Safari can open the level meter suspended, and it then reads only silence. It is started
  // at once, and again whenever the phone suspends it.
  const audio = new AudioContext();
  const wake = () => audio.state !== 'running' && audio.state !== 'closed' && audio.resume().catch(() => {});
  wake();
  audio.onstatechange = wake;
  const meter = audio.createAnalyser();
  audio.createMediaStreamSource(stream).connect(meter);
  const samples = new Float32Array(meter.fftSize);
  const type = recorderType((kind) => MediaRecorder.isTypeSupported?.(kind));
  // This run's place in the order things heard go on in (handoff in live.js). Nothing it brings
  // reaches another visit.
  const source = visitHandoff.open();
  const give = (take) => source.give(() => run === visitRun && take());
  // Live words where asked for. If they cannot start, the clips carry the words as always.
  let live = null;
  if (liveWanted()) {
    try {
      live = await openLive(stream, run, (problem) => fallBack(problem), give);
    } catch {
      liveOffRun = run;
    }
  }

  let clip;
  // Where each clip ends is clipCutter's (voiceprints.js): by the fixed levels, or by the level
  // of the room when ?vad=room turned it on (roomLevels).
  const cutter = clipCutter(!state.guide && !state.enumerator && !state.lines.length, Date.now(), { fixed: !roomLevels() }); // nothing said yet, so the first clip should be the introduction
  let deaf = false; // in Try it, while the phone itself is speaking: the microphone is open but takes nothing in
  let talkSince = null; // with live words on: since when there has been talk with no final asked for
  const startClip = () => {
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
    const mine = { recorder, parts: [], how: null, live, from: live?.clock() };
    mine.stopped = new Promise((settle) => { mine.settle = settle; });
    recorder.ondataavailable = (event) => event.data.size && mine.parts.push(event.data);
    // The last clip finishes only after the microphone has stopped. If the visit has changed by
    // then, it is dropped, and so is a clip that holds no sound. It goes with the type it was recorded in.
    recorder.onstop = () => {
      const { keep, first, faint } = mine.how || cutter.sofar(); // a microphone taken away stops the clip by itself
      const sound = new Blob(mine.parts, { type: recorder.mimeType || type });
      mine.settle();
      if (run !== visitRun) return;
      // With live words on, the words come from them, and the clip only tells the voices apart.
      if (mine.live) mine.live.voices(keep && sound.size ? sound : null, mine.from, mine.to ?? mine.live.clock());
      else if (keep && sound.size) give(() => clipRecorded(sound, first, faint));
    };
    recorder.start();
    clip = mine;
  };
  // `how` is the clip's ending from clipCutter: whether it is kept, faint, and may be the introduction.
  const endClip = (how) => {
    clip.how = how;
    clip.to = clip.live?.clock();
    if (clip.recorder.state !== 'inactive') clip.recorder.stop(); // a microphone taken away has stopped it already
  };
  // Live words stopped working: the clips carry the words for the rest of the visit. The clip
  // being recorded is thrown away, as the live session hands back the same speech as clips, which
  // go first, in order.
  const fallBack = ({ clips: kept }) => {
    if (!live || run !== visitRun) return;
    const { faint } = live;
    live = null;
    liveOffRun = run;
    endClip({ keep: false });
    startClip();
    cutter.restart(Date.now());
    for (const sound of kept) give(() => clipRecorded(sound, false, faint));
    notice(t('liveStopped'));
  };
  // A recorder that will not start ends this run before it has begun: it gives up its place in the
  // order at once, so the clips of later runs are not held back behind it, and lets go of the
  // microphone and of live words.
  startRun(source, startClip, () => {
    live?.end();
    stream.getTracks().forEach((track) => track.stop());
    audio.onstatechange = null;
    audio.close();
  });

  const timer = setInterval(() => {
    const speaking = Boolean(state.guide?.speaking);
    if (deaf && !speaking) {
      // The phone has finished its line: what was recorded of its own voice is thrown away.
      endClip({ keep: false });
      startClip();
      cutter.restart(Date.now());
    }
    deaf = speaking;
    meter.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
    const { heard: sound, end, faint, talking } = cutter.hear(level, Date.now(), deaf);
    if (sound === 'speech') lastSpoke = Date.now();
    else if (talking) lastSoft = Date.now();
    if (live && faint) live.faint = true;
    waveHeard = deaf ? 0 : Math.min(1, level / (LOUD * 4)); // the line shows what the phone hears
    $('faint').hidden = !faint;
    if (end) {
      endClip(end);
      startClip();
    }
    // With live words on, a sentence ends where a clip does, at the same pause, so the final for
    // it comes then, and not only when Sarvam hears the end of a whole reply. Long talk with no
    // pause gets one every FLUSH_TALK_MS.
    if (live) {
      if (sound === 'speech') talkSince ??= Date.now();
      if (end || (talkSince !== null && Date.now() - talkSince >= FLUSH_TALK_MS)) {
        live.flush();
        talkSince = null;
      }
    }
  }, TICK_MS);

  const stop = () => {
    clearInterval(timer);
    $('faint').hidden = true;
    const last = clip;
    endClip(cutter.sofar()); // what was said up to now is sent
    const ended = live?.end(); // its last words still come
    live = null;
    // A later run's words go on only after this one's last clip and last live words, or after
    // HANDOFF_MS should those never come.
    Promise.race([Promise.all([last.stopped, ended]), new Promise((wait) => setTimeout(wait, HANDOFF_MS))]).finally(() => source.done());
    stream.getTracks().forEach((track) => track.stop());
    audio.onstatechange = null;
    audio.close();
  };
  stop.track = stream.getAudioTracks()[0]; // looked at when the app comes back on screen
  // A call, or the screen locking, can take the microphone away (micLost). So can a level meter
  // still not running a second later: the enumerator is asked to tap the mic again.
  for (const track of stream.getAudioTracks()) track.onended = track.onmute = () => micLost(stop, t('micLost'));
  setTimeout(() => audio.state !== 'running' && audio.state !== 'closed' && micLost(stop, t('micTapAgain')), 1000);
  return stop;
}

// The microphone was taken away while listening, by a call or the screen locking, or could not
// be started. `stop` is the recording it happened to, and only that one, still running, counts.
// What was recorded is sent, and the microphone is opened again once the app is back on screen,
// for the same visit and the same Try it, unless the enumerator stops it meanwhile. Until then
// `why` says what happened.
function micLost(stop, why) {
  if (stopListening !== stop || !state.listening) return;
  stopListening();
  state.listening = false;
  regain = { run: visitRun, guide: state.guide };
  notice(why);
  render();
}

// Back on screen: the lock that keeps the screen on was let go while hidden, so it is asked for
// again, and a microphone that was taken away, or has died meanwhile, is opened again.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  keepAwake(state.listening);
  const track = state.listening && stopListening?.track;
  const dead = Boolean(track) && (track.readyState === 'ended' || track.muted);
  const lost = regain && regain.run === visitRun && regain.guide === state.guide && !state.listening;
  if (!dead && !lost) return;
  if (state.listening) {
    stopListening?.();
    state.listening = false;
  }
  notice('');
  toggleListening();
});

const browserListens = () => Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

// How pauses are found. The fixed levels are the default. Opening the app with ?vad=room turns
// on learning the room's level (soft talk kept), and this phone remembers it; ?vad=fixed turns
// it off again (vadMode in voiceprints.js).
let vad;
try {
  vad = vadMode(new URLSearchParams(location.search).get('vad'), localStorage.getItem('vad'));
  if (vad.remember) localStorage.setItem('vad', vad.remember);
  else localStorage.removeItem('vad');
} catch {
  vad = vadMode(new URLSearchParams(location.search).get('vad'), null); // no storage: the address alone decides, for this page
}
const roomLevels = () => vad.room;

async function toggleListening() {
  regain = null; // the enumerator has taken over the mic, so it is not opened again by itself
  if (state.listening) {
    stopListening?.();
    state.listening = false;
    render();
    return;
  }
  if (!state.configured) return; // the mic waits until the server has said how speech is turned into text
  if (!state.config.stt && !browserListens()) {
    // Nothing here can turn speech into text, so instead of a mic that listens to nothing, the box for typing opens.
    if (state.guide) guideTypes(t('noSpeech'));
    else {
      state.showTalk = true;
      drawTranscript();
      notice(t('noSpeech'));
    }
    render();
    return;
  }
  // The phone listens to a household only once the family has said it may.
  if (!state.household.consent?.given) {
    $('consentAsk').hidden = false;
    return;
  }
  // Once a visit, the server opens its connections and gets Claude ready while the mic opens
  // and the enumerator introduces themselves, so the first answers wait for neither. Nothing waits for it.
  if (warmedRun !== visitRun && (state.config.llm || state.config.stt)) {
    warmedRun = visitRun;
    fetch('/api/warm', { method: 'POST' }).catch(() => {});
  }
  // Opening the microphone can take a while, as the browser may ask first. If meanwhile it was
  // asked for again, the visit changed or Try it stopped, this one is not wanted: it is shut at once.
  const asked = (micAsked += 1);
  try {
    const stop = state.config.stt ? await listenWithSarvam() : listenWithBrowser();
    if (asked !== micAsked) return stop();
    stopListening = stop;
    state.listening = true;
    render();
  } catch {
    if (asked === micAsked) notice(t('micDenied'));
  }
}

// The family's answer to "may this phone listen?", kept with the household: yes or no, and
// when. Nothing they said is kept. With a no the mic stays off and the answers are typed.
function consent(given) {
  state.household.consent = { given, at: new Date().toISOString() };
  $('consentAsk').hidden = true;
  if (state.guide) return guideAnswered(given);
  if (given) return toggleListening();
  state.showTalk = true;
  drawTranscript();
  notice(t('consentDeclined'));
}

// ---------- read back and finish ----------

function readToFamily() {
  const text = readback(state.persons);
  $('says').textContent = text;
  $('says').hidden = false;
  if (!('speechSynthesis' in window)) return;
  const voice = new SpeechSynthesisUtterance(text);
  voice.lang = 'hi-IN';
  speechSynthesis.cancel();
  speechSynthesis.speak(voice);
}

async function showShare() {
  showPage('share');
  const { consent: asked } = state.household;
  $('consentLine').hidden = !asked?.given;
  $('consentLine').textContent = asked?.given ? t('consentAt', { time: new Date(asked.at).toLocaleString() }) : '';
  drawSheet($('shareSheet'), false);
  const link = `${location.origin}${location.pathname}#s=${await encodeShare(state.persons)}`;
  $('qr').textContent = '';
  try {
    const code = qrcode(0, 'L');
    code.addData(link);
    code.make();
    const image = document.createElement('img');
    image.src = code.createDataURL(3, 8);
    image.alt = t('qrAlt');
    $('qr').append(image);
  } catch {
    $('qr').textContent = t('qrTooBig');
  }
}

// Which house a sheet belongs to is asked once, in its own form, when the enumerator is
// done with the household: on "Finish", or on "Next household" with no connection. It can
// be left for later, and changed by tapping the line above the sheet.
const HOUSE = [['houseNo', 'house'], ['buildingNo', 'building'], ['blockNo', 'block']];
const housed = () => HOUSE.some(([, key]) => state.household[key]);
let afterHouse = null; // what to carry on with once the form closes

function askHouse(then) {
  afterHouse = then;
  for (const [id, key] of HOUSE) $(id).value = state.household[key];
  $('houseAsk').hidden = false;
  $('houseNo').focus();
}

function closeHouse(save) {
  if (save) for (const [id, key] of HOUSE) state.household[key] = $(id).value.trim();
  $('houseAsk').hidden = true;
  render();
  const then = afterHouse;
  afterHouse = null;
  then?.();
}

// Takes the household off the screen and starts a blank one: the sheet, the
// conversation, and a demo visit still playing. What was on screen stays saved.
function clearVisit() {
  // The microphone stops with the visit it was listening to: its recorder, its stream and
  // its level meter (listenWithSarvam). Its last clip and anything still on its way are then
  // dropped (visitRun), and a question still open is closed, so none of it lands in the next visit.
  if (state.listening) {
    stopListening?.();
    state.listening = false;
  }
  visitRun += 1;
  micAsked += 1; // a microphone still being asked for is shut as soon as it opens
  clearTimeout(state.backoff?.timer); // words of this visit are not sent again
  visitClips.end(); // nor are its clips still on their way passed on: their requests are stopped
  visitClips = newClips();
  visitHandoff = newHandoff();
  visitStop.abort(); // nor are the voices of its live words still being read (openLive)
  visitStop = new AbortController();
  replaying?.abort(Object.assign(new Error('The visit has changed.'), { ended: true })); // nor is a waiting clip still being read (fillHeld)
  replaying = null;
  state.catching = false; // so the next household's waiting clips can be read at once
  extracting?.abort(); // and a request still on its way for them is stopped
  extracting = null;
  regain = null; // nor is its microphone opened again
  livePartials = null; // nor are its live words still being said shown
  $('consentAsk').hidden = true;
  $('houseAsk').hidden = true;
  afterHouse = null;
  demoTimers.forEach(clearTimeout);
  demoTimers = [];
  demoRun += 1;
  demoSound.pause();
  demoResume = null;
  state.guide = null;
  showSaid();
  if (state.borrowedName) {
    // The demo visit's enumerator leaves with it, so a real visit starts with a real introduction.
    Object.assign(state, { enumerator: '', intro: null, voices: [], borrowedName: false });
  }
  Object.assign(state, { persons: [], fresh: {}, sources: {}, open: {}, lines: [], waiting: [], backoff: null, filling: false, preview: null, read: '', firstClip: null, introVoice: -1, voices: state.voices.filter((voice) => voice.role === 'enumerator'), demoPart: 'talk', demoPaused: false, skip: 0, showTalk: false, household: newHousehold() });
  $('says').hidden = true;
  setStage('');
  closeAnswer();
}

// Starts the next household without reloading. The enumerator stays signed in
// and the app keeps their name and voice, so they do not introduce themselves again.
function nextHousehold() {
  if (state.listening) toggleListening();
  clearVisit();
  notice(''); // what was said about the last household does not hold for this one
  drawTranscript();
  render();
  showPage('talk');
}

// Puts a saved household back on screen, to check, correct or carry on with it.
function openHousehold(id) {
  const home = state.saved.find((h) => h.id === id);
  if (!home) return;
  if (state.listening) toggleListening();
  clearVisit();
  const { persons, ...details } = home;
  state.household = details;
  state.persons = persons.map((p) => ({ ...p }));
  drawTranscript();
  render();
  showPage('talk');
  fillHeld();
}

function exportAll() {
  const link = document.createElement('a');
  // The mark at the front tells a spreadsheet the file is Unicode, so Hindi names open correctly.
  link.href = URL.createObjectURL(new Blob(['\ufeff', toCsv(state.saved)], { type: 'text/csv' }));
  link.download = 'ginti-ghar-households.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000); // let go of at once, Safari can lose the download
}

function deleteAll() {
  if (!confirm(t('deleteAllConfirm', { n: state.saved.length }))) return;
  dropClips([], state.saved.map((h) => h.id));
  state.saved = [];
  storeHouseholds();
  clearVisit();
  drawTranscript();
  render();
}

// ---------- language and sign-in ----------

// Puts the chosen language on every piece of text in the page.
function applyLanguage() {
  document.documentElement.lang = language();
  document.documentElement.dir = rightToLeft() ? 'rtl' : 'ltr';
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t(node.dataset.t);
  for (const node of document.querySelectorAll('[data-t-placeholder]')) node.placeholder = t(node.dataset.tPlaceholder);
  for (const node of document.querySelectorAll('[data-t-aria]')) node.setAttribute('aria-label', t(node.dataset.tAria));
  for (const node of document.querySelectorAll('[data-t-title]')) node.title = t(node.dataset.tTitle);
  for (const pick of document.querySelectorAll('.lang')) pick.value = language();
  $('notice').dataset.hide = $('setup').dataset.hide = t('hide');
  setStage(state.stage, state.stageCount);
  drawTranscript();
  render();
  if (!$('share').hidden) drawSheet($('shareSheet'), false);
}

// The sign-in is a stand-in: it checks nothing. It is remembered until the tab is closed.
const signedIn = () => {
  try {
    return sessionStorage.getItem('signedIn') === '1';
  } catch {
    return false;
  }
};

function openApp(atOnce) {
  try {
    sessionStorage.setItem('signedIn', '1');
  } catch { /* the sign-in screen just shows again after a reload */ }
  $('screen').classList.remove('signedout');
  placeDemoButton();
  $('login').classList.add('gone');
  // The app fades in over the sign-in screen. `instant` then pins the end state,
  // because a browser pauses a fade in a tab that is not on screen.
  const settle = () => {
    $('screen').classList.add('instant');
    $('login').hidden = true;
  };
  if (atOnce) settle();
  else setTimeout(settle, 600);
}

// Back to the sign-in screen. The screen is cleared, along with the enumerator's
// name and voice sample. Saved households stay on the phone.
function signOut() {
  if (state.listening) toggleListening();
  clearVisit();
  state.enumerator = '';
  state.intro = null;
  state.voices = [];
  try {
    sessionStorage.removeItem('signedIn');
  } catch { /* nothing was remembered */ }
  drawTranscript();
  render();
  showPage('talk');
  $('login').hidden = false;
  $('screen').classList.remove('instant');
  $('screen').classList.add('signedout');
  placeDemoButton();
  requestAnimationFrame(() => $('login').classList.remove('gone'));
}

// ---------- start ----------

async function start() {
  if (location.hash.startsWith('#s=')) {
    try {
      state.persons = await decodeShare(location.hash.slice(3));
      state.viewing = true;
      openApp(true);
      showPage('share');
      $('tabs').hidden = true;
      $('qr').hidden = true;
      $('nextBtn').hidden = true;
      drawSheet($('shareSheet'), false);
      return;
    } catch {
      notice(t('badLink'));
    }
  }
  if (signedIn()) openApp(true);

  for (const tab of document.querySelectorAll('.tabs button')) tab.addEventListener('click', () => showPage(tab.dataset.page));
  $('nextOpen').addEventListener('click', () => showPage('ask'));
  $('nextSkip').addEventListener('click', () => {
    state.skip += 1;
    drawAsk();
  });
  $('toSheet').addEventListener('click', () => showPage('talk'));
  $('talkBtn').addEventListener('click', () => {
    // From another page the tap goes to the visit and opens the conversation there.
    state.showTalk = state.page === 'talk' ? !state.showTalk : true;
    showPage('talk');
    drawTranscript();
  });
  $('answerClose').addEventListener('click', closeAnswer);
  $('answerLabel').tabIndex = -1; // where the keyboard starts in an answer (openAnswer)
  document.addEventListener('keydown', (event) => event.key === 'Escape' && state.answer && closeAnswer());
  $('answerClear').addEventListener('click', () => setAnswer(''));
  $('answerOk').addEventListener('click', confirmAnswer);
  $('answer').addEventListener('click', (event) => event.target === $('answer') && closeAnswer()); // a tap outside the card closes it
  $('answerForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const person = state.persons.find((p) => p.id === state.answer.personId);
    if (!keepsTyped(person, state.answer, $('answerInput').value)) return closeAnswer();
    setAnswer($('answerInput').value);
  });
  $('newHouseBtn').addEventListener('click', nextHousehold);
  $('exportBtn').addEventListener('click', exportAll);
  $('deleteAllBtn').addEventListener('click', deleteAll);
  $('fillAllBtn').addEventListener('click', fillAll);
  $('nextHeldBtn').addEventListener('click', () => (housed() ? nextHousehold() : askHouse(nextHousehold)));
  $('houseLine').addEventListener('click', () => askHouse(null));
  $('houseLater').addEventListener('click', () => closeHouse(false));
  $('consentYes').addEventListener('click', () => consent(true));
  $('consentNo').addEventListener('click', () => consent(false));
  // A tap outside leaves it unanswered, and Try it, if it asked, does not start.
  $('consentAsk').addEventListener('click', (event) => { if (event.target === $('consentAsk')) { $('consentAsk').hidden = true; stopGuide(); } });
  $('houseAsk').addEventListener('click', (event) => event.target === $('houseAsk') && closeHouse(false)); // a tap outside the form leaves it for later
  $('houseForm').addEventListener('submit', (event) => {
    event.preventDefault();
    closeHouse(true);
  });
  // During Try it the mic stops it, and during the demo visit it pauses it and carries on.
  $('mic').addEventListener('click', () => (state.guide ? stopGuide() : state.demoPart === 'playing' ? demoButton() : toggleListening()));
  $('demoBtn').addEventListener('click', demoButton);
  $('showcaseBtn').addEventListener('click', (event) => {
    event.preventDefault(); // opened here rather than by loading the page again, so it works with no connection
    openShowcase();
  });
  $('guideBtn').addEventListener('click', guideButton);
  $('readBtn').addEventListener('click', readToFamily);
  $('finishBtn').addEventListener('click', () => {
    const waiting = state.persons.filter((p) => !p.approved).length;
    if (waiting) return notice(t('approveFirst', { n: waiting }));
    if (state.listening) toggleListening();
    if (housed()) showShare();
    else askHouse(showShare);
  });
  $('nextBtn').addEventListener('click', nextHousehold);
  $('typeForm').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.configured) return; // what was typed stays in the box until the server has said whether Claude can read it
    understand([{ text: $('typeBox').value }]);
    $('typeBox').value = '';
  });
  // The recorded demo and the sample household need nothing from the network, so their buttons
  // show at once, and ?showcase=1 opens the sample at once. Everything live waits for the server
  // below, which can take a long time on a poor connection.
  state.ready = true;
  if (new URLSearchParams(location.search).has('showcase')) openShowcase();
  else render();

  try {
    state.config = await (await fetch('/api/config', { signal: timeout(SPEECH_MS) })).json(); // a stalled answer counts as no connection
    localStorage.setItem('config', JSON.stringify(state.config));
  } catch {
    // No connection: carry on with what the server said last time, so the visit can still be recorded.
    let last = null;
    try {
      last = JSON.parse(localStorage.getItem('config'));
    } catch { /* nothing was remembered */ }
    state.config = last || { llm: false, stt: false };
    if (!last) notice(t('noServer'));
  }
  try {
    for (const clip of await heldClips()) state.held[clip.home] = (state.held[clip.home] || 0) + 1;
  } catch { /* this browser has no storage for clips: they are sent as before, and lost with no connection */ }
  addEventListener('online', fillHeld);
  setInterval(fillHeld, 20000); // a phone does not always say when the signal is back

  state.configured = true;
  render();
  fillHeld();
}

$('printBtn').addEventListener('click', () => window.print());
// The census schedule (schedule.js): the 40 items of the gazette, one A4 page per person, in a
// window of its own that prints at once. The window opens on the tap itself, as a browser blocks
// one opened later.
const scheduleBtn = el('button');
Object.assign(scheduleBtn, { id: 'scheduleBtn', type: 'button' });
scheduleBtn.dataset.t = 'printSchedule';
$('printBtn').after(scheduleBtn);
scheduleBtn.addEventListener('click', () => {
  const page = window.open();
  if (!page) return;
  page.document.write(scheduleHtml({ ...state.household, persons: state.persons, enumerator: state.enumerator }));
  page.document.close();
  page.print();
});
$('notice').addEventListener('click', () => notice(''));
$('signOut').addEventListener('click', signOut);
$('startBtn').addEventListener('click', () => openApp(false));
for (const pick of document.querySelectorAll('.lang')) {
  // The picker in the top bar is narrow, so it shows each language's own name alone. The start screen has room for both.
  const roomy = Boolean(pick.closest('.logincard'));
  for (const [code, own, english] of LANGS) pick.add(new Option(roomy && code !== 'en' ? `${own} · ${english}` : own, code));
  pick.addEventListener('change', async () => {
    const loading = (languageLoading = setLanguage(pick.value));
    await loading;
    if (languageLoading === loading) languageLoading = null;
    applyLanguage();
  });
}
state.household = newHousehold();
// Runs of the demo visit, including ones saved before the demo kept a single household,
// and households saved twice are tidied away when the app opens.
// A run of the Kannada visit is known only by the demo flag playDemo puts on it: its names
// are common ones, so a real household must never be taken for it by its names.
// A household now says whether it is the demo (newHousehold), so a real one at the demo's house
// number is never taken for it. One saved before that, with no flag at all, is taken for the
// Hindi demo only when it is exactly what a whole run of the demo leaves: at the demo's house,
// with the same people and every answer the same. Anything less sure is kept.
const demoPerson = (p) => KEYS.map((key) => p[key] ?? '').join('\u0001');
const DEMO_RECORD = DEMO.flatMap((line) => line.steps || []).filter((step) => step.updates)
  .reduce((persons, step) => applyUpdates(persons, step.updates).persons, []).map(demoPerson).sort().join('\n');
const isDemoHome = (home) => home.demo === true || (home.demo === undefined && home.house === DEMO_HOUSE.house && home.building === DEMO_HOUSE.building && home.block === DEMO_HOUSE.block && (home.persons || []).map(demoPerson).sort().join('\n') === DEMO_RECORD);
// The sample household is never saved; one an earlier copy of the app did save goes too.
state.saved = tidyHomes(loadHouseholds().filter((home) => !home.showcase), isDemoHome);
storeHouseholds();
// The notices share one area under the top bar, which scrolls when several show at once, so they
// never push the visit under the mic (style.css). The note about keys joins them on a narrow screen.
const notices = el('div', 'notices');
$('notice').before(notices);
notices.append($('notice'), $('faint'), $('held'));
// The demo button and the note about keys are for whoever is trying the app out, not part
// of the app, so on a wide screen they sit beside the phone. On a narrow one, or a phone on its
// side, that panel is hidden, and they go inside the app so the demo can still be played.
// These sizes match the media queries in style.css.
const wideScreen = matchMedia('(min-width: 1001px), (min-width: 901px) and (min-height: 501px)');
// The sample household that shows every check opens from a quiet link that goes with the
// demo button, or from the address with ?showcase=1 at the end.
const showcaseLink = el('a', 'videolink');
Object.assign(showcaseLink, { id: 'showcaseBtn', href: '?showcase=1', hidden: true });
showcaseLink.dataset.t = 'showcase';
const placeDemoButton = () => {
  if (wideScreen.matches) {
    document.querySelector('.demorow').append($('guideBtn'), $('demoBtn'), $('setupBtn'));
    document.querySelector('.demorow').after($('setup'));
    document.querySelector('.demorow').after(showcaseLink);
    document.querySelector('.phone').append($('saidEnumerator'), $('saidFamily')); // what the demo's people say, beside the phone
  } else {
    document.querySelector('.appbar select.lang').before($('setupBtn'));
    $('notice').after($('setup'));
    // Until sign-in the sign-in screen covers the app, so the demo button waits on it.
    const signedOut = $('screen').classList.contains('signedout');
    // They come at the end of the sheet and scroll with it, so they never sit under the mic or take room from the sheet.
    document.querySelector('.live').append(showcaseLink, ...(signedOut ? [] : [$('demoBtn')]), $('guideBtn'));
    if (signedOut) document.querySelector('.logincard').append($('demoBtn'));
    // What the demo's people say shows as a caption in the mic's row, just above the mic.
    $('dock').append($('saidEnumerator'), $('saidFamily'));
  }
};
// The note opens from its button. Inside the phone a tap on the note closes it again.
$('setupBtn').addEventListener('click', () => {
  state.setupOpen = !state.setupOpen;
  render();
});
$('setup').addEventListener('click', () => {
  if ($('setup').closest('.stage')) return;
  state.setupOpen = false;
  render();
});
wideScreen.addEventListener('change', () => {
  placeDemoButton();
  render();
});
placeDemoButton();
await setLanguage(savedLanguage() || 'en');
applyLanguage();
start();
// Lets the app open again with no connection (sw.js keeps a copy of its pages on the phone).
navigator.serviceWorker?.register('sw.js').catch(() => {});
