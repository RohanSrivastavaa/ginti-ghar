import { FIELDS, ENUMS, SECTIONS, requiredFor, looksWrong, progress, applyUpdates, askList, readback, encodeShare, decodeShare } from './schema.js';
import { DEMO } from './demo.js';
import qrcode from '/vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const MAX_CLIP_MS = 25000; // Sarvam's quick endpoint is meant for clips under 30 seconds.
const MIN_CLIP_MS = 5000;  // do not cut a clip shorter than this
const PAUSE_MS = 700;      // a pause this long is a good place to cut
const TICK_MS = 100;
const LOUD = 0.02;         // microphone level that counts as speech
const CONTEXT_CHARS = 700; // how much earlier conversation Claude gets, to follow the thread
const DEMO_LINE_MS = 1600;

const state = {
  persons: [],
  fresh: {},       // fields filled by the latest stretch, shown in green
  config: { llm: false, stt: false },
  listening: false,
  lines: [],       // the conversation as heard: { who, text }, who is empty until Claude has read it
  waiting: [],     // lines heard, not yet read by Claude
  read: '',        // already read by Claude
  filling: false,  // a request to Claude is in flight
  demoPart: 'talk',
};
let stopListening = null;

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
  input.setAttribute('aria-label', field.label);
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

function personCard(person, editable) {
  const card = document.createElement('div');
  card.className = 'person';
  const title = document.createElement('h3');
  title.textContent = person.name || 'New member';
  if (editable) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      if (!confirm(`Remove ${person.name || 'this member'} from the sheet?`)) return;
      state.persons = state.persons.filter((p) => p.id !== person.id);
      render();
    });
    title.append(remove);
  }
  card.append(title);
  const needed = new Set(requiredFor(person).map((f) => f.key));
  const freshKeys = state.fresh[person.id] || [];
  let section;
  for (const field of FIELDS) {
    const value = person[field.key];
    if (!value && !needed.has(field.key)) continue;
    const here = SECTIONS.findLast((s) => field.q >= s.from);
    if (here !== section) {
      section = here;
      const heading = document.createElement('h4');
      heading.textContent = here.title;
      card.append(heading);
    }
    const wrong = looksWrong(field, value);
    const chip = document.createElement(editable ? 'button' : 'span');
    if (editable) chip.type = 'button';
    chip.className = 'chip' + (value ? ' on' : '') + (freshKeys.includes(field.key) ? ' new' : '') + (wrong ? ' warn' : '');
    chip.textContent = `${field.label}: ${value || '—'}` + (wrong ? ` (should be ${field.digits} digits, check)` : '');
    if (editable) chip.addEventListener('click', () => editField(person.id, field, chip));
    card.append(chip);
  }
  return card;
}

function drawSheet(target, editable) {
  target.textContent = '';
  if (!state.persons.length) target.append(note('Nobody added yet.'));
  for (const person of state.persons) target.append(personCard(person, editable));
}

function askRow(who, fields) {
  const row = document.createElement('p');
  row.className = 'askrow';
  const name = document.createElement('strong');
  name.textContent = who;
  row.append(name);
  for (const field of fields) {
    const item = document.createElement('span');
    item.className = 'ask';
    item.textContent = `${field.label} · ${field.hi}`;
    row.append(item);
  }
  return row;
}

function drawAsk() {
  const box = $('ask');
  box.textContent = '';
  if (!state.persons.length) {
    box.append(note('Once the family starts talking, whatever is still missing shows up here.'));
    return;
  }
  const { everyone, people } = askList(state.persons);
  if (!everyone.length && !people.length) {
    box.append(note('Nothing left to ask. Read it back to the family, then finish.'));
    return;
  }
  if (everyone.length) box.append(askRow('Whole family', everyone));
  for (const { person, fields } of people) box.append(askRow(person.name || 'New member', fields));
}

function drawTranscript() {
  $('heard').textContent = '';
  for (const line of state.lines.slice(-6)) {
    const p = document.createElement('p');
    if (line.who) {
      const who = document.createElement('strong');
      who.textContent = `${line.who}: `;
      p.className = line.who.toLowerCase();
      p.append(who);
    }
    p.append(line.text);
    $('heard').append(p);
  }
}

