// Tells voices apart inside this server, with two small open models and no outside
// service. One model cuts a clip into turns. The other turns a stretch of one voice into
// a "voiceprint": a list of numbers that comes out close for the same person and far
// apart for different people. The browser keeps the voiceprints for the visit and
// matches them (public/voices.js); this server keeps nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const models = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const TURNS = path.join(models, 'turns.onnx');
const PRINT = path.join(models, 'voiceprint.onnx');
const RATE = 16000;

let tools; // loaded on first use; false if the models or the library are not there

function load() {
  if (tools !== undefined) return tools;
  tools = false;
  if (!fs.existsSync(TURNS) || !fs.existsSync(PRINT)) return tools;
  try {
    const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
    tools = {
      // Cuts a clip into turns. It also tries to group the turns by voice, but a clip is
      // too short for that to be reliable, so the grouping is set very strict: it then
      // only splits, and never joins two people into one turn. Which person each turn is,
      // across the whole visit, is decided by matching voiceprints.
      cutter: new sherpa.OfflineSpeakerDiarization({
        segmentation: { pyannote: { model: TURNS }, numThreads: 2 },
        embedding: { model: PRINT, numThreads: 2 },
        clustering: { numClusters: -1, threshold: 0.3 },
        minDurationOn: 0.3,
        minDurationOff: 0.5,
      }),
      printer: new sherpa.SpeakerEmbeddingExtractor({ model: PRINT, numThreads: 2 }),
    };
  } catch (error) {
    console.log(`Voiceprints are off: ${error.message}`);
  }
  return tools;
}

export const hasVoiceprints = () => Boolean(load());

function printOf(printer, samples) {
  const stream = printer.createStream();
  stream.acceptWaveform({ sampleRate: RATE, samples });
  stream.inputFinished();
  if (!printer.isReady(stream)) return null; // too short to say anything about the voice
  // The length is taken out, so two voiceprints are compared by direction alone.
  const raw = printer.compute(stream, false);
  const length = Math.hypot(...raw) || 1;
  return Array.from(raw, (x) => Number((x / length).toFixed(4)));
}

// The sound inside a WAV file as numbers from -1 to 1. The app sends plain 16-bit, one
// channel, 16 kHz, and anything else is refused.
function samplesOf(wav) {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  if (wav.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file.');
  let at = 12;
  let format;
  while (at + 8 <= wav.byteLength) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ') format = { kind: view.getUint16(at + 8, true), channels: view.getUint16(at + 10, true), rate: view.getUint32(at + 12, true), bits: view.getUint16(at + 22, true) };
    if (tag(at) === 'data') {
      if (!format || format.kind !== 1 || format.channels !== 1 || format.rate !== RATE || format.bits !== 16) throw new Error('Expected 16-bit, one channel, 16 kHz audio.');
      const count = Math.min(size, wav.byteLength - at - 8) >> 1;
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
      return samples;
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('No sound in that WAV file.');
}

// A 16 kHz mono WAV clip as its turns in order: [{ start, end, seconds, print }], with
// times in seconds and `print` the voiceprint of that turn alone (null when the turn is
// too short to have one). A turn keeps to one voice. Whose voice it is, across the whole
// visit, is for the browser to decide.
export function turnsOf(wav) {
  const { cutter, printer } = load();
  const samples = samplesOf(wav);
  return cutter.process(samples)
    .sort((a, b) => a.start - b.start)
    .map((piece) => {
      const sound = samples.subarray(Math.round(piece.start * RATE), Math.round(piece.end * RATE));
      const round = (x) => Number(x.toFixed(2));
      return { start: round(piece.start), end: round(piece.end), seconds: round(sound.length / RATE), print: printOf(printer, sound) };
    });
}
