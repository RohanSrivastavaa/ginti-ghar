// Builds a doorstep visit's audio from its lines: each line in its own voice, placed one
// after another with short pauses, some lines starting before the last one ends, then
// household noise and a "phone on the table" sound laid over it. Also keeps the true
// timeline, so speaker labels can be scored.
import { spawnSync } from 'node:child_process';

export const RATE = 16000;

// Any audio file in, 16 kHz mono samples from -1 to 1 out.
export function decode(buffer) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ac', '1', '-ar', String(RATE), 'pipe:1'], { input: buffer, maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`ffmpeg could not decode: ${run.stderr}`);
  const pcm = new Int16Array(run.stdout.buffer, run.stdout.byteOffset, run.stdout.byteLength >> 1);
  return Float32Array.from(pcm, (x) => x / 32768);
}

export function wav(samples) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i += 1) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return out;
}

const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));

// `lines`: [{ speaker, samples, overlap }]. Returns { samples, timeline: [{ speaker, start, end }] }.
export function lay(lines, random) {
  const pieces = [];
  let cursor = 0.4;
  for (const line of lines) {
    const seconds = line.samples.length / RATE;
    let start = cursor + 0.25 + random() * 0.7;
    // A line that cuts in starts 0.4 to 1.2 seconds before the one before it ends.
    if (line.overlap && pieces.length) start = Math.max(pieces.at(-1).start + 0.3, cursor - 0.4 - random() * 0.8);
    pieces.push({ ...line, start, end: start + seconds });
    cursor = Math.max(cursor, start + seconds);
  }
  const samples = new Float32Array(Math.ceil((cursor + 0.6) * RATE));
  for (const p of pieces) samples.set(p.samples.map((v, i) => v + samples[Math.round(p.start * RATE) + i]), Math.round(p.start * RATE));
  return { samples, timeline: pieces.map(({ speaker, start, end }) => ({ speaker, start: +start.toFixed(2), end: +end.toFixed(2) })) };
}

// Lays `noise` (looped) under `speech` so speech is `snrDb` louder than the noise.
export function underlay(speech, noise, snrDb) {
  const voiced = speech.filter((v) => Math.abs(v) > 0.01);
  const gain = rms(voiced) / (rms(noise) || 1) / 10 ** (snrDb / 20);
  const out = new Float32Array(speech.length);
  for (let i = 0; i < speech.length; i += 1) out[i] = speech[i] + noise[i % noise.length] * gain;
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return peak > 0.98 ? out.map((v) => (v * 0.98) / peak) : out;
}

// A phone lying on a table a couple of metres away: thinner, with some room echo.
export function farAway(samples) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0',
    '-af', 'highpass=f=150,lowpass=f=3400,aecho=0.8:0.5:35|71:0.25|0.15,volume=0.8', '-f', 's16le', '-ac', '1', '-ar', String(RATE), 'pipe:1'],
  { input: Buffer.from(Int16Array.from(samples, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)).buffer), maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`ffmpeg far-field failed: ${run.stderr}`);
  const pcm = new Int16Array(run.stdout.buffer, run.stdout.byteOffset, run.stdout.byteLength >> 1);
  return Float32Array.from(pcm, (x) => x / 32768);
}

export const slice = (samples, start, end) => samples.subarray(Math.max(0, Math.round(start * RATE)), Math.min(samples.length, Math.round(end * RATE)));
