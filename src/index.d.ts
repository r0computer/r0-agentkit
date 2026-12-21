import { ActionProvider, type Action, type EvmWalletProvider, type Network } from '@coinbase/agentkit';
import type { R0Options, Receipt } from '@r0computer/sdk';
import { z } from 'zod';
export { R0Error } from '@r0computer/sdk';
export type { Receipt } from '@r0computer/sdk';
/** Options of the r0 client. Without privateKey, credits, tokens or free, the agent's own wallet pays (Base Sepolia only). */
export interface R0ActionProviderOptions extends Omit<R0Options, 'wallet'> { /** Gets every receipt. It holds the conversation: keep it private. */ onReceipt?(receipt: Receipt): void | Promise<void> }
export declare const AskSchema: z.ZodObject<{ prompt: z.ZodString; model: z.ZodOptional<z.ZodNullable<z.ZodString>>; system: z.ZodOptional<z.ZodNullable<z.ZodString>>; max_tokens: z.ZodOptional<z.ZodNullable<z.ZodNumber>> }>;
export declare const ListModelsSchema: z.ZodObject<{}>;
export declare const CheckReceiptSchema: z.ZodObject<{ receipt: z.ZodString }>;
export declare class R0ActionProvider extends ActionProvider<EvmWalletProvider> {
  constructor(options?: R0ActionProviderOptions);
  /** The last 100 receipts, by hash. */
  readonly receipts: Map<string, Receipt>;
  supportsNetwork(network: Network): boolean;
  getActions(walletProvider: EvmWalletProvider): Action[];
}
export declare function r0ActionProvider(options?: R0ActionProviderOptions): R0ActionProvider;
