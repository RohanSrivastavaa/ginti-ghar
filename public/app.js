import { FIELDS, ENUMS, SECTIONS, requiredFor, missingFor, looksWrong, progress, applyUpdates, askList, readback, encodeShare, decodeShare, toCsv } from './schema.js';
import { LANGS, t, language, savedLanguage, setLanguage, rightToLeft } from './i18n.js';
import { DEMO } from './demo.js';
import qrcode from '/vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const MAX_CLIP_MS = 25000; // Sarvam's quick endpoint is meant for clips under 30 seconds.
const MIN_CLIP_MS = 5000;  // do not cut a clip shorter than this
const PAUSE_MS = 700;      // a pause this long is a good place to cut
const TICK_MS = 100;
const LOUD = 0.02;         // microphone level that counts as speech
const FAINT = 0.005;       // above this but under LOUD, someone is talking too softly to be heard
const FAINT_MS = 1500;     // this much soft talk brings up "bring the phone closer"
const INTRO_MIN_MS = 2500;   // the first clip is cut sooner, so it holds just the enumerator's introduction
const INTRO_PAUSE_MS = 1000;
const INTRO_MAX_SECONDS = 10;
const INTRO_MIN_SECONDS = 2; // a shorter sample is not enough to recognise a voice
const GAP_SECONDS = 2;       // silence between the introduction and a clip, so they come back as separate lines
const RATE = 16000;          // samples per second of the audio sent when voices are told apart
const CONTEXT_CHARS = 700; // how much earlier conversation Claude gets, to follow the thread
const DEMO_LINE_MS = 1600;

const state = {
  persons: [],
  enumerator: '',  // the enumerator's name, once they have introduced themselves
  firstClip: null, // the first clip of the visit, which may turn out to be the introduction
  intro: null,     // the introduction as sound samples, kept in memory for this visit so the enumerator's voice can be recognised
  fresh: {},       // fields filled by the latest stretch, shown in green
  open: {},        // which person cards the enumerator has opened or closed
  config: { llm: true, stt: true }, // replaced by what the server says once it answers
  listening: false,
  page: 'talk',
  lines: [],       // the conversation as heard: { who, text }, who is empty until Claude has read it
  waiting: [],     // lines heard, not yet read by Claude
  read: '',        // already read by Claude
  filling: false,  // a request to Claude is in flight
  demoPart: 'talk', // then 'followUp', then 'done'
  household: null, // which house the sheet on screen belongs to
  saved: [],       // every household kept on this phone
  viewing: false,  // true when the page shows a sheet shared by code
};
const PAGES = ['homes', 'talk', 'ask', 'sheet', 'share']; // in the order a visit goes through them

// ---------- households saved on this phone ----------

// Each household is { id, house, building, block, status, persons }, kept in the
// browser's own storage on this phone and nowhere else. status is 'pending' until
// the enumerator marks it 'entered' in the official census app.
const STORE = 'households';
const newHousehold = () => ({ id: `h${Date.now()}`, house: '', building: '', block: '', status: 'pending' });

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
  const home = state.household;
  const record = { ...home, persons: state.persons };
  const at = state.saved.findIndex((h) => h.id === home.id);
  const empty = !state.persons.length && !home.house && !home.building && !home.block;
  if (at >= 0 && empty) state.saved.splice(at, 1);
  else if (at >= 0) state.saved[at] = record;
  else if (!empty) state.saved.unshift(record);
  else return;
  storeHouseholds();
}
let stopListening = null;
let demoTimers = []; // the demo visit's lines still waiting to play

// ---------- drawing ----------

function note(text) {
  const p = document.createElement('p');
  p.className = 'empty';
  p.textContent = text;
  return p;
}

