// A hard spending limit for the lab, shared by every process that spends Claude credits.
// Each Claude call adds one line to runs/ledger.jsonl with what it cost; before each call
// the total is read back, and once it reaches the limit nothing more is sent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RUNS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runs');
const LEDGER = path.join(RUNS, 'ledger.jsonl');
fs.mkdirSync(RUNS, { recursive: true });

export const LIMIT_USD = Number(process.env.LAB_BUDGET_USD || 300);
const MARGIN_USD = 3; // calls already in flight when the limit is reached still land

// US dollars per million tokens. An unknown model is priced like the dearest one.
const PRICES = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 }, // prompts through 100,000 tokens
};
const DEAREST = PRICES['claude-fable-5-2'];
// Writing to the cache costs 1.25 times the input price for a 5-minute entry, and twice
// the input price for a 1-hour entry.
const WRITE_5M = 1.25;
const WRITE_1H = 2;

export class BudgetReached extends Error {}

export function costOf(model, usage = {}) {
  const speed = usage.speed === 'fast' ? 2 : 1;
  // usage.cache_creation splits the writes by how long they are kept. A reply without
  // that split has its writes priced as 5-minute ones.
  const written1h = usage.cache_creation?.ephemeral_1h_input_tokens || 0;
  const written5m = usage.cache_creation ? usage.cache_creation.ephemeral_5m_input_tokens || 0 : usage.cache_creation_input_tokens || 0;
  const inputTokens = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + written1h + written5m;
  const p = model === 'claude-haiku-5-5' && inputTokens > 100000
    ? { input: 0.5, output: 2.5, cacheRead: 0.05 }
    : PRICES[model] || DEAREST;
  return speed * ((usage.input_tokens || 0) * p.input
    + (usage.output_tokens || 0) * p.output
    + (usage.cache_read_input_tokens || 0) * p.cacheRead
    + written5m * p.input * WRITE_5M
    + written1h * p.input * WRITE_1H) / 1e6;
}

export function spent() {
  if (!fs.existsSync(LEDGER)) return 0;
  let total = 0;
  for (const line of fs.readFileSync(LEDGER, 'utf8').split('\n')) {
    if (line) total += JSON.parse(line).usd || 0;
  }
  return total;
}

export function check() {
  if (spent() >= LIMIT_USD - MARGIN_USD) throw new BudgetReached(`Claude budget of $${LIMIT_USD} reached`);
}

// `who` says which part of the lab spent it, e.g. "extract", "scenario", "agent".
export function record(who, model, usage, extra = {}) {
  const usd = costOf(model, usage);
  fs.appendFileSync(LEDGER, `${JSON.stringify({ t: new Date().toISOString(), who, model, usd: Number(usd.toFixed(6)), ...extra })}\n`);
  return usd;
}

export function byPart() {
  const parts = {};
  if (!fs.existsSync(LEDGER)) return parts;
  for (const line of fs.readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!line) continue;
    const { who, usd } = JSON.parse(line);
    parts[who] = (parts[who] || 0) + usd;
  }
  return parts;
}

// For spending reported as dollars (the research agent's own sessions).
export function recordUsd(who, usd, extra = {}) {
  fs.appendFileSync(LEDGER, `${JSON.stringify({ t: new Date().toISOString(), who, usd: Number(usd.toFixed(6)), ...extra })}\n`);
}
