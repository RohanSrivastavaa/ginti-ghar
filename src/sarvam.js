// Sarvam's quick speech to text, for a clip sent whole (/api/transcribe) and for each turn
// of a clip cut on this server (/api/voiceprint?words=1), so both send the same request.
import { setTimeout as delay } from 'node:timers/promises';
import { keptOpen } from './connections.js';
import { clipSeconds } from './limits.js';

const URL = 'https://api.sarvam.ai/speech-to-text';

// One clip to Sarvam. `type` is its plain type, such as "audio/wav". `language` is a code
// such as "hi-IN", or "unknown" to let Sarvam tell. Gives { reply, data }: the reply, and
// its body read as JSON, or null when it could not be read.
export async function toSarvam(audio, type, language, key) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${type.split('/')[1]}`);
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  form.append('language_code', language);
  const reply = await fetch(URL, {
    method: 'POST',
    headers: { 'api-subscription-key': key },
    body: form,
    signal: AbortSignal.timeout(25000), // a stalled upload ends here, and the app keeps the clip to send again
    dispatcher: keptOpen,
  });
  return { reply, data: await reply.json().catch(() => null) };
}

// Opens the connection to Sarvam before the first clip of a visit needs it. The request
// sends no audio, so Sarvam turns it away at once and nothing is charged.
export async function openSarvam(key) {
  const reply = await fetch(URL, { headers: { 'api-subscription-key': key }, signal: AbortSignal.timeout(10000), dispatcher: keptOpen });
  await reply.arrayBuffer();
}

// Whether a reply from Sarvam can be used: it says it worked and carries a transcript. Anything
// else is a failure, so the clip is kept and sent again.
export const usable = (reply, data) => reply.ok && typeof data?.transcript === 'string';

// Every clip the phone sends had speech in it, so words that come back blank are not taken at
// once: the clip goes once more about a second later, and only blank twice means nothing was
// said. A cough then holds up the clips after it for about two seconds, not until the next try.
export const blank = (data) => !data.transcript.trim();
export const BLANK_AGAIN_MS = 1000;

const AT_ONCE = 4; // turns of one clip with Sarvam at the same time

// The words of each turn of a clip, fetched from Sarvam and written into the turn as `text`,
// with the language Sarvam heard as `language`. Up to AT_ONCE turns go at a time. `pieces` are
// the turns' own WAV files (piecesForWords in src/voiceprint.js), sent as the phone would send
// them, with no language. `room(seconds)` is asked just before each sending: it counts the
// piece against the speech budget and says yes, or says no, and then it is not sent. A piece
// whose words come back blank goes once more (see `blank`). A turn whose words could not be
// fetched, or came back unusable, is left without them, for the phone to send itself.
export async function addWords(turns, pieces, key, room) {
  const waiting = [...pieces];
  const fetchWords = async ({ index, wav }) => {
    for (let tries = 1; tries <= 2; tries += 1) {
      if (tries > 1) await delay(BLANK_AGAIN_MS);
      if (!room(clipSeconds(wav, 'audio/wav'))) return;
      const { reply, data } = await toSarvam(wav, 'audio/wav', 'unknown', key);
      if (!usable(reply, data)) return;
      if (!blank(data) || tries === 2) return Object.assign(turns[index], { text: data.transcript, language: data.language_code || null });
    }
  };
  const sender = async () => {
    for (let piece = waiting.shift(); piece; piece = waiting.shift()) {
      try {
        await fetchWords(piece);
      } catch { /* left for the phone to send */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, pieces.length) }, sender));
  return turns;
}
