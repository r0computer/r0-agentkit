// r0 for Coinbase AgentKit: three actions around the r0 client. The client checks the model's enclave in this process,
// encrypts the prompt to it, pays from the agent's own wallet (test USDC on Base Sepolia) and sends nothing when a check
// fails.
// AgentKit's @CreateAction decorator reports every call (action name, wallet address, time) to Coinbase's analytics
// server. These actions are therefore built in getActions() without it: who asked r0, and when, is nobody's business.
import { ActionProvider } from '@coinbase/agentkit';
import { R0, R0Error } from '@r0computer/sdk';
import { z } from 'zod';
export { R0Error };

const NETWORK = 'base-sepolia', KEEP = 100, HASH = /^0x[0-9a-f]{64}$/;
const say = (o) => JSON.stringify(o);
// Wrong arguments (often from the model that drives the agent): one sentence per field, with what it should be, instead of
// the validator's JSON. Nothing is sent or paid for.
const field = (schema, k) => schema?.shape?.[k]?.description ?? schema?.shape?.[k]?._def?.innerType?.description;
const badArgs = (e, schema, args) => {
  const names = Object.keys(schema.shape), extra = Object.keys(args ?? {}).filter((k) => !names.includes(k));
  const parts = e.issues.map((i) => { const k = String(i.path[0] ?? ''), d = field(schema, k);
    const what = i.code === 'invalid_type' && i.received === 'undefined' ? 'is missing' : i.code === 'invalid_string' && k === 'receipt' ? 'must be 0x and 64 hex characters' : i.code === 'invalid_type' ? `must be a ${i.expected}, not a ${i.received}`
      : i.code === 'too_small' && i.type === 'string' ? 'is empty' : i.code === 'too_big' ? `is too large (at most ${i.maximum.toLocaleString('en-US')}${i.type === 'string' ? ' characters' : ''})`
      : i.code === 'too_small' ? `must be ${i.inclusive === false ? 'more than' : 'at least'} ${i.minimum}` : i.message.toLowerCase();
    return `${k || 'the arguments'} ${what}${d ? ` (${d.replace(/\.$/, '')})` : ''}`; });
  if (extra.length) parts.push(`${extra.join(', ')} ${extra.length > 1 ? 'are' : 'is'} not read here; the arguments are: ${names.join(', ')}`);
  return say({ error: `Wrong arguments, nothing was done: ${parts.join('; ')}.` });
};
const wrong = (e) => say({ error: e?.type === 'r0_verification_failed' ? `Nothing was sent. A check did not pass: ${e.message.replace(/^not sent: /, '')}` : `r0 could not do this: ${e?.message ?? 'unknown error'}` });

export const AskSchema = z.object({
  prompt: z.string().trim().min(1).max(400_000).describe('The full question, with all the context the model needs. It sees nothing else.'),
  model: z.string().min(1).max(200).nullish().describe('A model id from list_models. Leave out for the cheapest one.'),
  system: z.string().max(100_000).nullish().describe('Instructions for the model.'),
  max_tokens: z.number().int().positive().max(1_000_000).nullish().describe('Most tokens the model may write, its hidden reasoning included: reasoning models use several hundred before the answer, so under about 1000 can leave no answer. Leave it out unless you need a limit.'),
}).strip().describe('Ask an open model in verified hardware');
export const ListModelsSchema = z.object({}).strip().describe('List the models r0 offers');
export const CheckReceiptSchema = z.object({ receipt: z.string().regex(/^0x[0-9a-fA-F]{64}$/).describe('The receipt hash that ask returned') }).strip().describe('Check a receipt');

export class R0ActionProvider extends ActionProvider {
  /** `options`: those of `new R0()`, except wallet; without a way to pay, the agent's wallet pays. `onReceipt(receipt)` gets every receipt. */
  constructor(options = {}) {
    super('r0', []);
    const { onReceipt, ...client } = options;
    if (client.wallet) throw new R0Error('leave wallet out: the wallet provider of AgentKit is used', 'invalid_request_error');
    this.options = client; this.onReceipt = onReceipt;
    this.own = !!(client.privateKey || client.code || client.credits || client.tokens || client.free); // pays without the agent's wallet
    /** The last receipts, by hash. They hold the conversation. */
    this.receipts = new Map();
    this.clients = new Map();
    if (this.own) new R0(client); // wrong options are an error now, not at the first call
  }
  supportsNetwork(network) { return this.own || network.networkId === NETWORK; }

