// POST /relay (interface §4): shape check → simulateContract → send with the relayer key → wait for the
// receipt → a plain answer. Every send, from the HTTP route and from the gateway, goes through one queue so
// the relayer's nonce never collides.
import { getAddress, type Account, type Chain, type Transport, type WalletClient } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { ContractReader, makeWallet, type Chainish } from "./chain.js";
import { contractRevert, isInsufficientFunds, isRpcUnavailable, type Revert } from "./errors.js";
import { ACTIONS, IOU_STATUS, REPAYMENT_STATUS, types, type Action, type Hex, type JsonMessage } from "./types.js";

export type RelayCode =
  | "INVALID_REQUEST"
  | "BAD_SIGNATURE"
  | "ACK_TYPE_NOT_ALLOWED"
  | "ZERO_VALUE"
  | "AMOUNT_MISMATCH"
  | "OVERPAYMENT"
  | "FUTURE_TIME"
  | "NOT_FOUND"
  | "DUPLICATE_ID"
  | "WRONG_STATE"
  | "RELAYER_UNAVAILABLE"
  | "CHAIN_ERROR";

const HTTP: Record<RelayCode, number> = {
  INVALID_REQUEST: 400,
  BAD_SIGNATURE: 422,
  ACK_TYPE_NOT_ALLOWED: 422,
  ZERO_VALUE: 422,
  AMOUNT_MISMATCH: 422,
  OVERPAYMENT: 422,
  FUTURE_TIME: 422,
  NOT_FOUND: 404,
  DUPLICATE_ID: 409,
  WRONG_STATE: 409,
  RELAYER_UNAVAILABLE: 503,
  CHAIN_ERROR: 502,
};

export type RelayBody =
  | { ok: true; status: "verified"; txHash: Hex; blockNumber: string; explorerUrl: string }
  | { ok: true; status: "already_recorded" }
  | { ok: false; code: RelayCode; message: string; detail?: Record<string, string> };

export interface RelayResult {
  httpStatus: number;
  body: RelayBody;
}

function refusal(code: RelayCode, message: string, detail?: Record<string, string>): RelayResult {
  return { httpStatus: HTTP[code], body: detail ? { ok: false, code, message, detail } : { ok: false, code, message } };
}

// ------------------------------------------------------------------ shape check

const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const UINT_RE = /^(0|[1-9][0-9]*)$/;
const SIG_RE = /^0x([0-9a-fA-F]{2}){1,256}$/;
const UINT64_MAX = 2n ** 64n - 1n;

export type ShapeResult =
  | { ok: true; action: Action; args: readonly [Record<string, unknown>, Hex]; message: JsonMessage }
  | { ok: false; error: string };

/** Checks that `body` is `{ action, message, signature }` with exactly the fields of the action's typed struct. */
export function checkShape(body: unknown): ShapeResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "Body must be a JSON object." };
  const { action, message, signature } = body as Record<string, unknown>;
  if (typeof action !== "string" || !Object.hasOwn(ACTIONS, action)) {
    return { ok: false, error: `"action" must be one of ${Object.keys(ACTIONS).join(", ")}.` };
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return { ok: false, error: '"message" must be an object.' };
  }
  if (typeof signature !== "string" || !SIG_RE.test(signature)) {
    return { ok: false, error: '"signature" must be 0x-prefixed hex.' };
  }
  const fields = types[ACTIONS[action as Action]];
  const msg = message as Record<string, unknown>;
  const allowed = new Set<string>(fields.map((f) => f.name));
  const extra = Object.keys(msg).filter((k) => !allowed.has(k));
  if (extra.length) return { ok: false, error: `"message" has unknown fields: ${extra.join(", ")}.` };

  const args: Record<string, unknown> = {};
  const clean: JsonMessage = {};
  for (const f of fields) {
    const v = msg[f.name];
    if (typeof v !== "string") return { ok: false, error: `"message.${f.name}" is missing or not a string.` };
    switch (f.type) {
      case "bytes32":
        if (!BYTES32_RE.test(v)) return { ok: false, error: `"message.${f.name}" must be 0x and 64 hex characters.` };
        args[f.name] = v.toLowerCase();
        clean[f.name] = v.toLowerCase();
        break;
      case "address":
        if (!ADDRESS_RE.test(v)) return { ok: false, error: `"message.${f.name}" must be 0x and 40 hex characters.` };
        args[f.name] = getAddress(v.toLowerCase());
        clean[f.name] = getAddress(v.toLowerCase());
        break;
      case "uint64": {
        if (!UINT_RE.test(v) || BigInt(v) > UINT64_MAX) {
          return { ok: false, error: `"message.${f.name}" must be a decimal string that fits in 64 bits.` };
        }
        args[f.name] = BigInt(v);
        clean[f.name] = v;
        break;
      }
      case "uint8": {
        // ackType: the contract's AckType enum has values 0..2; anything above cannot be decoded.
        if (!UINT_RE.test(v) || Number(v) > 2) return { ok: false, error: `"message.${f.name}" must be "0", "1" or "2".` };
        args[f.name] = Number(v);
        clean[f.name] = v;
        break;
      }
    }
  }
  return { ok: true, action: action as Action, args: [args, signature.toLowerCase() as Hex], message: clean };
}

