import { AgentKit, type EvmWalletProvider } from '@coinbase/agentkit';
import { r0ActionProvider } from '@r0computer/agentkit';
export const kit = (walletProvider: EvmWalletProvider) => AgentKit.from({ walletProvider, actionProviders: [r0ActionProvider({ onReceipt: (r) => { r.receiptHash; } })] });
// @ts-expect-error a wrong option is refused
r0ActionProvider({ fre: true });
