// Run the paired script replay with LAB_BUDGET_USD=60 and node --env-file=.env.
// Pass the existing lab household directory. Only extraction and the lab judge call Claude.
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import Anthropic from '@anthropic-ai/sdk';
import { extractChanges } from '../src/extract.js';
import { inStage } from './claude.js';
import { BudgetReached, check, costOf, LIMIT_USD, record, recordUsd, RUNS, spent } from './ledger.js';
import { replay } from './replay.js';
import { score, tally } from './score.js';
import { truth } from './transcripts.js';

const IDS = Array.from({ length: 25 }, (_, i) => 'h' + String(i + 1).padStart(3, '0'));
const ARMS = ['fable', 'sonnet', 'haiku'].flatMap((family) => ['old', 'lean'].map((format) => ({
  name: family + '-' + format,
  model: 'claude-' + family + '-' + (family === 'fable' ? '5-2' : '5-5'),
  fast: family === 'fable',
  format,
})));
const DIR = path.join(RUNS, 'extract-format');
const budget = Math.min(60, LIMIT_USD);
const current = new AsyncLocalStorage();
let reserved = 0;

// Hold room for the full output limit and a cold cache before each attempt. The
// 24,000 input token allowance is well above the requests from these scripts.
function reserve(body) {
  check();
  const usd = costOf(body.model, {
    speed: body.speed,
    output_tokens: body.max_tokens,
    cache_creation: { ephemeral_1h_input_tokens: 24000 },
  });
  if (spent() + reserved + usd > budget) throw new BudgetReached('Replay budget reached');
  reserved += usd;
  return usd;
}

const create = Anthropic.Messages.prototype.create;
Anthropic.Messages.prototype.create = function countedJudge(body, options) {
  if (body.stream) return create.call(this, body, options);
  const usd = reserve(body);
  // The lab scorer records the returned usage via lab/claude.js.
  return create.call(this, body, { ...options, maxRetries: 0 }).catch((error) => {
    if (!error.status) recordUsd('format-judge-unreported', usd);
    throw error;
  }).finally(() => {
    reserved -= usd;
  });
};

const streamMessage = Anthropic.Messages.prototype.stream;
Anthropic.Messages.prototype.stream = function countedExtract(body, options) {
  const trial = current.getStore();
  const { speed, ...request } = body;
  const actual = { ...request, model: trial.arm.model, ...(trial.arm.fast && speed ? { speed } : {}) };
  const usd = reserve(actual);
  const stream = streamMessage.call(this, actual, { ...options, maxRetries: 0 });
  let started = false;
  stream.on('streamEvent', (event) => { if (event.type === 'message_start') started = true; });
  const finalMessage = stream.finalMessage.bind(stream);
  stream.finalMessage = async () => {
    try {
      const message = await finalMessage();
      const usage = message.usage;
      record('format-' + trial.arm.name, message.model, { ...usage, speed: actual.speed });
      trial.outputTokens = usage.output_tokens;
      trial.speed = actual.speed || 'standard';
      trial.cacheRead = usage.cache_read_input_tokens || 0;
      trial.stopReason = message.stop_reason;
      return message;
    } catch (error) {
      if (started || !error.status) recordUsd('format-extract-unreported', usd, { arm: trial.arm.name });
      throw error;
    } finally {
      reserved -= usd;
    }
  };
  return stream;
};

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const fileFor = (id, arm) => path.join(DIR, id + '-' + arm.name + '.json');
const save = (file, data) => {
  fs.writeFileSync(file + '.tmp', JSON.stringify(data));
  fs.renameSync(file + '.tmp', file);
};

async function runTrial(id, home, arm) {
  const file = fileFor(id, arm);
  if (fs.existsSync(file)) return;
  const timings = [];
  const { persons } = await replay(truth(home), async (stretch) => {
    const trial = { arm };
    const start = performance.now();
    let first = null;
    const reply = await current.run(trial, () => extractChanges(stretch, {
      format: arm.format === 'old' ? 'current' : 'lean',
      onAnswer: () => { first ??= performance.now() - start; },
    }));
    const { outputTokens, speed, cacheRead, stopReason } = trial;
    timings.push({ outputTokens, speed, cacheRead, stopReason, first, total: performance.now() - start });
    return reply;
  });
  const rows = await inStage('format-judge', () => score(home.key, persons));
  save(file, { timings, counts: tally(rows) });
  console.log(id, arm.name, timings.length, '$' + spent().toFixed(2));
}

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const mean = (values) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;