// Swap a chip for an input so the enumerator can correct an answer by hand.
function editField(personId, field, chip) {
  const options = ENUMS[field.key];
  const input = document.createElement(options ? 'select' : 'input');
  if (options) for (const option of ['', ...options]) input.add(new Option(option || '—', option));
  const person = state.persons.find((p) => p.id === personId);
  input.value = person?.[field.key] || '';
  input.className = 'edit';
  input.setAttribute('aria-label', t(`f.${field.key}`));
  let saved = false;
  const save = () => {
    if (saved) return;
    saved = true;
    const target = state.persons.find((p) => p.id === personId);
    const value = input.value.trim();
    if (target && value) target[field.key] = value;
    else if (target) delete target[field.key];
    input.remove();
    render();
  };
  input.addEventListener('change', save);
  input.addEventListener('blur', save);
  input.addEventListener('keydown', (event) => event.key === 'Enter' && save());
  chip.replaceWith(input);
  input.focus();
  if (!options) input.select();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// One answer on the sheet. An empty one shows as "+ Label", ready to be filled by hand.
function fieldChip(person, field, editable, fresh) {
  const value = person[field.key];
  const wrong = looksWrong(field, value);
  const chip = el(editable ? 'button' : 'span', 'chip' + (value ? ' on' : '') + (fresh ? ' new' : '') + (wrong ? ' warn' : ''));
  if (editable) chip.type = 'button';
  const label = t(`f.${field.key}`);
  if (value) chip.append(`${label}: `, el('b', '', value), wrong ? ` ${t('digits', { n: field.digits })}` : '');
  else chip.textContent = `+ ${label}`;
  if (editable) chip.addEventListener('click', () => editField(person.id, field, chip));
  return chip;
}

// A person folds down to one line: name, age and relation, and how much is filled.
function personCard(person, editable) {
  const card = el('details', 'person');
  card.open = !editable || Boolean(state.open[person.id]);

  const required = requiredFor(person);
  const needed = new Set(required.map((f) => f.key));
  const done = required.length - missingFor(person).length;
  const freshKeys = state.fresh[person.id] || [];

  const summary = el('summary');
  if (editable) summary.addEventListener('click', () => { state.open[person.id] = !card.open; });
  const who = el('div', 'who');
  who.append(el('strong', '', person.name || t('newMember')), el('span', '', [person.age && t('years', { n: person.age }), person.relation].filter(Boolean).join(' · ')));
  summary.append(el('span', 'avatar', (person.name || '?')[0].toUpperCase()), who, el('span', 'count' + (done === required.length ? ' full' : ''), t('ofCount', { a: done, b: required.length })));
  // While the card is folded, what was just heard about this person still shows.
  const freshFields = FIELDS.filter((f) => freshKeys.includes(f.key));
  if (freshFields.length) {
    const line = el('div', 'freshline');
    for (const field of freshFields) line.append(fieldChip(person, field, false, true));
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
    fields.append(fieldChip(person, field, editable, freshKeys.includes(field.key)));
  }
  if (editable) {
    const remove = el('button', 'remove', t('remove'));
    remove.type = 'button';
    remove.addEventListener('click', () => {
      if (!confirm(t('removeConfirm', { name: person.name || t('newMember') }))) return;
      state.persons = state.persons.filter((p) => p.id !== person.id);
      render();
    });
    fields.append(remove);
  }
  card.append(fields);
  return card;
}

function drawSheet(target, editable) {
  target.textContent = '';
  if (!state.persons.length) target.append(note(t('nobody')));
  for (const person of state.persons) target.append(personCard(person, editable));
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

function drawAsk() {
  const box = $('ask');
  box.textContent = '';
  $('next').hidden = true;
  if (!state.persons.length) {
    box.append(note(t('askEmpty')));
    return;
  }
  const { everyone, people } = askList(state.persons);
  if (!everyone.length && !people.length) {
    box.append(note(t('askDone')));
    return;
  }
  // The first gap also shows on the Talk page, as the next thing to ask.
  const field = everyone[0] || people[0].fields[0];
  $('nextWho').textContent = `${t('askNext')} · ${everyone.length ? t('wholeFamily') : people[0].person.name || t('newMember')}`;
  $('nextText').textContent = t(`q.${field.key}`);
  $('next').hidden = false;
  if (everyone.length) box.append(askRow('ask:family', t('wholeFamily'), everyone, true));
  for (const { person, fields } of people) box.append(askRow(`ask:${person.id}`, person.name || t('newMember'), fields, !box.children.length));
}

function drawTranscript() {
  // Until something is said, the start card shows in place of the conversation.
  $('welcome').hidden = Boolean(state.lines.length);
  $('heard').hidden = !state.lines.length;
  $('heard').textContent = '';
  for (const line of state.lines.slice(-30)) {
    // A line Claude has not read yet has no speaker and shows as plain text.
    const p = el('p', `turn ${line.who ? line.who.toLowerCase() : 'raw'}`);
    if (line.who === 'Enumerator') p.append(el('small', '', state.enumerator ? `${state.enumerator} · ${t('enumerator')}` : t('enumerator')));
    else if (line.who === 'Family') p.append(el('small', '', t('family')));
    p.append(line.who === 'Note' ? t('noted', { name: line.name }) : line.text);
    $('heard').append(p);
  }
  $('heard').scrollTop = $('heard').scrollHeight;
}

// On the Talk page, what the latest stretch of talk put on the sheet, so the
// enumerator sees it fill without leaving the conversation.
function drawNoted() {
  const box = $('noted');
  box.textContent = '';
  for (const person of state.persons) {
    const keys = state.fresh[person.id] || [];
    const fields = FIELDS.filter((f) => keys.includes(f.key) && person[f.key]);
    if (!fields.length) continue;
    const row = el('div');
    row.append(el('strong', '', person.name || t('newMember')));
    for (const field of fields) row.append(fieldChip(person, field, false, true));
    box.append(row);
  }
  box.hidden = !box.children.length;
}

// The Homes page: every household saved on this phone, newest first.
function drawHomes() {
  const box = $('homes');
  box.textContent = '';
  const people = state.saved.reduce((sum, h) => sum + h.persons.length, 0);
  $('homesCount').textContent = state.saved.length ? t('homesCount', { a: state.saved.length, b: people }) : '';
  $('homesTab').textContent = state.saved.length || '';
  $('exportBtn').hidden = $('deleteAllBtn').hidden = !state.saved.length;
  if (!state.saved.length) box.append(note(t('homesEmpty')));
  for (const home of state.saved) {
    const card = el('div', 'home' + (home.id === state.household.id ? ' current' : ''));
    const head = home.persons.find((p) => p.relation === 'head') || home.persons[0];
    const { done, total } = progress(home.persons);
    const open = el('button', 'homeopen');
    open.type = 'button';
    open.append(
      el('strong', '', [home.house && t('houseLabel', { n: home.house }), head?.name || t('noHead')].filter(Boolean).join(' · ')),
      el('span', '', t('peopleFilled', { a: home.persons.length, b: done, c: total })),
    );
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
  for (const [id, key] of [['houseNo', 'house'], ['buildingNo', 'building'], ['blockNo', 'block']]) {
    if (document.activeElement !== $(id)) $(id).value = state.household[key];
  }
  // Leave the sheet alone while the enumerator is typing a correction.
  if (!document.querySelector('.edit')) drawSheet($('sheet'), true);
  drawAsk();
  drawNoted();
  const { done, total } = progress(state.persons);
  $('progress').textContent = total ? t('left', { n: total - done }) : '';
  $('askCount').textContent = total ? total - done : '';
  $('sheetCount').textContent = state.persons.length || '';
  $('meter').hidden = !total;
  $('meterText').textContent = t('filled', { a: done, b: total });
  $('meterBar').style.width = `${total ? (done / total) * 100 : 0}%`;
  const idle = state.enumerator || state.lines.length ? t('micStart') : t('micIntro');
  const micLabel = state.listening ? t('micOn') : idle;
  $('enumerator').textContent = state.enumerator ? `${state.enumerator} · ${t(state.intro ? 'voiceKnown' : 'enumerator')}` : '';
  $('mic').setAttribute('aria-label', micLabel);
  $('mic').classList.toggle('on', state.listening);
  $('status').textContent = state.filling ? t('filling') : '';
  $('readBtn').hidden = $('finishBtn').hidden = $('toSheet').hidden = !state.persons.length;
  // Once the enumerator is known, the start card stops asking for an introduction.
  $('introBlock').hidden = Boolean(state.enumerator);
  $('readyBlock').hidden = !state.enumerator;
  $('demoBtn').hidden = state.config.llm || state.demoPart === 'done';
  $('demoBtn').textContent = t(state.demoPart === 'followUp' ? 'demo2' : 'demo1');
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
  if (state.firstClip) keepIntro(state.firstClip);
}

// ---------- telling voices apart ----------

// Any recorded clip as plain sound samples.
async function toSamples(clip) {
  const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await clip.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * RATE), RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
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
  try {
    const samples = (await toSamples(clip)).slice(0, RATE * INTRO_MAX_SECONDS);
    if (samples.length < RATE * INTRO_MIN_SECONDS) return;
    state.intro = samples;
    render();
  } catch { /* this browser could not read the clip back */ }
}

// Sends a clip with the introduction in front, so the speech service can say
// which lines are in the enumerator's voice. Gives nothing back if that fails.
async function transcribeWithVoices(clip) {
  try {
    const body = toWav([state.intro, new Float32Array(RATE * GAP_SECONDS), await toSamples(clip)]);
    const reply = await fetch(`/api/transcribe?intro=${state.intro.length / RATE}&gap=${GAP_SECONDS}`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body });
    return reply.ok ? await reply.json() : null;
  } catch {
    return null;
  }
}

// Send everything heard since the last request. Speech keeps arriving while
// Claude is working, so it piles up in `waiting` and goes in the next request.
async function fill() {
  if (state.filling || !state.waiting.length) return;
  const batch = state.waiting;
  // A line whose voice was recognised carries a label for Claude.
  const utterance = batch.map((line) => (line.voice ? `[${line.voice}] ${line.text}` : line.text)).join(' ');
  state.waiting = [];
  state.filling = true;
  render();
  let ok = false;
  try {
    const reply = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ persons: state.persons, context: state.read.slice(-CONTEXT_CHARS), utterance, enumerator: state.enumerator }),
    });
    const data = await reply.json();
    if (!reply.ok) throw new Error(data.message || 'The server could not process that.');
    const result = applyUpdates(state.persons, data.updates, data.remove_ids);
    state.persons = result.persons;
    state.fresh = result.changed;
    state.read += ` ${utterance}`;
    if (data.turns?.length) {
      // Swap what was heard for the same words split into questions and answers.
      const turns = data.turns.map((t) => ({ who: t.who === 'enumerator' ? 'Enumerator' : 'Family', text: t.text }));
      state.lines.splice(state.lines.indexOf(batch[0]), batch.length, ...turns);
      drawTranscript();
    }
    meet(data.enumerator_name);
    state.firstClip = null; // only the very first thing said can be the introduction
    notice('');
    ok = true;
  } catch (error) {
    state.waiting.unshift(...batch); // try again together with the next thing heard
    notice(error.message);
  }
  state.filling = false;
  render();
  if (ok) fill();
}

