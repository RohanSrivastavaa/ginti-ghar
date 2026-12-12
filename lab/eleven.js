// The ElevenLabs calls the lab uses: voices, speech, background sounds, and Scribe
// speech to text with speaker labels. The key comes from ELEVENLABS_API_KEY.
const BASE = 'https://api.elevenlabs.io';

export class OutOfCredits extends Error {}

async function call(path, { method = 'GET', json, form, query, binary = false } = {}) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt += 1) {
    const reply = await fetch(url, {
      method,
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, ...(json ? { 'content-type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : form,
    });
    if (reply.ok) return binary ? Buffer.from(await reply.arrayBuffer()) : reply.json();
    const text = await reply.text();
    if (/quota_exceeded|insufficient|credits/i.test(text) && [401, 402, 403].includes(reply.status)) throw new OutOfCredits(text.slice(0, 300));
    if ((reply.status === 429 || reply.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${method} ${path} answered ${reply.status}: ${text.slice(0, 300)}`);
  }
}

export const subscription = () => call('/v1/user/subscription');
export const myVoices = (query = {}) => call('/v2/voices', { query: { page_size: 100, ...query } });
export const sharedVoices = (query = {}) => call('/v1/shared-voices', { query: { page_size: 100, ...query } });
export const addSharedVoice = (owner, id, name) => call(`/v1/voices/add/${owner}/${id}`, { method: 'POST', json: { new_name: name } });

// One line in one voice, as MP3.
export const speak = (voiceId, text, { model = 'eleven_v3', language = 'hi', stability = 0.5 } = {}) =>
  call(`/v1/text-to-speech/${voiceId}`, {
    method: 'POST',
    query: { output_format: 'mp3_44100_128' },
    json: { text, model_id: model, language_code: language, voice_settings: { stability } },
    binary: true,
  });

// A background sound, as MP3.
export const sound = (text, seconds) => call('/v1/sound-generation', {
  method: 'POST',
  query: { output_format: 'mp3_44100_128' },
  json: { text, duration_seconds: seconds, prompt_influence: 0.4 },
  binary: true,
});

// Speech to text with speaker labels. `wav` is a Buffer.
export function transcribe(wav, { speakers, language, keyterms } = {}) {
  const form = new FormData();
  form.append('model_id', 'scribe_v2');
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'visit.wav');
  form.append('diarize', 'true');
  form.append('timestamps_granularity', 'word');
  form.append('tag_audio_events', 'false');
  if (speakers) form.append('num_speakers', String(Math.min(32, speakers)));
  if (language) form.append('language_code', language);
  for (const term of keyterms || []) form.append('keyterms', term);
  return call('/v1/speech-to-text', { method: 'POST', form });
}
