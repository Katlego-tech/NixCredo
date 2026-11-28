import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { outstanding, isOwed, stateFor, reference } from "./MerchantScreens";
import { needsSync } from "./useBook";
import type {
  LocalAgreement,
  QueueRecord,
  RecordState,
  Snapshot,
} from "./book";
const iouId = `0x${"1".repeat(64)}` as Hex;
const agreement: LocalAgreement = {
  iouId,
  customerRef: `0x${"2".repeat(64)}` as Hex,
  amountCents: "50000",
  notes: "",
  salt: `0x${"3".repeat(64)}` as Hex,
  createdAt: "1795860300",
};
const snap = (status: number, repaidCents = "0"): Snapshot => ({
  iouId,
  amountCents: "50000",
  repaidCents,
  pendingCents: "0",
  status,
  checkedAt: 0,
});
const record = (state: RecordState, extra: Partial<QueueRecord> = {}) =>
  ({
    id: iouId,
    iouId,
    action: "createIOU",
    message: {},
    signature: "0x",
    deployment: "",
    state,
    created: 0,
    attempts: 0,
    chainErrors: 0,
    retryAt: 0,
    relayed: false,
    ...extra,
  }) as QueueRecord;
describe("outstanding", () => {
  it("counts only credit the customer accepted on chain", () => {
    expect(outstanding(snap(2))).toBe(50000n);
    expect(outstanding(snap(2, "20000"))).toBe(30000n);
  });
  it("never counts saved, waiting, failed or closed records as owed", () => {
    expect(outstanding(undefined)).toBe(0n);
    for (const status of [1, 3, 4, 5])
      expect(outstanding(snap(status))).toBe(0n);
    expect(isOwed(undefined)).toBe(false);
    expect(isOwed(snap(1))).toBe(false);
    expect(isOwed(snap(2))).toBe(true);
    expect(isOwed(snap(3))).toBe(true);
  });
});
describe("stateFor", () => {
  it("maps chain statuses to the record states", () => {
    expect(stateFor(agreement, [], snap(2))).toBe("Verified on Avalanche");
    expect(stateFor(agreement, [], snap(3))).toBe("Paid in full");
    expect(stateFor(agreement, [], snap(4))).toBe("Declined by customer");
    expect(stateFor(agreement, [], snap(5))).toBe("Cancelled");
  });
  it("falls back to the queue record before acceptance", () => {
    expect(stateFor(agreement, [])).toBe("Saved on this phone");
    expect(stateFor(agreement, [record("Failed")])).toBe("Failed");
    expect(stateFor(agreement, [record("Waiting for customer")], snap(1))).toBe(
      "Waiting for customer",
    );
  });
});
describe("reference", () => {
  it("uses the gateway code and invents none", () => {
    expect(reference(iouId, [])).toBe("Reference pending");
    expect(reference(iouId, [record("Sent", { refCode: "SC1042" })])).toBe(
      "SC1042",
    );
  });
});
describe("needsSync", () => {
  it("counts only records the queue will still act on", () => {
    for (const state of [
      "Saved on this phone",
      "Sent",
      "Waiting for customer",
    ] as RecordState[])
      expect(needsSync(record(state))).toBe(true);
    for (const state of [
      "Failed",
      "Cancelled",
      "Declined by customer",
      "Paid in full",
      "Verified on Avalanche",
    ] as RecordState[])
      expect(needsSync(record(state))).toBe(false);
  });
});
