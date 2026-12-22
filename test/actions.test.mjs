// With the real AgentKit and a new, empty wallet. Coinbase's analytics address is cut off here, and what would have
// gone there is counted. With an r0 gateway in demo mode: R0_TEST_API=<address>/api node --test test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
const sent = [], real = globalThis.fetch;
globalThis.fetch = async (u, i) => { if (new URL(u?.url ?? u).hostname.endsWith('coinbase.com')) { sent.push(String(i?.body)); return new Response('{}'); } return real(u, i); };
const { AgentKit, ViemWalletProvider } = await import('@coinbase/agentkit');
const { createWalletClient, http, recoverTypedDataAddress } = await import('viem');
const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
const { base, baseSepolia } = await import('viem/chains');
const { r0ActionProvider, R0ActionProvider } = await import('../src/index.mjs');

// R0_TEST_CODE (optional): a credit code with a few uses (tools/make-code.sh 20 --uses 3 on the r0 server; one use per client the tests make) pays the live
// calls, so a run against r0 itself does not use up that address's free credits.
const api = process.env.R0_TEST_API;
const pay = process.env.R0_TEST_CODE ? { code: process.env.R0_TEST_CODE, creditsFile: false } : { free: true };
const wallet = (chain = baseSepolia) => new ViemWalletProvider(createWalletClient({ account: privateKeyToAccount(generatePrivateKey()), chain, transport: http('http://127.0.0.1:9') }));
const by = (kit) => Object.fromEntries(kit.getActions().map((a) => [a.name.replace('R0ActionProvider_', ''), a]));
const kitOf = async (p, w = wallet()) => by(await AgentKit.from({ walletProvider: w, actionProviders: [p] }));

test('AgentKit lists the three actions on Base Sepolia, and none on mainnet when the wallet would pay', async () => {
  const p = r0ActionProvider(); assert.ok(p instanceof R0ActionProvider);
  assert.deepEqual(Object.keys(await kitOf(p)), ['ask', 'list_models', 'check_receipt']);
  assert.deepEqual(Object.keys(await kitOf(r0ActionProvider(), wallet(base))), []);
  assert.equal(Object.keys(await kitOf(r0ActionProvider({ free: true }), wallet(base))).length, 3);
  assert.throws(() => r0ActionProvider({ wallet: {} }), /leave wallet out/); assert.throws(() => r0ActionProvider({ free: true, credits: true }), /exactly one/);
});
test('an answer with its receipt, checked afterwards; nothing about it goes to analytics', { skip: !api, timeout: 40_000 }, async () => {
  const got = [], p = r0ActionProvider({ ...pay, api, onReceipt: (r) => { got.push(r); throw new Error('disk full'); } }), a = await kitOf(p), n = sent.length;
  const models = JSON.parse(await a.list_models.invoke({})).models; assert.ok(models.length);
  const r = JSON.parse(await a.ask.invoke({ prompt: 'Say hello', model: models[0].id, system: null }));
  assert.ok(r.answer.length > 5); assert.equal(r.enclave, 'demo'); assert.equal(got[0].receiptHash, r.receipt); assert.equal(p.receipts.get(r.receipt), got[0]);
  const c = JSON.parse(await a.check_receipt.invoke({ receipt: r.receipt })); assert.equal(c.ok, true); assert.ok(c.checks.length > 4);
  assert.equal(sent.length, n);
});
test('errors come back as text for the agent, without a throw', async () => {
  const a = await kitOf(r0ActionProvider({ free: true, api: 'http://127.0.0.1:9' }));
  assert.match(JSON.parse(await a.ask.invoke({ prompt: 'x' })).error, /r0 could not/);
  assert.match(JSON.parse(await a.ask.invoke({ prompt: ' ' })).error, /r0 could not/);
  assert.match(JSON.parse(await a.check_receipt.invoke({ receipt: '0x' + '00'.repeat(32) })).error, /no receipt/);
});
test("the agent's wallet signs, and refuses when it is no longer on Base Sepolia", async () => {
  const w = wallet(), pay = r0ActionProvider().client(w).o?.wallet;
  assert.equal(pay.address, w.getAddress());
  const m = { domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' }, types: { T: [{ name: 'a', type: 'uint256' }] }, primaryType: 'T', message: { a: 1n } };
  assert.equal(await recoverTypedDataAddress({ ...m, signature: await pay.signTypedData(m) }), w.getAddress());
  w.getNetwork = () => ({ protocolFamily: 'evm', networkId: 'base-mainnet', chainId: '8453' });
  assert.throws(() => pay.signTypedData(m), /not on Base Sepolia/);
});
