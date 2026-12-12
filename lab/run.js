// The overnight lab run. For each made-up household: write it, voice it, transcribe it
// several ways, run the app's extraction on each version, and score the sheets.
//   node --env-file=../lab.env lab/run.js [households=40] [at once=3]
// Stops starting new households when the Claude budget or the ElevenLabs credits run out.
import fs from 'node:fs';
import path from 'node:path';
import { inStage } from './claude.js';
import { BudgetReached, RUNS, byPart, spent, LIMIT_USD } from './ledger.js';
import { OutOfCredits } from './eleven.js';
import { brief, write } from './scenario.js';
import { cast, synthesize, voicePool } from './synth.js';
import { local, scribe, truth, unlabelled } from './transcripts.js';
import { replay } from './replay.js';
import { score, tally } from './score.js';
import { summarize } from './report.js';

const WANT = Number(process.argv[2] || 40);
const AT_ONCE = Number(process.argv[3] || 3);
const HOMES = path.join(RUNS, 'households');
fs.mkdirSync(HOMES, { recursive: true });
const RESULTS = path.join(RUNS, 'results.jsonl');
// Households get audio until ElevenLabs credits run out (or this many have it). The rest
// are text only: they test how well the app understands the conversation itself.
const AUDIO_HOUSEHOLDS = Number(process.env.LAB_AUDIO_HOUSEHOLDS || 5);
let audioOut = false;
// The pipeline's own share of the Claude budget; the research agent has the rest.
const PIPELINE_USD = Number(process.env.LAB_PIPELINE_USD || 200);
const pipelineSpent = () => Object.entries(byPart()).filter(([k]) => !k.startsWith('agent')).reduce((n, [, v]) => n + v, 0);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const log = (...args) => console.log(new Date().toISOString().slice(11, 19), `$${spent().toFixed(2)}`, ...args);
const save = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 1));
const load = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

let stop = '';

async function household(n, pool) {
  const id = `h${String(n).padStart(3, '0')}`;
  const dir = path.join(HOMES, id);
  fs.mkdirSync(dir, { recursive: true });
  const random = seeded(n * 7919);

  let audio = n <= AUDIO_HOUSEHOLDS && !audioOut;
  let home = load(path.join(dir, 'household.json'));
  if (!home) {
    home = await inStage('scenario', () => write(brief(random), audio ? 3000 : 6000));
    if (!home) { log(id, 'declined, skipped'); return; }
    save(path.join(dir, 'household.json'), home);
  }
  let timeline = load(path.join(dir, 'timeline.json'));
  if (!timeline && audio) {
    try {
      const voices = cast(home, pool, random);
      timeline = await synthesize(home, voices, dir, random);
      save(path.join(dir, 'timeline.json'), timeline);
      save(path.join(dir, 'voices.json'), voices);
    } catch (error) {
      if (!(error instanceof OutOfCredits)) throw error;
      audioOut = true;
      log('ElevenLabs credits used up: text only from here');
    }
  }
  audio = Boolean(timeline);
  log(id, `${home.people.length} people, ${home.lines.length} lines, ${home.lines.reduce((c, l) => c + l.text.length, 0)} chars${audio ? `, ${timeline.at(-1).end.toFixed(0)} s of audio` : ', text only'}`);

  const speakers = new Set(home.lines.map((l) => l.speaker)).size;
  const arms = {
    script: async () => ({ turns: truth(home) }),
    'script-nolabels': async () => ({ turns: unlabelled(truth(home)) }),
  };
  if (audio) Object.assign(arms, {
    'scribe-clean': () => scribe(dir, 'clean', timeline, speakers),
    'scribe-home': () => scribe(dir, 'home', timeline, speakers),
    'scribe-far': () => scribe(dir, 'far', timeline, speakers),
    'scribe-home-nolabels': async () => { const s = await scribe(dir, 'home', timeline, speakers); return { ...s, turns: unlabelled(s.turns) }; },
    'local-home': async () => ({ turns: await local(dir, 'home', timeline) }),
  });
  const done = fs.existsSync(RESULTS) ? fs.readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter((r) => r.id === id).map((r) => r.arm) : [];
  for (const [arm, make] of Object.entries(arms)) {
    if (done.includes(arm) || stop || pipelineSpent() >= PIPELINE_USD) continue;
    let heard;
    try { heard = await make(); } catch (error) {
      if (!(error instanceof OutOfCredits)) throw error;
      audioOut = true;
      log(id, arm, 'skipped: ElevenLabs credits used up');
      continue;
    }
    save(path.join(dir, `turns-${arm}.json`), heard.turns);
    const started = Date.now();
    const sheet = await inStage('extract', () => replay(heard.turns));
    save(path.join(dir, `sheet-${arm}.json`), sheet);
    const rows = await inStage('judge', () => score(home.key, sheet.persons));
    save(path.join(dir, `score-${arm}.json`), rows);
    const t = tally(rows);
    fs.appendFileSync(RESULTS, `${JSON.stringify({ id, arm, ...t, speakerAccuracy: heard.speakerAccuracy ?? null, speakersFound: heard.speakersFound ?? null, trueSpeakers: heard.trueSpeakers ?? null, stretches: sheet.calls.length, seconds: (Date.now() - started) / 1000, hard: home.brief.hard })}\n`);
    log(id, arm, `filled ${t.filled}/${t.keyed}, silent errors ${t.silentErrors}, caught ${t.caught}`);
  }
}

async function main() {
  log(`lab run: ${WANT} households, ${AT_ONCE} at once, Claude limit $${LIMIT_USD}`);
  const pool = await voicePool();
  log(`${pool.length} voices`);
  let next = 1;
  const worker = async () => {
    while (!stop && next <= WANT) {
      if (pipelineSpent() >= PIPELINE_USD - 8) { stop = `pipeline share of $${PIPELINE_USD} reached`; break; }
      const n = next++;
      try {
        await household(n, pool);
      } catch (error) {
        if (error instanceof BudgetReached) stop = 'Claude budget reached';
        else log(`h${n} failed: ${error.stack?.split('\n').slice(0, 3).join(' | ')}`);
      }
      if (n % 3 === 0) await summarize().catch((e) => log(`summary failed: ${e.message}`));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  await summarize();
  log(`finished${stop ? `: ${stop}` : ''}`);
}

main();
