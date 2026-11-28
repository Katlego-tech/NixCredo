// Reading viem errors: which contract custom error reverted, and whether the RPC itself failed.
import {
  BaseError,
  ContractFunctionRevertedError,
  HttpRequestError,
  InsufficientFundsError,
  TimeoutError,
  WebSocketRequestError,
} from "viem";

export interface Revert {
  errorName: string;
  args: readonly unknown[];
}

/** The decoded custom error if `e` is a contract revert with known error data, else undefined. */
export function contractRevert(e: unknown): Revert | undefined {
  if (!(e instanceof BaseError)) return undefined;
  const found = e.walk((x) => x instanceof ContractFunctionRevertedError);
  if (!(found instanceof ContractFunctionRevertedError) || !found.data?.errorName) return undefined;
  return { errorName: found.data.errorName, args: found.data.args ?? [] };
}

/** True when the node could not be reached or did not answer (RPC down, timeout). */
export function isRpcUnavailable(e: unknown): boolean {
  if (e instanceof BaseError) {
    return Boolean(
      e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError || x instanceof WebSocketRequestError),
    );
  }
  const msg = e instanceof Error ? e.message : String(e);
  return /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|socket hang up/i.test(msg);
}

export function isInsufficientFunds(e: unknown): boolean {
  return e instanceof BaseError && Boolean(e.walk((x) => x instanceof InsufficientFundsError));
}
