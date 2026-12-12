import test from 'node:test';
import assert from 'node:assert/strict';
import { costOf } from '../lab/ledger.js';

// Each `usage` is shaped like what the API reports for a call. Nothing is sent to Claude
// and nothing is written to the ledger.

test('a 5-minute cache write is priced at 1.25 times the input price, and a 1-hour write at twice it', () => {
  const usage = { cache_creation_input_tokens: 3000, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 } };
  assert.equal(costOf('claude-fable-5-2', usage), (1000 * 8 * 1.25 + 2000 * 8 * 2) / 1e6);
});

test('cache writes with no split by lifetime are priced as 5-minute writes', () => {
  assert.equal(costOf('claude-fable-5-2', { cache_creation_input_tokens: 6112 }), 6112 * 10 / 1e6);
});

test('fast mode doubles every part of a call, a 1-hour cache write included', () => {
  const usage = { input_tokens: 95, cache_creation_input_tokens: 2171, cache_read_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2171 }, output_tokens: 123, speed: 'fast' };
  assert.equal(costOf('claude-fable-5-2', usage), 2 * (95 * 8 + 2171 * 16 + 123 * 40) / 1e6);
});

test('cache reads and output are priced as before', () => {
  assert.equal(costOf('claude-opus-5-5', { input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 500 }), (1000 * 4 + 5000 * 0.2 + 500 * 20) / 1e6);
});
