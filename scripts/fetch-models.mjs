// Fetches the open models this server runs by itself into models/: two small ones that
// tell voices apart (about 35 MB together), and one that turns Hindi speech into text
// (about 186 MB). The Docker build runs this, and so does `npm run models`.
//
// If a download fails the build carries on. The app then starts without that model:
// without voiceprints it tells speakers apart the earlier way, and without the speech
// model it needs a Sarvam key or the browser's own recognition. A model host being down
// never stops the app.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const SWANADA = 'https://huggingface.co/gnumanth/swanada/resolve/main';
const FILES = {
  // Cuts a recording into turns. pyannote segmentation 3.0, MIT licence, as packaged for sherpa-onnx.
  'turns.onnx': 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/main/model.onnx',
  // Turns a stretch of one voice into a voiceprint. 3D-Speaker CAM++, Apache 2.0 licence.
  'voiceprint.onnx': 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
  // Hindi speech to text. Swanada, MIT licence: the letters it can write, then the model itself.
  'speech/vocabularies/hi_vocab.json': `${SWANADA}/vocabularies/hi_vocab.json`,
  'speech/onnx/swanada_hi_ctc_int8.onnx': `${SWANADA}/onnx/swanada_hi_ctc_int8.onnx`,
};

for (const [name, url] of Object.entries(FILES)) {
  const file = path.join(dir, name);
  if (fs.existsSync(file)) continue;
  try {
    const reply = await fetch(url, { signal: AbortSignal.timeout(300000) }); // a slow host must not hold up the build
    if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await reply.arrayBuffer()));
    console.log(`${name}: ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
  } catch (error) {
    console.log(`${name}: not fetched (${error.message}). The app will run without it.`);
  }
}