function render() {
  // Leave the sheet alone while the enumerator is typing a correction.
  if (!document.querySelector('.edit')) drawSheet($('sheet'), true);
  drawAsk();
  const { done, total } = progress(state.persons);
  $('progress').textContent = total ? `${total - done} left` : '';
  $('mic').textContent = state.listening ? 'Listening. Tap to pause' : 'Start listening';
  $('mic').classList.toggle('on', state.listening);
  $('status').textContent = state.filling ? 'Filling the sheet…' : '';
  $('readBtn').hidden = $('finishBtn').hidden = !state.persons.length;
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

// Send everything heard since the last request. Speech keeps arriving while
// Claude is working, so it piles up in `waiting` and goes in the next request.
async function fill() {
  if (state.filling || !state.waiting.length) return;
  const batch = state.waiting;
  const utterance = batch.map((line) => line.text).join(' ');
  state.waiting = [];
  state.filling = true;
  render();
  let ok = false;
  try {
    const reply = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ persons: state.persons, context: state.read.slice(-CONTEXT_CHARS), utterance }),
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

function understand(text) {
  text = (text || '').trim();
  if (!text) return;
  const line = heard(text);
  if (!state.config.llm) {
    notice('Claude key not set, so the app can write down what it hears but cannot fill the sheet. Play the demo visit to see the flow.');
    return;
  }
  state.waiting.push(line);
  fill();
}

function playDemo() {
  const lines = DEMO[state.demoPart];
  $('demoBtn').disabled = true;
  lines.forEach((line, i) => setTimeout(() => {
    heard(line.heard, line.who);
    if (line.updates) {
      const result = applyUpdates(state.persons, line.updates);
      state.persons = result.persons;
      state.fresh = result.changed;
    }
    render();
    if (i < lines.length - 1) return;
    $('demoBtn').disabled = false;
    if (state.demoPart === 'talk') {
      state.demoPart = 'followUp';
      $('demoBtn').textContent = 'Play the follow-up questions';
    } else {
      $('demoBtn').hidden = true;
    }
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
      if (event.results[i].isFinal) understand(event.results[i][0].transcript);
    }
  };
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    on = false;
    stopWithProblem(`Microphone problem: ${event.error}`);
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

  const send = async (clip) => {
    try {
      const reply = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': clip.type }, body: clip });
      const data = await reply.json();
      if (!reply.ok) throw new Error(data.message || 'Speech recognition failed.');
      understand(data.transcript);
    } catch (error) {
      notice(error.message);
    }
  };

  let clip;
  let quietFor = 0;
  const startClip = () => {
    const recorder = new MediaRecorder(stream);
    const mine = { recorder, parts: [], spoke: false, startedAt: Date.now() };
    recorder.ondataavailable = (event) => mine.parts.push(event.data);
    recorder.onstop = () => mine.spoke && send(new Blob(mine.parts, { type: recorder.mimeType }));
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
    } else {
      quietFor += TICK_MS;
    }
    const age = Date.now() - clip.startedAt;
    const cutAtPause = clip.spoke && age >= MIN_CLIP_MS && quietFor >= PAUSE_MS;
    const stillSilent = !clip.spoke && age >= MIN_CLIP_MS; // start afresh so speech gets a full clip
    if (cutAtPause || stillSilent || age >= MAX_CLIP_MS) {
      clip.recorder.stop();
      startClip();
    }
  }, TICK_MS);

  return () => {
    clearInterval(timer);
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
    notice('Sarvam key not set, and this browser has no built-in speech recognition. Type in the box, or open the app in Chrome.');
    return;
  }
  try {
    stopListening = state.config.stt ? await listenWithSarvam() : listenWithBrowser();
    state.listening = true;
    render();
  } catch {
    notice('Could not use the microphone. Allow microphone access and try again.');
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
  $('share').hidden = false;
  drawSheet($('shareSheet'), false);
  const link = `${location.origin}${location.pathname}#s=${await encodeShare(state.persons)}`;
  $('qr').textContent = '';
  try {
    const code = qrcode(0, 'L');
    code.addData(link);
    code.make();
    const image = document.createElement('img');
    image.src = code.createDataURL(3, 8);
    image.alt = 'QR code that opens this sheet on another phone';
    $('qr').append(image);
  } catch {
    $('qr').textContent = 'This family is too large to fit in one code. Use print instead.';
  }
  $('share').scrollIntoView({ behavior: 'smooth' });
}

// ---------- start ----------

async function start() {
  if (location.hash.startsWith('#s=')) {
    try {
      state.persons = await decodeShare(location.hash.slice(3));
      $('main').hidden = true;
      $('share').hidden = false;
      $('qr').hidden = true;
      $('nextBtn').hidden = true;
      drawSheet($('shareSheet'), false);
      return;
    } catch {
      notice('This shared link is damaged. Ask for the code again.');
    }
  }

  try {
    state.config = await (await fetch('/api/config')).json();
  } catch {
    notice('Could not reach the server.');
  }
  if (!state.config.llm) {
    $('demoBtn').hidden = false;
    notice('Claude key not set: play the demo visit to see the flow. Add ANTHROPIC_API_KEY to fill the sheet from live speech.' +
      (state.config.stt ? '' : ' Sarvam key not set: using the browser\'s own speech recognition.'));
  } else if (!state.config.stt) {
    notice('Sarvam key not set: using the browser\'s own speech recognition, which is weaker on mixed languages.');
  }

  $('mic').addEventListener('click', toggleListening);
  $('demoBtn').addEventListener('click', playDemo);
  $('readBtn').addEventListener('click', readToFamily);
  $('finishBtn').addEventListener('click', () => {
    if (state.listening) toggleListening();
    showShare();
  });
  $('nextBtn').addEventListener('click', () => {
    if (!confirm('Start the next household? This sheet is not kept, so print or save it first.')) return;
    location.hash = '';
    location.reload();
  });
  $('typeForm').addEventListener('submit', (event) => {
    event.preventDefault();
    understand($('typeBox').value);
    $('typeBox').value = '';
  });
  render();
}

$('printBtn').addEventListener('click', () => window.print());
start();
