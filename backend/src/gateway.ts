// The SMS-simulator gateway (interface §5): simulated phones, customer links, PINs, the IOU and repayment
// SMS, inbound replies, signing with the gateway key and relaying through the Relayer (same code path as
// POST /relay). Amounts always come from the chain. State is in memory and saved to <dataDir>/gateway.json;
// every signed message is appended to <dataDir>/attestations.jsonl.
import { randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { ContractReader, type Chainish } from "./chain.js";
import { formatRand } from "./money.js";
import type { Relayer, RelayResult } from "./relay.js";
import { ACK_GATEWAY_ATTESTED, types, type Action, type Hex, type JsonMessage, type PrimaryType } from "./types.js";

export const PHONES = [
  { phoneId: "sim-1", label: "Phone A (synthetic)" },
  { phoneId: "sim-2", label: "Phone B (synthetic)" },
] as const;

const PHONE_IDS = new Set<string>(PHONES.map((p) => p.phoneId));
/** Wrong PINs allowed per record (iouId or repaymentId), ever, across every reissued code. */
const MAX_PIN_ATTEMPTS = 3;
/** Wrong PINs allowed per customer across all records; then the PIN is disabled until the shop adds them again. */
const MAX_CUSTOMER_WRONG_PINS = 6;
const LOCKED_RECORD_REPLY = "Too many wrong PINs. Ask the shop to record it again.";
const LOCKED_CUSTOMER_REPLY = "Too many wrong PINs. Ask the shop to add you again.";
const DEFAULT_SHOP_LABEL = "Your shop";
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const ZERO32 = `0x${"0".repeat(64)}`;
// Interface §7: never shown on the simulator (also as part of a word).
const BANNED = /wallet|gas|avax|address|hash|transaction|block|token|crypto|private key|seed|0x/i;

export type RequestState = "sms_sent" | "accepted" | "rejected" | "recorded" | "locked" | "failed";
type Kind = "iou" | "repayment";

interface PinHash {
  salt: string; // hex
  hash: string; // hex
}

interface Customer {
  phoneId: string;
  shopLabel: string;
  pin: PinHash | null;
  wrongPins?: number; // across all records; absent = 0
}

interface GatewayRequest {
  id: Hex; // iouId or repaymentId
  kind: Kind;
  refCode: string;
  customerRef: Hex;
  iouId: Hex; // the IOU itself, or the repayment's IOU
  phoneId: string; // the phone the SMS went to; only that phone can answer this request
  state: RequestState;
  code?: string; // relay refusal code when state = failed
  answer?: "accept" | "reject";
  attempts: number; // wrong PINs on this record id, carried over when a code is reissued
  updatedAt: number;
}

export interface InboxMessage {
  id: string;
  direction: "in" | "out"; // seen from the phone: "in" = received by the phone, "out" = sent by it
  body: string;
  at: number;
}

interface State {
  version: 1;
  customers: Record<string, Customer>;
  requests: Record<string, GatewayRequest>;
  inboxes: Record<string, InboxMessage[]>;
  nextMessageId: number;
}

export class GatewayError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const RETRYABLE_RELAY_CODES = new Set(["RELAYER_UNAVAILABLE", "CHAIN_ERROR", "NOT_FOUND"]);

function now(): number {
  return Math.floor(Date.now() / 1000);
}

/** Replaces the 4 PIN digits of a PIN, ACCEPT/REJECT or YES/NO command with ****; other texts stay as they are. */
export function maskPin(text: string): string {
  return text
    .replace(/^(\s*PIN\s+)\d{4}(\s*)$/i, "$1****$2")
    .replace(/^(\s*(?:ACCEPT|REJECT)\s+SC\d{4}\s+)\d{4}(\s*)$/i, "$1****$2")
    .replace(/^(\s*(?:YES|NO)\s+\d{4}\s+)\d{4}(\s*)$/i, "$1****$2");
}

function hashPin(pin: string, salt: Buffer): Buffer {
  return scryptSync(pin, salt, 32);
}

export class Gateway {
  readonly account: PrivateKeyAccount;
  private readonly reader: ContractReader;
  private readonly statePath: string;
  private readonly auditPath: string;
  private state: State;
  private lock: Promise<unknown> = Promise.resolve();
  /** SMS to send after the reply to the current inbound message (the Settled notice). */
  private followUps: { phoneId: string; body: string }[] = [];

  constructor(
    private readonly c: Chainish,
    gatewayKey: Hex,
    private readonly relayer: Relayer,
    dataDir: string,
  ) {
    this.account = privateKeyToAccount(gatewayKey);
    this.reader = new ContractReader(c);
    mkdirSync(dataDir, { recursive: true });
    this.statePath = path.join(dataDir, "gateway.json");
    this.auditPath = path.join(dataDir, "attestations.jsonl");
    this.state = existsSync(this.statePath)
      ? (JSON.parse(readFileSync(this.statePath, "utf8")) as State)
      : { version: 1, customers: {}, requests: {}, inboxes: {}, nextMessageId: 1 };
  }

  // ---------------------------------------------------------------- plumbing

  /** One gateway action at a time, so a code can never be answered twice. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private save(): void {
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    renameSync(tmp, this.statePath);
  }

  private deliver(phoneId: string, direction: "in" | "out", body: string): void {
    const box = (this.state.inboxes[phoneId] ??= []);
    box.push({ id: `m${this.state.nextMessageId++}`, direction, body, at: now() });
  }

  private sms(phoneId: string, body: string): void {
    this.deliver(phoneId, "in", body);
  }

  private setState(r: GatewayRequest, state: RequestState, code?: string): void {
    r.state = state;
    if (code) r.code = code;
    else delete r.code;
    r.updatedAt = now();
  }

  private newRefCode(kind: Kind): string {
    const taken = new Set(
      Object.values(this.state.requests)
        .filter((r) => r.kind === kind && r.state !== "recorded")
        .map((r) => r.refCode),
    );
    if (taken.size >= 9000) throw new GatewayError(503, "NO_CODES_LEFT", "All reference codes are in use.");
    for (;;) {
      const code = (kind === "iou" ? "SC" : "") + String(randomInt(1000, 10000));
      if (!taken.has(code)) return code;
    }
  }

  private async signAndRelay(
    primaryType: PrimaryType,
    action: Action,
    message: JsonMessage,
    r: GatewayRequest,
  ): Promise<RelayResult> {
    const typed = Object.fromEntries(
      types[primaryType].map((f) => [f.name, f.type === "uint64" ? BigInt(message[f.name]!) : f.type === "uint8" ? Number(message[f.name]) : message[f.name]]),
    );
    const signature = await this.account.signTypedData({
      domain: {
        name: this.c.config.eip712.name,
        version: this.c.config.eip712.version,
        chainId: this.c.config.chainId,
        verifyingContract: this.c.config.contractAddress,
      },
      types,
      primaryType,
      message: typed as never,
    });
    appendFileSync(
      this.auditPath,
      JSON.stringify({
        at: now(),
        signer: this.account.address,
        primaryType,
        action,
        message,
        signature,
        refCode: r.refCode,
        customerRef: r.customerRef,
      }) + "\n",
    );
    return this.relayer.relay({ action, message, signature });
  }

  // ---------------------------------------------------------------- routes

  phones(): { phones: { phoneId: string; label: string }[] } {
    return { phones: PHONES.map((p) => ({ ...p })) };
  }

  inbox(phoneId: string): { messages: InboxMessage[] } {
    if (!PHONE_IDS.has(phoneId)) throw new GatewayError(404, "NOT_FOUND", "Unknown phone. Use one of the simulated phones.");
    return { messages: this.state.inboxes[phoneId] ?? [] };
  }

  request(id: string): { refCode: string; kind: Kind; state: RequestState; updatedAt: number; code?: string; answer?: string } {
    const r = BYTES32_RE.test(id) ? this.state.requests[id.toLowerCase()] : undefined;
    if (!r) throw new GatewayError(404, "NOT_FOUND", "No SMS request for this id.");
    return {
      refCode: r.refCode,
      kind: r.kind,
      state: r.state,
      updatedAt: r.updatedAt,
      ...(r.code ? { code: r.code } : {}),
      ...(r.answer ? { answer: r.answer } : {}),
    };
  }

  addCustomer(body: unknown): Promise<{ ok: true }> {
    return this.exclusive(async () => {
      const { customerRef, phoneId, shopLabel } = (body ?? {}) as Record<string, unknown>;
      if (typeof customerRef !== "string" || !BYTES32_RE.test(customerRef) || customerRef === ZERO32) {
        throw new GatewayError(400, "INVALID_REQUEST", '"customerRef" must be 0x and 64 hex characters, not zero.');
      }
      if (typeof phoneId !== "string" || !PHONE_IDS.has(phoneId)) {
        throw new GatewayError(400, "INVALID_REQUEST", `"phoneId" must be one of ${[...PHONE_IDS].join(", ")}. Only simulated phones are accepted.`);
      }
      let label = DEFAULT_SHOP_LABEL;
      if (shopLabel !== undefined) {
        if (typeof shopLabel !== "string" || !/^[\p{L}\p{N} '’.,&()-]{1,60}$/u.test(shopLabel.trim()) || BANNED.test(shopLabel)) {
          throw new GatewayError(400, "INVALID_REQUEST", '"shopLabel" must be 1 to 60 letters, digits, spaces or simple punctuation.');
        }
        label = shopLabel.trim();
      }
      const ref = customerRef.toLowerCase();
      const existing = this.state.customers[ref];
      if (existing && existing.phoneId !== phoneId) {
        // customerRef is public on chain: never move a customer while a request still waits for its phone.
        const open = Object.values(this.state.requests).some(
          (r) => r.customerRef === ref && (r.state === "sms_sent" || r.state === "accepted" || r.state === "rejected"),
        );
        if (open) throw new GatewayError(409, "WRONG_STATE", "This customer has a request waiting for an answer.");
      }
      if (existing && existing.phoneId === phoneId) {
        existing.shopLabel = label;
        if ((existing.wrongPins ?? 0) >= MAX_CUSTOMER_WRONG_PINS) {
          // Added again after the PIN was disabled: the customer sets a new PIN.
          existing.pin = null;
          existing.wrongPins = 0;
        }
        if (!existing.pin) this.sms(phoneId, this.welcomeText(label));
      } else {
        // New link, or the customer moved to another phone: a PIN set on the old phone does not carry over.
        this.state.customers[ref] = { phoneId, shopLabel: label, pin: null };
        this.sms(phoneId, this.welcomeText(label));
      }
      this.save();
      return { ok: true as const };
    });
  }

  private welcomeText(label: string): string {
    return `NixCredo: ${label} added you as a credit customer. Reply PIN followed by 4 digits to set your PIN, e.g. PIN 4821.`;
  }

  private parseId(body: unknown, field: "iouId" | "repaymentId"): Hex {
    const v = ((body ?? {}) as Record<string, unknown>)[field];
    if (typeof v !== "string" || !BYTES32_RE.test(v)) {
      throw new GatewayError(400, "INVALID_REQUEST", `"${field}" must be 0x and 64 hex characters.`);
    }
    return v.toLowerCase() as Hex;
  }

  /**
   * Re-asking for an open request resends the same SMS; after a failed relay a new code is issued (keeping
   * the record's wrong-PIN count). A record with 3 wrong PINs is never reissued: the shop cancels it.
   */
  private reuseOrNew(id: Hex): GatewayRequest | "new" {
    const r = this.state.requests[id];
    if (r && (r.state === "locked" || r.attempts >= MAX_PIN_ATTEMPTS)) {
      throw new GatewayError(409, "WRONG_STATE", "Too many wrong PINs on this record. Cancel it and record it again.");
    }
    if (!r || r.state === "failed") return "new";
    if (r.state === "sms_sent") return r;
    throw new GatewayError(409, "WRONG_STATE", "The customer has already answered this request.");
  }

  iouRequest(body: unknown): Promise<{ ok: true; refCode: string }> {
    return this.exclusive(async () => {
      const iouId = this.parseId(body, "iouId");
      const iou = await this.reader.getIOU(iouId);
      if (!iou) throw new GatewayError(404, "NOT_FOUND", "The IOU is not on record (yet).");
      if (iou.status !== 1) throw new GatewayError(409, "WRONG_STATE", "The IOU is not waiting for the customer.");
      const ref = iou.customerRef.toLowerCase() as Hex;
      const customer = this.state.customers[ref];
      if (!customer) throw new GatewayError(404, "NOT_FOUND", "This customer is not linked to a phone. Add the customer first.");

      let r = this.reuseOrNew(iouId);
      if (r === "new") {
        r = { id: iouId, kind: "iou", refCode: this.newRefCode("iou"), customerRef: ref, iouId, phoneId: customer.phoneId, state: "sms_sent", attempts: this.state.requests[iouId]?.attempts ?? 0, updatedAt: now() };
        this.state.requests[iouId] = r;
      }
      this.sms(
        r.phoneId,
        `NixCredo: ${customer.shopLabel} records ${formatRand(iou.amountCents)} on credit, ref ${r.refCode}. ` +
          `Reply ACCEPT ${r.refCode} <PIN> or REJECT ${r.refCode} <PIN>.`,
      );
      this.save();
      return { ok: true as const, refCode: r.refCode };
    });
  }

  repaymentRequest(body: unknown): Promise<{ ok: true; refCode: string }> {
    return this.exclusive(async () => {
      const repaymentId = this.parseId(body, "repaymentId");
      const p = await this.reader.getRepayment(repaymentId);
      if (!p) throw new GatewayError(404, "NOT_FOUND", "The repayment is not on record (yet).");
      if (p.status !== 1) throw new GatewayError(409, "WRONG_STATE", "The repayment is not waiting for the customer.");
      const iouId = p.iouId.toLowerCase() as Hex;
      const iou = await this.reader.getIOU(iouId);
      if (!iou) throw new GatewayError(404, "NOT_FOUND", "The IOU is not on record.");
      const ref = iou.customerRef.toLowerCase() as Hex;
      const customer = this.state.customers[ref];
      if (!customer) throw new GatewayError(404, "NOT_FOUND", "This customer is not linked to a phone. Add the customer first.");
      const iouReq = this.state.requests[iouId];
      if (!iouReq) throw new GatewayError(404, "NOT_FOUND", "This IOU was not sent to the customer by SMS here.");
      const outstanding = await this.reader.getOutstandingBalance(iouId);
      const after = outstanding > p.amountCents ? outstanding - p.amountCents : 0n;

      let r = this.reuseOrNew(repaymentId);
      if (r === "new") {
        r = { id: repaymentId, kind: "repayment", refCode: this.newRefCode("repayment"), customerRef: ref, iouId, phoneId: customer.phoneId, state: "sms_sent", attempts: this.state.requests[repaymentId]?.attempts ?? 0, updatedAt: now() };
        this.state.requests[repaymentId] = r;
      }
      this.sms(
        r.phoneId,
        `NixCredo: ${customer.shopLabel} says you paid ${formatRand(p.amountCents)} cash on ${iouReq.refCode}, ref ${r.refCode}. ` +
          `Still owed after this: ${formatRand(after)}. Reply YES ${r.refCode} <PIN> or NO ${r.refCode} <PIN>.`,
      );
      this.save();
      return { ok: true as const, refCode: r.refCode };
    });
  }

  inbound(body: unknown): Promise<{ ok: true; reply: string }> {
    return this.exclusive(async () => {
      const { phoneId, body: text } = (body ?? {}) as Record<string, unknown>;
      if (typeof phoneId !== "string" || !PHONE_IDS.has(phoneId)) {
        throw new GatewayError(400, "INVALID_REQUEST", `"phoneId" must be one of ${[...PHONE_IDS].join(", ")}.`);
      }
      if (typeof text !== "string" || text.length === 0 || text.length > 160) {
        throw new GatewayError(400, "INVALID_REQUEST", '"body" must be an SMS text of 1 to 160 characters.');
      }
      // The phone's own message is kept with its PIN masked: the inbox is readable without a login.
      this.deliver(phoneId, "out", maskPin(text));
      const reply = await this.handle(phoneId, text.trim().replace(/\s+/g, " ").toUpperCase());
      this.sms(phoneId, reply);
      for (const f of this.followUps.splice(0)) this.sms(f.phoneId, f.body);
      this.save();
      return { ok: true as const, reply };
    });
  }

  // ---------------------------------------------------------------- inbound replies

  private async handle(phoneId: string, text: string): Promise<string> {
    let m: RegExpExecArray | null;
    if ((m = /^PIN (\d{4})$/.exec(text))) return this.setPin(phoneId, m[1]!);
    if ((m = /^(ACCEPT|REJECT) (SC\d{4}) (\d{4})$/.exec(text))) return this.answer(phoneId, "iou", m[2]!, m[3]!, m[1] === "ACCEPT");
    if ((m = /^(YES|NO) (\d{4}) (\d{4})$/.exec(text))) return this.answer(phoneId, "repayment", m[2]!, m[3]!, m[1] === "YES");
    return "Sorry, we did not understand. Reply ACCEPT or REJECT, or YES or NO, then the ref and your PIN.";
  }

  private setPin(phoneId: string, pin: string): string {
    const waiting = Object.values(this.state.customers).filter((c) => c.phoneId === phoneId && !c.pin);
    if (waiting.length === 0) {
      const linked = Object.values(this.state.customers).some((c) => c.phoneId === phoneId);
      return linked ? "Your PIN is already set." : "This phone is not linked to a shop yet.";
    }
    for (const c of waiting) {
      const salt = randomBytes(16);
      c.pin = { salt: salt.toString("hex"), hash: hashPin(pin, salt).toString("hex") };
    }
    return "Your PIN is set. Keep it secret; you will use it to answer the shop.";
  }

  private pinMatches(c: Customer, pin: string): boolean {
    if (!c.pin) return false;
    const expected = Buffer.from(c.pin.hash, "hex");
    const given = hashPin(pin, Buffer.from(c.pin.salt, "hex"));
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private findByCode(kind: Kind, refCode: string): GatewayRequest | undefined {
    const matches = Object.values(this.state.requests).filter((r) => r.kind === kind && r.refCode === refCode);
    return matches.find((r) => r.state !== "recorded") ?? matches.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }

  private async answer(phoneId: string, kind: Kind, refCode: string, pin: string, yes: boolean): Promise<string> {
    const r = this.findByCode(kind, refCode);
    if (!r) return `We could not find ref ${refCode}. Check the code in the shop's SMS.`;
    const customer = this.state.customers[r.customerRef];
    // Bound to the phone the SMS went to, and that phone must still be the customer's.
    if (!customer || r.phoneId !== phoneId || customer.phoneId !== phoneId) return "This reference is not for this phone.";
    if ((customer.wrongPins ?? 0) >= MAX_CUSTOMER_WRONG_PINS) return LOCKED_CUSTOMER_REPLY;
    if (r.state === "locked" || r.attempts >= MAX_PIN_ATTEMPTS) return LOCKED_RECORD_REPLY;
    const retryableFailure = r.state === "failed" && r.code !== undefined && RETRYABLE_RELAY_CODES.has(r.code);
    if (r.state !== "sms_sent" && !retryableFailure) return "This reference is already answered.";
    if (!customer.pin) return "Set your PIN first: reply PIN followed by 4 digits.";

    if (!this.pinMatches(customer, pin)) {
      r.attempts += 1;
      r.updatedAt = now();
      customer.wrongPins = (customer.wrongPins ?? 0) + 1;
      if (r.attempts >= MAX_PIN_ATTEMPTS) this.setState(r, "locked");
      if (customer.wrongPins >= MAX_CUSTOMER_WRONG_PINS) return LOCKED_CUSTOMER_REPLY;
      if (r.attempts >= MAX_PIN_ATTEMPTS) return LOCKED_RECORD_REPLY;
      const left = Math.min(MAX_PIN_ATTEMPTS - r.attempts, MAX_CUSTOMER_WRONG_PINS - customer.wrongPins);
      return `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`;
    }

    const respondedAt = String(now());
    r.answer = yes ? "accept" : "reject";
    this.setState(r, yes ? "accepted" : "rejected");
    this.save();
    try {
      return kind === "iou" ? await this.answerIOU(r, yes, respondedAt) : await this.answerRepayment(r, yes, respondedAt);
    } catch {
      // A chain read failed (RPC down): the reply can be sent again once the network is back.
      this.followUps.length = 0;
      return this.failed(r, { httpStatus: 503, body: { ok: false, code: "RELAYER_UNAVAILABLE", message: "" } });
    }
  }

  /**
   * After a refused or uncertain relay: is this reply already on chain? A relay that mined but timed out
   * comes back CHAIN_ERROR or RELAYER_UNAVAILABLE, and its retry (or a direct refusal) is WRONG_STATE.
   */
  private async alreadyOnChain(r: GatewayRequest, yes: boolean, result: RelayResult): Promise<boolean> {
    if (result.body.ok || !["WRONG_STATE", "CHAIN_ERROR", "RELAYER_UNAVAILABLE"].includes(result.body.code)) return false;
    try {
      if (r.kind === "iou") {
        const iou = await this.reader.getIOU(r.iouId);
        // Accepted IOUs are Active, or Settled once paid; a rejection leaves it Rejected.
        return iou !== null && (yes ? iou.status === 2 || iou.status === 3 : iou.status === 4);
      }
      const p = await this.reader.getRepayment(r.id);
      return p !== null && p.status === (yes ? 2 : 3); // Confirmed : Rejected
    } catch {
      return false;
    }
  }

  private failed(r: GatewayRequest, result: RelayResult): string {
    const code = result.body.ok ? "CHAIN_ERROR" : result.body.code;
    this.setState(r, "failed", code);
    return RETRYABLE_RELAY_CODES.has(code)
      ? "Sorry, we could not record your reply right now. Please send it again in a few minutes."
      : "Sorry, this reference can no longer be answered. Please ask the shop.";
  }

  private async answerIOU(r: GatewayRequest, accept: boolean, respondedAt: string): Promise<string> {
    const iou = await this.reader.getIOU(r.iouId);
    if (!iou) return this.failed(r, { httpStatus: 404, body: { ok: false, code: "NOT_FOUND", message: "" } });
    const ack = String(ACK_GATEWAY_ATTESTED);
    const result = accept
      ? await this.signAndRelay("Acknowledgement", "acknowledgeIOU", { iouId: r.iouId, amountCents: iou.amountCents.toString(), ackType: ack, respondedAt }, r)
      : await this.signAndRelay("IOURejection", "rejectIOU", { iouId: r.iouId, ackType: ack, respondedAt }, r);
    if (!result.body.ok && !(await this.alreadyOnChain(r, accept, result))) return this.failed(r, result);
    this.setState(r, "recorded");
    return accept
      ? `Thank you. IOU ${r.refCode} for ${formatRand(iou.amountCents)} is recorded.`
      : `IOU ${r.refCode} is declined. Nothing is owed on it.`;
  }

  private async answerRepayment(r: GatewayRequest, yes: boolean, respondedAt: string): Promise<string> {
    const p = await this.reader.getRepayment(r.id);
    if (!p) return this.failed(r, { httpStatus: 404, body: { ok: false, code: "NOT_FOUND", message: "" } });
    const ack = String(ACK_GATEWAY_ATTESTED);
    const result = yes
      ? await this.signAndRelay(
          "RepaymentConfirmation",
          "confirmRepayment",
          { repaymentId: r.id, iouId: r.iouId, amountCents: p.amountCents.toString(), ackType: ack, respondedAt },
          r,
        )
      : await this.signAndRelay("RepaymentRejection", "rejectRepayment", { repaymentId: r.id, iouId: r.iouId, ackType: ack, respondedAt }, r);
    if (!result.body.ok && !(await this.alreadyOnChain(r, yes, result))) return this.failed(r, result);
    this.setState(r, "recorded");
    const iouCode = this.state.requests[r.iouId]?.refCode ?? "";
    if (!yes) return `Payment ${r.refCode} is declined. What you owe on ${iouCode} has not changed.`;

    const recorded = `Thank you. Payment ${r.refCode} of ${formatRand(p.amountCents)} on ${iouCode} is recorded.`;
    try {
      const iou = await this.reader.getIOU(r.iouId);
      const outstanding = await this.reader.getOutstandingBalance(r.iouId);
      if (iou && iou.status === 3) {
        this.followUps.push({ phoneId: r.phoneId, body: `NixCredo: ${iouCode} is paid in full and closed.` });
      }
      return `${recorded} Still owed: ${formatRand(outstanding)}.`;
    } catch {
      // The confirmation is on record; only the follow-up read failed.
      return recorded;
    }
  }
}