// `said` is one or more pieces of the conversation: { text, voice }. voice is
// 'enumerator' or 'family…' when the speech service recognised whose voice it is.
function understand(said) {
  const lines = [];
  for (const { text, voice } of said) {
    const clean = (text || '').trim();
    if (!clean) continue;
    const line = heard(clean, voice && (voice === 'enumerator' ? 'Enumerator' : 'Family'));
    line.voice = voice;
    lines.push(line);
  }
  if (!lines.length) return;
  if (!state.config.llm) {
    notice(t('noClaudeTyped'));
    return;
  }
  state.waiting.push(...lines);
  fill();
}

function playDemo() {
  const lines = DEMO[state.demoPart];
  $('demoBtn').disabled = true;
  demoTimers = lines.map((line, i) => setTimeout(() => {
    heard(line.heard, line.who);
    meet(line.enumerator);
    if (line.updates) {
      const result = applyUpdates(state.persons, line.updates);
      state.persons = result.persons;
      state.fresh = result.changed;
    }
    if (i === lines.length - 1) {
      $('demoBtn').disabled = false;
      state.demoPart = state.demoPart === 'talk' ? 'followUp' : 'done';
    }
    render();
  }, i * DEMO_LINE_MS));
}

// ---------- listening ----------

function stopWithProblem(message) {
  stopListening?.();
  state.listening = false;
  render();
  notice(message);
}

