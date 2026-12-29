// NIGHT-4ai: reasoning models spend max_tokens on hidden reasoning first. An agent that asked for a short answer
// ("max_tokens: 30") got answer "" and "cut off at the length limit", paid, and had nothing to tell it why.
import test from 'node:test';
import assert from 'node:assert/strict';
const { R0ActionProvider, AskSchema } = await import('../src/index.mjs');

const reply = (content, finish) => ({ choices: [{ message: { content }, finish_reason: finish }], model: 'Qwen/Qwen3.6-35B-A3B-FP8', r0: { verification: { state: 'verified', provider: 'near-ai' } } });
const withReply = (r) => { const p = new R0ActionProvider({ free: true }); p.client = () => ({ chat: { completions: { create: async () => r } } }); return p; };
const w = { getAddress: () => '0x' + '1'.repeat(40), getNetwork: () => ({ networkId: 'base-sepolia' }) };

test('max_tokens says the reasoning counts', () => {
  assert.match(AskSchema.shape.max_tokens.description, /reasoning/);
});
test('an empty answer cut at the limit says why and what to do', async () => {
  const r = JSON.parse(await withReply(reply('', 'length')).ask(w, { prompt: 'hi', max_tokens: 30 }));
  assert.equal(r.answer, '');
  assert.match(r.note, /no answer/i); assert.match(r.note, /reasoning/); assert.match(r.note, /max_tokens/);
});
test('a partial answer cut at the limit says so; a whole answer has no note', async () => {
  assert.match(JSON.parse(await withReply(reply('Hello th', 'length')).ask(w, { prompt: 'hi', max_tokens: 30 })).note, /cut off at the length limit/);
  assert.equal(JSON.parse(await withReply(reply('Hello there.', 'stop')).ask(w, { prompt: 'hi' })).note, undefined);
});
