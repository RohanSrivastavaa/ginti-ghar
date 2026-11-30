// Speech to text inside this server, with an open model and no outside service. It is
// what turns speech into text when there is no Sarvam key, and when a public copy has
// used up its speech budget, so the app hears real speech even with no keys at all.
//
// The model is Swanada (MIT licence), Hindi, about 186 MB, run through its own package.
// On clean Hindi clips we measured about 1 word in 10 wrong, against Sarvam's far fewer,
// and it knows no Bhojpuri or English, so it is a fallback and not a replacement. It
// writes numbers as words and no punctuation. The audio goes nowhere and is not kept.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models', 'speech');
const MODEL = path.join(dir, 'onnx', 'swanada_hi_ctc_int8.onnx');
const VOCAB = path.join(dir, 'vocabularies', 'hi_vocab.json');
const MAX_WAITING = 8; // clips that may wait their turn; past this the server says it is busy

let engine;      // the loaded model, as a promise, made on first use
let line = Promise.resolve(); // clips are read one at a time, so a busy moment cannot swamp the server
let waiting = 0;
let broken = false;

// Whether this server can turn speech into text by itself.
export const hasLocalSpeech = () => !broken && fs.existsSync(MODEL) && fs.existsSync(VOCAB);

async function load() {
  const { Swanada } = await import('swanada');
  return Swanada.create({ language: 'hi', modelPath: MODEL, vocabPath: VOCAB, numThreads: Math.max(1, Math.min(3, os.availableParallelism() - 1)) });
}

// A WAV clip in, its words out. Throws 'busy' when too many clips are already waiting.
export async function transcribeLocally(wav) {
  if (waiting >= MAX_WAITING) throw new Error('busy');
  waiting += 1;
  const turn = line.then(async () => {
    try {
      engine ||= load();
      const stt = await engine;
      const result = await stt.transcribe(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength));
      return result.text.trim();
    } catch (error) {
      if (!(await engine?.catch(() => null))) broken = true; // the model or its package could not be loaded: stop offering it
      throw error;
    } finally {
      waiting -= 1;
    }
  });
  line = turn.catch(() => {});
  return turn;
}