// Chrome's own recognition, used when there is no Sarvam key.
function listenWithBrowser() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new Recognition();
  recognition.lang = 'hi-IN';
  recognition.continuous = true;
  let on = true;
  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      if (event.results[i].isFinal) understand([{ text: event.results[i][0].transcript }]);
    }
  };
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    on = false;
    stopWithProblem(t('micProblem', { error: event.error }));
  };
  recognition.onend = () => on && recognition.start(); // it stops by itself after a silence
  recognition.start();
  return () => {
    on = false;
    recognition.stop();
  };
}

// Records the whole visit as a chain of short clips, cut at pauses, because
// Sarvam's quick endpoint takes clips under 30 seconds. Silent clips are dropped.
async function listenWithSarvam() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audio = new AudioContext();
  const meter = audio.createAnalyser();
  audio.createMediaStreamSource(stream).connect(meter);
  const samples = new Float32Array(meter.fftSize);

  const send = async (clip, first) => {
    try {
      if (first) state.firstClip = clip;
      const voices = state.intro && await transcribeWithVoices(clip);
      if (voices) {
        understand(voices.turns.map((turn) => ({ text: turn.text, voice: turn.who })));
        return;
      }
      const reply = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': clip.type }, body: clip });
      const data = await reply.json();
      if (!reply.ok) throw new Error(data.message || 'Speech recognition failed.');
      understand([{ text: data.transcript }]);
    } catch (error) {
      notice(error.message);
    }
  };

  let clip;
  let quietFor = 0;
  let faintFor = 0;
  let first = !state.enumerator && !state.lines.length; // nothing said yet, so the first clip should be the introduction
  const startClip = () => {
    const recorder = new MediaRecorder(stream);
    const mine = { recorder, parts: [], spoke: false, startedAt: Date.now(), first };
    recorder.ondataavailable = (event) => mine.parts.push(event.data);
    recorder.onstop = () => mine.spoke && send(new Blob(mine.parts, { type: recorder.mimeType }), mine.first);
    recorder.start();
    clip = mine;
  };
  startClip();

  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
    if (level > LOUD) {
      clip.spoke = true;
      quietFor = 0;
      faintFor = 0;
    } else {
      quietFor += TICK_MS;
      if (level > FAINT) faintFor += TICK_MS;
    }
    // The ring around the mic shows what the phone hears: it grows with the voice,
    // and turns green once the sound counts as speech.
    $('mic').style.setProperty('--level', Math.min(1, level / (LOUD * 4)));
    $('mic').classList.toggle('heard', level > LOUD);
    $('faint').hidden = faintFor < FAINT_MS;
    const age = Date.now() - clip.startedAt;
    const cutAtPause = clip.spoke && age >= (first ? INTRO_MIN_MS : MIN_CLIP_MS) && quietFor >= (first ? INTRO_PAUSE_MS : PAUSE_MS);
    const stillSilent = !clip.spoke && age >= MIN_CLIP_MS; // start afresh so speech gets a full clip
    if (cutAtPause || stillSilent || age >= MAX_CLIP_MS) {
      if (clip.spoke) first = false;
      clip.recorder.stop();
      startClip();
    }
  }, TICK_MS);

  return () => {
    clearInterval(timer);
    $('faint').hidden = true;
    $('mic').style.setProperty('--level', 0);
    $('mic').classList.remove('heard');
    clip.recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    audio.close();
  };
}

