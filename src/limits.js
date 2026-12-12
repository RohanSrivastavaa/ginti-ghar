// Budgets for a public copy that has keys set, so that a link anyone can open cannot
// spend without end. Each paid service has a budget for the day and one for each
// visitor. Past either, the server answers as if that key were not set, and the app
// falls back the way it already does: speech to the browser's own recognition, and
// filling the sheet to the recorded demo visit.
//
// Counts are kept in memory only, by the visitor's address, and start again at
// midnight UTC. Nothing is written down, and nothing a visitor says is kept.

const DAY_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_CLIP_SECONDS = 30; // the longest clip the speech service's quick endpoint takes

// `caps` is { speech: { day, visitor }, claude: { day, visitor } }: seconds of audio and
// number of requests. A cap of 0 means no limit.
export function createLimits(caps, now = Date.now) {
  let day = -1;
  let spent;
  const today = () => {
    const current = Math.floor(now() / DAY_MS);
    if (current !== day) {
      day = current;
      spent = { speech: { all: 0, by: new Map() }, claude: { all: 0, by: new Map() } };
    }
    return spent;
  };
  return {
    // Whether this visitor may still use the service today.
    allows(kind, visitor) {
      const used = today()[kind];
      const { day: forAll, visitor: forOne } = caps[kind];
      return (!forAll || used.all < forAll) && (!forOne || (used.by.get(visitor) || 0) < forOne);
    },
    // Whether all of `amount` still fits under both of today's caps for this visitor.
    fits(kind, visitor, amount) {
      const used = today()[kind];
      const { day: forAll, visitor: forOne } = caps[kind];
      return (!forAll || used.all + amount <= forAll) && (!forOne || (used.by.get(visitor) || 0) + amount <= forOne);
    },
    spend(kind, visitor, amount = 1) {
      const used = today()[kind];
      used.all += amount;
      used.by.set(visitor, (used.by.get(visitor) || 0) + amount);
    },
  };
}

// The caps as set in the environment: minutes of speech and numbers of Claude requests.
export function capsFromEnv(env) {
  const number = (name) => Math.max(0, Number(env[name]) || 0);
  return {
    speech: { day: number('DAILY_SPEECH_MINUTES') * 60, visitor: number('VISITOR_SPEECH_MINUTES') * 60 },
    claude: { day: number('DAILY_CLAUDE_REQUESTS'), visitor: number('VISITOR_CLAUDE_REQUESTS') },
  };
}

// How long a clip is, in seconds, for counting against the speech budget. The app sends
// WAV, and the length is worked out from the sample rate and frame size a decoder would
// use, so a header cannot make a long clip look short. Anything else, or a WAV whose
// header makes no sense, is counted as the longest clip the speech service takes.
export function clipSeconds(bytes, type = '') {
  const wav = type.includes('wav') && bytes.length > 44 && bytes.toString('latin1', 0, 4) === 'RIFF';
  if (!wav) return UNKNOWN_CLIP_SECONDS;
  const rate = bytes.readUInt32LE(24);
  const frame = bytes.readUInt16LE(32); // bytes for one sample of every channel
  if (rate < 8000 || rate > 48000 || frame < 1 || frame > 8) return UNKNOWN_CLIP_SECONDS;
  return (bytes.length - 44) / (rate * frame);
}

// Asked just before a piece of a visitor's audio goes to the speech service from the server
// itself (each turn of a clip, /api/voiceprint?words=1): the piece goes only if all of it fits
// in today's speech budget and the visitor is under their speed limit for /api/transcribe, as
// the phone would be if it sent the piece itself. A piece that goes is counted (`charge`)
// before it is sent. Gives true when it may go.
export const speechRoom = ({ limits, rate, visitor, charge }) => (seconds) => {
  if (!limits.fits('speech', visitor, seconds) || !rate.allows(visitor)) return false;
  charge(seconds);
  return true;
};

// A speed limit for one visitor on one kind of request, so a script cannot fire requests
// as fast as it likes: at most `perMinute` in any 60 seconds. 0 means no limit. Old
// visitors are forgotten as their minute runs out, so the memory it uses stays small.
export function createRate(perMinute, now = Date.now) {
  const seen = new Map(); // visitor -> times of their requests in the last minute
  let swept = now();
  return {
    allows(visitor) {
      if (!perMinute) return true;
      const t = now();
      if (t - swept > 60000) {
        for (const [who, times] of seen) if (t - times.at(-1) > 60000) seen.delete(who);
        swept = t;
      }
      const times = (seen.get(visitor) || []).filter((at) => t - at < 60000);
      if (times.length >= perMinute) {
        seen.set(visitor, times);
        return false;
      }
      times.push(t);
      seen.set(visitor, times);
      return true;
    },
  };
}

// Counts of what a public copy is used for, logged once an hour so its owner can watch the
// spending: numbers only, never what anyone said, and visitors only as a count.
export function createTally() {
  let counts = {};
  let visitors = new Set();
  return {
    add(kind, visitor, amount = 1) {
      counts[kind] = (counts[kind] || 0) + amount;
      if (visitor) visitors.add(visitor);
    },
    // One line for the log, or '' when nothing happened. Starts the next count afresh.
    take() {
      const n = (kind) => Math.round(counts[kind] || 0);
      const line = Object.keys(counts).length
        ? `Last hour: ${visitors.size} visitors | Sarvam ${n('sarvam')} clips (${n('sarvamSeconds')} s) | own speech model ${n('local')} clips | Claude ${n('claude')} requests | voice checks ${n('voiceprint')} | warm-ups ${n('warm')} | refused: ${n('overBudget')} over budget, ${n('tooFast')} too fast, ${n('tooLarge')} too large`
        : '';
      counts = {};
      visitors = new Set();
      return line;
    },
  };
}
