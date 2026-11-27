// Speech to text that also says whose voice spoke each line, through Sarvam's
// batch service. The quick endpoint the app normally uses cannot tell voices apart.
const BASE = 'https://api.sarvam.ai/speech-to-text/job/v1';
const POLL_MS = 500;
const WAIT_MS = 30000; // give up after this, and the app falls back to the quick endpoint

// `wav` is the enumerator's spoken introduction (`introSeconds` long), then
// `gapSeconds` of silence, then a clip of the conversation. Whichever voice
// speaks the introduction is the enumerator, and every other voice is family.
// Returns the clip as turns: [{ who: 'enumerator' | 'family' | 'family 2' ..., text }].
export async function transcribeWithVoices(wav, introSeconds, gapSeconds, key) {
  const call = async (url, method, body) => {
    const reply = await fetch(url, {
      method,
      headers: { 'api-subscription-key': key, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!reply.ok) throw new Error(`Sarvam batch service answered ${reply.status}`);
    return reply.json();
  };

  const job = await call(BASE, 'POST', {
    job_parameters: { model: 'saaras:v4', mode: 'codemix', language_code: 'unknown', with_diarization: true },
  });
  const id = job.job_id;
  const upload = await call(`${BASE}/upload-files`, 'POST', { job_id: id, files: ['clip.wav'] });
  const sent = await fetch(upload.upload_urls['clip.wav'].file_url, {
    method: 'PUT',
    headers: { 'x-ms-blob-type': 'BlockBlob', 'content-type': 'audio/wav' },
    body: wav,
  });
  if (!sent.ok) throw new Error(`Upload answered ${sent.status}`);
  await call(`${BASE}/${id}/start`, 'POST');

  const deadline = Date.now() + WAIT_MS;
  let status;
  do {
    if (Date.now() > deadline) throw new Error('Sarvam batch service took too long');
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    status = await call(`${BASE}/${id}/status`, 'GET');
  } while (!['Completed', 'Failed'].includes(status.job_state));
  const output = status.job_details?.[0]?.outputs?.[0]?.file_name;
  if (status.job_state !== 'Completed' || !output) throw new Error('Sarvam batch job failed');

  const download = await call(`${BASE}/download-files`, 'POST', { job_id: id, files: [output] });
  const result = await (await fetch(download.download_urls[output].file_url)).json();
  return labelTurns(result.diarized_transcript?.entries || [], introSeconds, gapSeconds);
}

// Kept separate so it can be tested without calling Sarvam.
export function labelTurns(entries, introSeconds, gapSeconds) {
  // The enumerator is the voice heard most during the introduction.
  const duringIntro = {};
  for (const entry of entries) {
    const seconds = Math.min(entry.end_time_seconds, introSeconds) - entry.start_time_seconds;
    if (seconds > 0) duringIntro[entry.speaker_id] = (duringIntro[entry.speaker_id] || 0) + seconds;
  }
  const [enumerator, seconds] = Object.entries(duringIntro).sort((a, b) => b[1] - a[1])[0] || [];
  if (!(seconds >= 1)) throw new Error('The introduction was not heard in the clip');

  const clipStarts = introSeconds + gapSeconds / 2;
  const family = []; // the other voices, in the order they are first heard in this clip
  const turns = [];
  for (const entry of entries) {
    if ((entry.start_time_seconds + entry.end_time_seconds) / 2 < clipStarts) continue; // the introduction itself
    const text = (entry.transcript || '').trim();
    if (!text) continue;
    let who = 'enumerator';
    if (entry.speaker_id !== enumerator) {
      if (!family.includes(entry.speaker_id)) family.push(entry.speaker_id);
      const number = family.indexOf(entry.speaker_id) + 1;
      who = number === 1 ? 'family' : `family ${number}`;
    }
    turns.push({ who, text });
  }
  return turns;
}