async function toggleListening() {
  if (state.listening) {
    stopListening?.();
    state.listening = false;
    render();
    return;
  }
  const browserCanListen = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!state.config.stt && !browserCanListen) {
    notice(t('noSpeech'));
    return;
  }
  try {
    stopListening = state.config.stt ? await listenWithSarvam() : listenWithBrowser();
    state.listening = true;
    render();
  } catch {
    notice(t('micDenied'));
  }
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

// Takes the household off the screen and starts a blank one: the sheet, the
// conversation, and a demo visit still playing. What was on screen stays saved.
function clearVisit() {
  demoTimers.forEach(clearTimeout);
  demoTimers = [];
  $('demoBtn').disabled = false;
  Object.assign(state, { persons: [], fresh: {}, open: {}, lines: [], waiting: [], read: '', firstClip: null, demoPart: 'talk', household: newHousehold() });
  $('says').hidden = true;
}

// Starts the next household without reloading. The enumerator stays signed in
// and the app keeps their name and voice, so they do not introduce themselves again.
function nextHousehold() {
  if (state.listening) toggleListening();
  clearVisit();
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
  showPage('sheet');
}

function exportAll() {
  const link = document.createElement('a');
  // The mark at the front tells a spreadsheet the file is Unicode, so Hindi names open correctly.
  link.href = URL.createObjectURL(new Blob(['\ufeff', toCsv(state.saved)], { type: 'text/csv' }));
  link.download = 'ginti-ghar-households.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

function deleteAll() {
  if (!confirm(t('deleteAllConfirm', { n: state.saved.length }))) return;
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
  $('notice').dataset.hide = t('hide');
  $('noted').dataset.title = t('justNoted');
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
  try {
    sessionStorage.removeItem('signedIn');
  } catch { /* nothing was remembered */ }
  drawTranscript();
  render();
  showPage('talk');
  $('login').hidden = false;
  $('screen').classList.remove('instant');
  $('screen').classList.add('signedout');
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

  try {
    state.config = await (await fetch('/api/config')).json();
    if (!state.config.llm) notice(t('noClaude') + (state.config.stt ? '' : t('noSarvamToo')));
    else if (!state.config.stt) notice(t('noSarvam'));
  } catch {
    state.config = { llm: false, stt: false };
    notice(t('noServer'));
  }

  for (const tab of document.querySelectorAll('.tabs button')) tab.addEventListener('click', () => showPage(tab.dataset.page));
  $('next').addEventListener('click', () => showPage('ask'));
  $('toSheet').addEventListener('click', () => showPage('sheet'));
  $('newHouseBtn').addEventListener('click', nextHousehold);
  $('exportBtn').addEventListener('click', exportAll);
  $('deleteAllBtn').addEventListener('click', deleteAll);
  for (const [id, key] of [['houseNo', 'house'], ['buildingNo', 'building'], ['blockNo', 'block']]) {
    $(id).addEventListener('input', () => {
      state.household[key] = $(id).value.trim();
      saveHousehold();
      drawHomes();
    });
  }
  if (state.saved.length) showPage('homes'); // carry on from the list when there is saved work
  $('mic').addEventListener('click', toggleListening);
  $('demoBtn').addEventListener('click', playDemo);
  $('readBtn').addEventListener('click', readToFamily);
  $('finishBtn').addEventListener('click', () => {
    if (state.listening) toggleListening();
    showShare();
  });
  $('nextBtn').addEventListener('click', nextHousehold);
  $('typeForm').addEventListener('submit', (event) => {
    event.preventDefault();
    understand([{ text: $('typeBox').value }]);
    $('typeBox').value = '';
  });
  render();
}

$('printBtn').addEventListener('click', () => window.print());
$('notice').addEventListener('click', () => notice(''));
$('signOut').addEventListener('click', signOut);
$('loginForm').addEventListener('submit', (event) => {
  event.preventDefault();
  openApp(false);
});
for (const pick of document.querySelectorAll('.lang')) {
  for (const [code, own, english] of LANGS) pick.add(new Option(code === 'en' ? own : `${own} · ${english}`, code));
  pick.addEventListener('change', async () => {
    await setLanguage(pick.value);
    applyLanguage();
  });
}
state.household = newHousehold();
state.saved = loadHouseholds();
await setLanguage(savedLanguage() || 'en');
applyLanguage();
start();