// ------------------------------------------------------------------ the relayer

export class Relayer {
  readonly account: PrivateKeyAccount;
  private readonly wallet: WalletClient<Transport, Chain, Account>;
  private readonly reader: ContractReader;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly c: Chainish, relayerKey: Hex) {
    const { account, wallet } = makeWallet(c, relayerKey);
    this.account = account;
    this.wallet = wallet;
    this.reader = new ContractReader(c);
  }

  /** Relayer balance > 0. False when the RPC cannot be reached. */
  async isFunded(): Promise<boolean> {
    try {
      return (await this.c.publicClient.getBalance({ address: this.account.address })) > 0n;
    } catch {
      return false;
    }
  }

  /** Runs `fn` after every earlier queued job has finished (one at a time, in order). */
  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** The whole relay: used by POST /relay and, directly, by the gateway. */
  async relay(body: unknown): Promise<RelayResult> {
    const shape = checkShape(body);
    if (!shape.ok) return refusal("INVALID_REQUEST", shape.error);
    return this.serialize(() => this.send(shape.action, shape.args, shape.message));
  }

  private async send(action: Action, args: readonly [Record<string, unknown>, Hex], message: JsonMessage): Promise<RelayResult> {
    let balance: bigint;
    try {
      balance = await this.c.publicClient.getBalance({ address: this.account.address });
    } catch {
      return refusal("RELAYER_UNAVAILABLE", "The relayer cannot reach the network right now. Try again later.");
    }
    if (balance === 0n) return refusal("RELAYER_UNAVAILABLE", "The relayer has no test funds right now. Try again later.");

    let request;
    try {
      ({ request } = await this.c.publicClient.simulateContract({
        account: this.account,
        address: this.c.config.contractAddress,
        abi: this.c.abi,
        functionName: action,
        args,
      }));
    } catch (e) {
      const revert = contractRevert(e);
      if (revert) return this.mapRevert(action, revert, message);
      if (isRpcUnavailable(e)) return refusal("RELAYER_UNAVAILABLE", "The relayer cannot reach the network right now. Try again later.");
      if (isInsufficientFunds(e)) return refusal("RELAYER_UNAVAILABLE", "The relayer has no test funds right now. Try again later.");
      return refusal("CHAIN_ERROR", "The network refused the request for an unexpected reason. Try again.");
    }

    try {
      const txHash = await this.wallet.writeContract(request);
      const receipt = await this.c.publicClient.waitForTransactionReceipt({ hash: txHash, confirmations: 1, timeout: 90_000 });
      if (receipt.status !== "success") {
        return refusal("CHAIN_ERROR", "The record was sent but the network did not accept it. Try again.");
      }
      return {
        httpStatus: 200,
        body: {
          ok: true,
          status: "verified",
          txHash,
          blockNumber: receipt.blockNumber.toString(),
          explorerUrl: this.c.config.explorerTxUrl + txHash,
        },
      };
    } catch (e) {
      if (isInsufficientFunds(e)) return refusal("RELAYER_UNAVAILABLE", "The relayer has no test funds right now. Try again later.");
      if (isRpcUnavailable(e)) return refusal("RELAYER_UNAVAILABLE", "The relayer cannot reach the network right now. Try again later.");
      return refusal("CHAIN_ERROR", "Sending the record failed. Try again.");
    }
  }

  private async mapRevert(action: Action, revert: Revert, message: JsonMessage): Promise<RelayResult> {
    const a = revert.args;
    switch (revert.errorName) {
      case "InvalidSignature":
      case "SignerMismatch":
        return refusal("BAD_SIGNATURE", "The signature does not match the record.");
      case "AckTypeNotAllowed":
        return refusal("ACK_TYPE_NOT_ALLOWED", "This kind of acknowledgement is not allowed for this record.", {
          ackType: String(a[0]),
        });
      case "ZeroAmount":
      case "ZeroCustomerRef":
      case "ZeroId":
        return refusal("ZERO_VALUE", "An amount, id or customer reference is zero.", { error: revert.errorName });
      case "AmountMismatch":
        return refusal("AMOUNT_MISMATCH", "The amount does not match the record.", {
          expectedCents: String(a[0]),
          givenCents: String(a[1]),
        });
      case "IOUMismatch":
        return refusal("AMOUNT_MISMATCH", "The repayment belongs to a different IOU.");
      case "Overpayment":
        return refusal("OVERPAYMENT", "Amount is more than what is still owed.", { roomCents: String(a[2]) });
      case "FutureTimestamp":
        return refusal("FUTURE_TIME", "The record's time is in the future. Check the phone's clock.", {
          timestamp: String(a[0]),
        });
      case "UnknownIOU":
        return refusal("NOT_FOUND", "The IOU is not on record (yet).");
      case "UnknownRepayment":
        return refusal("NOT_FOUND", "The repayment is not on record (yet).");
      case "WrongIOUStatus":
        return refusal("WRONG_STATE", "The IOU is not in a state that allows this.", {
          status: IOU_STATUS[Number(a[1])] ?? String(a[1]),
        });
      case "WrongRepaymentStatus":
        return refusal("WRONG_STATE", "The repayment is not in a state that allows this.", {
          status: REPAYMENT_STATUS[Number(a[1])] ?? String(a[1]),
        });
      case "DuplicateIOU":
      case "DuplicateRepayment":
        return this.duplicate(action, message);
      default:
        return refusal("CHAIN_ERROR", "The network refused the request for an unexpected reason.", { error: revert.errorName });
    }
  }

  /** A duplicate id with the same content is a retry of something already on record. */
  private async duplicate(action: Action, m: JsonMessage): Promise<RelayResult> {
    const different = refusal("DUPLICATE_ID", "This id is already used by a different record.");
    try {
      if (action === "createIOU") {
        const r = await this.reader.getIOU(m.iouId as Hex);
        // Every persisted field of the signed IOU must match; hex compared without case.
        const same =
          r !== null &&
          r.merchant.toLowerCase() === m.merchant!.toLowerCase() &&
          r.customerRef.toLowerCase() === m.customerRef!.toLowerCase() &&
          r.customerKey.toLowerCase() === m.customerKey!.toLowerCase() &&
          r.amountCents === BigInt(m.amountCents!) &&
          r.detailsHash.toLowerCase() === m.detailsHash!.toLowerCase() &&
          r.createdAt === BigInt(m.createdAt!);
        if (same) {
          return { httpStatus: 200, body: { ok: true, status: "already_recorded" } };
        }
        return different;
      }
      if (action === "proposeRepayment") {
        const p = await this.reader.getRepayment(m.repaymentId as Hex);
        const same =
          p !== null &&
          p.iouId.toLowerCase() === m.iouId!.toLowerCase() &&
          p.amountCents === BigInt(m.amountCents!) &&
          p.receivedAt === BigInt(m.receivedAt!);
        if (same) {
          return { httpStatus: 200, body: { ok: true, status: "already_recorded" } };
        }
        return different;
      }
      return different;
    } catch (e) {
      if (isRpcUnavailable(e)) return refusal("RELAYER_UNAVAILABLE", "The relayer cannot reach the network right now. Try again later.");
      return refusal("CHAIN_ERROR", "Could not read the stored record. Try again.");
    }
  }
}