function measures(homes) {
  const timings = homes.flatMap((home) => home.timings);
  const counts = homes.map((home) => home.counts);
  const both = timings.filter((call) => call.first !== null);
  const silent = sum(counts, 'silentErrors');
  const filled = sum(counts, 'filled');
  const green = filled - sum(counts, 'caught') - sum(counts, 'redButRight');
  return {
    first: mean(both.map((call) => call.first)),
    total: mean(timings.map((call) => call.total)),
    tokens: mean(timings.map((call) => call.outputTokens)),
    coverage: filled / sum(counts, 'keyed'),
    accuracy: (filled - silent - sum(counts, 'caught')) / filled,
    silentRate: silent / green,
    silentErrors: silent,
  };
}

function interval(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return [sorted[Math.floor(sorted.length * 0.025)], sorted[Math.floor(sorted.length * 0.975)]];
}

function summarize() {
  const ids = IDS.filter((id) => ARMS.every((arm) => fs.existsSync(fileFor(id, arm))));
  if (!ids.length) return;
  const homes = ARMS.map((arm) => ids.map((id) => read(fileFor(id, arm))));
  // Draw the same households for every arm, so the differences keep the pairing.
  let seed = 12982026;
  const draws = Array.from({ length: 10000 }, () => ids.map(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * ids.length);
  }));
  const baseline = draws.map((draw) => measures(draw.map((i) => homes[0][i])));
  const baselineMetrics = measures(homes[0]);
  const arms = homes.map((trials, index) => {
    const metrics = measures(trials);
    const bootstrap = draws.map((draw) => measures(draw.map((i) => trials[i])));
    const timings = trials.flatMap((trial) => trial.timings);
    const pairedFirst = trials.map((trial, i) => trial.timings.flatMap((call, j) => {
      const other = homes[0][i].timings[j].first;
      return call.first === null || other === null ? [] : [call.first - other];
    }));
    return {
      arm: ARMS[index].name,
      stretches: timings.length,
      withAnswer: timings.filter((call) => call.first !== null).length,
      fast: timings.filter((call) => call.speed === 'fast').length,
      cacheReads: timings.filter((call) => call.cacheRead).length,
      stopReasons: Object.fromEntries([...new Set(timings.map((call) => call.stopReason))].map((reason) => [reason, timings.filter((call) => call.stopReason === reason).length])),
      pairedFirst: {
        stretches: pairedFirst.flat().length,
        delta: mean(pairedFirst.flat()),
        interval: interval(draws.map((draw) => mean(draw.flatMap((i) => pairedFirst[i])))),
      },
      metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, {
        value,
        interval: interval(bootstrap.map((draw) => draw[key])),
        delta: value - baselineMetrics[key],
        deltaInterval: interval(bootstrap.map((draw, i) => draw[key] - baseline[i][key])),
      }])),
    };
  });
  save(path.join(DIR, 'summary.json'), { ids, arms, ledgerUsd: spent() });
}

async function main() {
  if (process.argv[2] === '--summary') return summarize();
  const from = process.argv[2] || path.join(RUNS, 'households');
  const concurrency = Number(process.argv[3] || 6);
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Use a positive whole number of concurrent visits');
  const jobs = IDS.flatMap((id, index) => {
    const home = read(path.join(from, id, 'household.json'));
    return ARMS.map((_, shift) => ({ id, home, arm: ARMS[(index + shift) % ARMS.length] }));
  });
  fs.mkdirSync(DIR, { recursive: true });
  console.log('Script households:', IDS.join(' '));
  let failure;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (!failure && jobs.length) {
      const { id, home, arm } = jobs.shift();
      try {
        await runTrial(id, home, arm);
      } catch (error) {
        console.error(id, arm.name, error.constructor.name, error.status || '');
        failure ||= error;
      }
    }
  }));
  summarize();
  if (failure) process.exitCode = 1;
}

await main();
