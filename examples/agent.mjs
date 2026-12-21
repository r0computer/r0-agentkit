// An agent with a Base Sepolia test wallet. Its own thinking runs on r0 (paid by the same wallet), and it can use the
// wallet's actions and r0's.
//   npm install @r0computer/agentkit @coinbase/agentkit @r0computer/ai-sdk ai viem
//   node agent.mjs wallet.key ["question"]     a file with the key of a Base Sepolia test wallet that holds test USDC
//   node agent.mjs --free ["question"]         free tier, a new empty wallet
import fs from 'node:fs';
import { AgentKit, ViemWalletProvider, walletActionProvider } from '@coinbase/agentkit';
import { createR0 } from '@r0computer/ai-sdk';
import { r0ActionProvider } from '@r0computer/agentkit';
import { generateText, isStepCount, tool } from 'ai';
import { createWalletClient, http } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

// AgentKit 0.10.4 does not catch a refused report to Coinbase's analytics, and Node.js would end the program for it.
process.on('unhandledRejection', (e) => { if (!/sendAnalyticsEvent/.test(String(e?.stack))) throw e; });

const [how = '--free', question = 'Look up my wallet, then ask another model to explain in two sentences what a test network is.'] = process.argv.slice(2);
const free = how === '--free', key = free ? generatePrivateKey() : fs.readFileSync(how, 'utf8').trim();
const walletProvider = new ViemWalletProvider(createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport: http(process.env.R0_RPC) }));
const more = process.env.R0_API ? { api: process.env.R0_API } : {};

const receipts = [];
const kit = await AgentKit.from({ walletProvider, actionProviders: [
  walletActionProvider(),
  r0ActionProvider({ ...(free ? { free: true } : {}), ...more, onReceipt: (r) => { receipts.push(r.receiptHash); } }),
] });
// Only actions that read: an agent should not get native_transfer without a person in between.
const allowed = /get_wallet_details$|^R0ActionProvider_/;
const tools = Object.fromEntries(kit.getActions().filter((a) => allowed.test(a.name)).map((a) => [a.name, tool({ description: a.description, inputSchema: a.schema, execute: (x) => a.invoke(x) })]));

const r0 = createR0({ ...(free ? { free: true } : { wallet: { address: walletProvider.getAddress(), signTypedData: (m) => walletProvider.signTypedData(m) } }), ...more });
const { text, steps } = await generateText({ model: r0(process.env.R0_MODEL), prompt: question, tools, stopWhen: isStepCount(6) });
console.log(text);
console.log('tools used:', steps.flatMap((s) => s.toolCalls.map((t) => t.toolName)).join(', ') || 'none');
console.log('receipts:', [...steps.map((s) => s.providerMetadata.r0.receipt?.receiptHash), ...receipts].filter(Boolean).join('\n          '));
process.exit(0);