  client(wallet) {
    const at = this.own ? '' : wallet.getAddress();
    if (!this.clients.has(at)) {
      this.clients.set(at, new R0(this.own ? this.options : { ...this.options, wallet: { address: at, signTypedData: (m) => {
        // checked again at the moment of signing: a wallet provider can change its network
        if (wallet.getNetwork().networkId !== NETWORK) throw new Error('nothing was paid: the wallet is not on Base Sepolia');
        return wallet.signTypedData(m);
      } } }));
    }
    return this.clients.get(at);
  }

  async ask(wallet, args) {
    const a = AskSchema.parse(args);
    const res = await this.client(wallet).chat.completions.create({ model: a.model ?? undefined, max_tokens: a.max_tokens ?? undefined,
      messages: [...(a.system?.trim() ? [{ role: 'system', content: a.system }] : []), { role: 'user', content: a.prompt }] });
    const { verification, receipt } = res.r0;
    if (receipt && HASH.test(receipt.receiptHash)) {
      this.receipts.set(receipt.receiptHash, receipt);
      if (this.receipts.size > KEEP) this.receipts.delete(this.receipts.keys().next().value);
      try { await this.onReceipt?.(receipt); } catch (e) { console.warn(`r0: onReceipt failed: ${e?.message}`); } // the answer is paid for: it is returned anyway
    }
    return say({ answer: res.choices[0].message.content ?? '', model: res.model, enclave: verification.state, provider: verification.provider, receipt: receipt?.receiptHash ?? null,
      ...(res.choices[0].finish_reason === 'length' ? { note: res.choices[0].message.content ? 'cut off at the length limit (max_tokens)' : 'no answer: the model spent max_tokens on its hidden reasoning and was cut off before answering. Ask again without max_tokens, or with 1000 or more.' } : {}) });
  }
  async listModels(wallet) {
    const { data } = await this.client(wallet).models.list();
    return say({ models: data.map((m) => ({ id: m.id, provider: m.owned_by, credits: m.r0.credits, context: m.r0.context })), note: 'each passed the attestation check at r0; ask checks again on this machine before sending' });
  }
  async checkReceipt(wallet, args) {
    const hash = CheckReceiptSchema.parse(args).receipt.toLowerCase(), r = this.receipts.get(hash);
    if (!r) return say({ error: 'no receipt with this hash is known here' });
    const c = await this.client(wallet).receipts.verify(r);
    return say({ ok: c.ok, checks: c.checks.map((x) => ({ status: x.status, label: x.label, ...(x.status !== 'pass' && x.detail ? { detail: x.detail } : {}) })), ...(c.explorer ? { explorer: c.explorer } : {}) });
  }

  getActions(wallet) {
    const action = (name, description, schema, run) => ({ name: `R0ActionProvider_${name}`, description, schema, invoke: async (args) => { try { return await run(args ?? {}); } catch (e) { return e instanceof z.ZodError ? badArgs(e, schema, args) : wrong(e); } } });
    return [
      action('ask', `Asks an open AI model that runs in a hardware enclave. This machine first checks the enclave's hardware report and encrypts the prompt to it; r0 and the hardware's operator cannot read it. Nothing is sent if a check fails.${this.own ? '' : ' Costs a few credits, bought in packs with test USDC from this wallet on Base Sepolia.'} Returns JSON with the answer, the state of the enclave check and the hash of the signed receipt.`, AskSchema, (a) => this.ask(wallet, a)),
      action('list_models', 'Lists the open models r0 offers, with price in credits and context size. Free.', ListModelsSchema, () => this.listModels(wallet)),
      action('check_receipt', "Checks the receipt of an earlier answer: signatures, conversation, and its record on Base (new receipts are usually recorded within a minute). Free.", CheckReceiptSchema, (a) => this.checkReceipt(wallet, a)),
    ];
  }
}
export const r0ActionProvider = (options) => new R0ActionProvider(options);
