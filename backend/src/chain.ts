// viem clients for the configured chain, and typed reads of the NixCredo contract.
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Abi,
  type Chain,
  type PublicClient,
  type WalletClient,
  type Transport,
  type Account,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Config } from "./config.js";
import { contractRevert } from "./errors.js";
import type { Hex, IOURecord, RepaymentRecord } from "./types.js";

export interface Chainish {
  config: Config;
  abi: Abi;
  chain: Chain;
  publicClient: PublicClient<Transport, Chain>;
}

export function makeChain(config: Config, abi: Abi): Chainish {
  const chain = defineChain({
    id: config.chainId,
    name: config.chainName,
    nativeCurrency: { name: "AVAX", symbol: "AVAX", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
  });
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl, { retryCount: 1, timeout: 20_000 }) });
  return { config, abi, chain, publicClient: publicClient as PublicClient<Transport, Chain> };
}

export function makeWallet(c: Chainish, key: Hex): { account: PrivateKeyAccount; wallet: WalletClient<Transport, Chain, Account> } {
  const account = privateKeyToAccount(key);
  const wallet = createWalletClient({ account, chain: c.chain, transport: http(c.config.rpcUrl, { retryCount: 1, timeout: 20_000 }) });
  return { account, wallet };
}

export class ContractReader {
  constructor(private readonly c: Chainish) {}

  private read<T>(functionName: string, args: readonly unknown[]): Promise<T> {
    return this.c.publicClient.readContract({
      address: this.c.config.contractAddress,
      abi: this.c.abi,
      functionName,
      args,
    }) as Promise<T>;
  }

  /** The stored IOU, or null when the contract answers UnknownIOU. */
  async getIOU(iouId: Hex): Promise<IOURecord | null> {
    try {
      return await this.read<IOURecord>("getIOU", [iouId]);
    } catch (e) {
      if (contractRevert(e)?.errorName === "UnknownIOU") return null;
      throw e;
    }
  }

  /** The stored repayment, or null when the contract answers UnknownRepayment. */
  async getRepayment(repaymentId: Hex): Promise<RepaymentRecord | null> {
    try {
      return await this.read<RepaymentRecord>("getRepayment", [repaymentId]);
    } catch (e) {
      if (contractRevert(e)?.errorName === "UnknownRepayment") return null;
      throw e;
    }
  }

  /** Reverts UnknownIOU for an unknown id. */
  getOutstandingBalance(iouId: Hex): Promise<bigint> {
    return this.read<bigint>("getOutstandingBalance", [iouId]);
  }
}
