# @r0computer/agentkit

An action provider for Coinbase AgentKit. Your agent can ask open models that run in verified hardware and pay from its
own wallet with x402. Before a prompt leaves your process, the hardware report of the model's enclave and r0's public
key log are checked, and the prompt is encrypted to that enclave. If a check fails, nothing is sent. Every answer has a
signed receipt.

Status: test network. It pays with test USDC on Base Sepolia, which has no value, and refuses any other network.

## Install

```sh
npm install @r0computer/agentkit @coinbase/agentkit
```

Node.js 22 or newer.

## Use

```js
import { AgentKit } from '@coinbase/agentkit';
import { r0ActionProvider } from '@r0computer/agentkit';

// AgentKit 0.10.4 does not catch a refused report to Coinbase's analytics, and Node.js would end the program for it
// (seen at start, when the wallet provider is made). Keep this line until AgentKit fixes it.
process.on('unhandledRejection', (e) => { if (!/sendAnalyticsEvent/.test(String(e?.stack))) throw e; });

const kit = await AgentKit.from({
  walletProvider,                                  // on base-sepolia, with test USDC
  actionProviders: [r0ActionProvider()],
});
```

| Action | What it does |
|---|---|
| `R0ActionProvider_ask` | `prompt`, and if wanted `model`, `system`, `max_tokens`. Returns JSON: `answer`, `model`, `enclave` (the state of the check), `provider`, `receipt` (its hash), and a `note` when the answer was cut off. `max_tokens` counts the model's hidden reasoning too: leave it out, or give 1000 or more. |
| `R0ActionProvider_list_models` | The models r0 offers, with price in credits. Free. |
| `R0ActionProvider_check_receipt` | `receipt`: the hash that `ask` returned. Checks that answer's receipt: signatures, conversation, and the record on Base (Base Sepolia for receipts anchored until 2026-12-21). Only answers this program got since it started (the last 100). Free. |

Errors come back as `{ "error": ... }`, so the agent can read them. Wrong arguments get one sentence that names the right
ones, for example `Wrong arguments, nothing was done: receipt is missing (The receipt hash that ask returned); hash is not
read here; the arguments are: receipt.`

## Paying

By default the agent's wallet pays. When credits run out, it signs one USDC authorization for 100 credits (0.10 test
USDC). It signs no other message and sends no transaction. The wallet must be an ordinary account with its own key;
smart contract wallets have not been tried.

**The agent decides when to ask, so it decides when to spend.** Fund the wallet only with what it may use.

Other ways, as options of `r0ActionProvider`: `privateKey` (another test wallet), `credits` (spend existing ones, never
buy), `code` (a credit code from r0, claimed once) or `free: true` (a few requests a day). Unspent credits are kept in `~/.r0/sdk-credits.json`; `creditsFile` moves
it. All options of [@r0computer/sdk](https://www.npmjs.com/package/@r0computer/sdk) except `wallet` work.

## Receipts

`r0ActionProvider({ onReceipt: (receipt) => ... })` gets each full receipt, and `provider.receipts` holds the last 100
by hash. Receipts contain the conversation: keep them private.

## What others see

- r0 and the operator of the model's hardware cannot read prompts or answers.
- The model that drives your agent sees both, because it writes the prompt and reads the answer. To keep those private
  too, run it on r0 as well: the example does that with
  [@r0computer/ai-sdk](https://www.npmjs.com/package/@r0computer/ai-sdk).
- AgentKit itself reports to Coinbase's analytics: that a wallet provider was started, and each call of its built-in
  actions, with the wallet address. The three actions here are built without that report.
  In version 0.10.4 a report that Coinbase's server refuses ends the program; the guard line under Use stops that.

## Example agent

[examples/agent.mjs](https://github.com/r0computer/r0-agentkit/blob/main/examples/agent.mjs): an agent on Base Sepolia
that thinks on r0, reads its wallet and asks a second model.

## Tests

`npm install`, then `node --test --test-force-exit test/*.test.mjs`; with an r0 gateway: `R0_TEST_API=<address>/api`
before it.

Full guide: https://docs.r0.computer/agents.html

## Licence

Apache-2.0
