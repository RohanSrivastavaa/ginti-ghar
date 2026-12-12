// Every Claude call in the lab goes through here, including the app's own extraction
// code (src/extract.js), which is used unchanged. Before a call the spending limit is
// checked; after it the cost is written to the ledger.
//
// The app asks for fast mode first. In the lab the answers are the same either way, so
// fast mode is taken out: it costs twice as much and nobody is waiting.
import { AsyncLocalStorage } from 'node:async_hooks';
import Anthropic from '@anthropic-ai/sdk';
import { check, record } from './ledger.js';

const stage = new AsyncLocalStorage();
export const inStage = (name, fn) => stage.run(name, fn);

const parse = Anthropic.Messages.prototype.parse;
Anthropic.Messages.prototype.parse = async function counted(body, options) {
  check();
  const { speed, ...rest } = body;
  const response = await parse.call(this, rest, options);
  record(`${process.env.LAB_WHO_PREFIX || ''}${stage.getStore() || 'other'}`, response.model || body.model, response.usage);
  return response;
};

let client;
export const claude = () => (client ||= new Anthropic({ maxRetries: 4 }));

// One structured call. Returns the parsed object, or null if Claude declined.
export async function ask({ model = 'claude-opus-5-5', effort = 'medium', system, user, format, maxTokens = 16000 }) {
  const response = await claude().messages.parse({
    model,
    max_tokens: maxTokens,
    system,
    output_config: { effort, format },
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal' || !response.parsed_output) return null;
  return response.parsed_output;
}
