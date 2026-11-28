import { describe, it, expect } from "vitest";
import { zeroAddress, type Hex } from "viem";
import {
  buildReceipt,
  fetchReceipt,
  fetchTechnicalEvents,
  formatDate,
  isReceiptId,
  iouStatusLabel,
  repaymentStatusLabel,
  type IOURecord,
  type RepaymentRecord,
} from "./receipt";

const iouId = `0x${"ab".repeat(32)}` as Hex;
const r1 = `0x${"01".repeat(32)}` as Hex;
const r2 = `0x${"02".repeat(32)}` as Hex;
const base: IOURecord = {
  merchant: "0x1111111111111111111111111111111111111111",
  customerKey: zeroAddress,
  customerRef: `0x${"cd".repeat(32)}`,
  detailsHash: `0x${"00".repeat(32)}`,
  amountCents: 50000n,
  repaidCents: 0n,
  pendingCents: 0n,
  createdAt: 1795860000n,
  recordedAt: 1795860010n,
  acknowledgedAt: 0n,
  closedAt: 0n,
  status: 1,
  ackType: 0,
};
const rep = (over: Partial<RepaymentRecord>): RepaymentRecord => ({
  iouId,
  amountCents: 20000n,
  receivedAt: 1795861000n,
  recordedAt: 1795861010n,
  respondedAt: 0n,
  status: 1,
  ackType: 0,
  ...over,
});

describe("receipt mapping", () => {
  it("maps a settled credit with two SMS-confirmed repayments", () => {
    const receipt = buildReceipt(
      iouId,
      {
        ...base,
        repaidCents: 50000n,
        acknowledgedAt: 1795860100n,
        closedAt: 1795870000n,
        status: 3,
        ackType: 1,
      },
      [
        // Out of order on purpose: entries are sorted by date.
        {
          id: r2,
          record: rep({
            amountCents: 30000n,
            receivedAt: 1795869000n,
            status: 2,
            ackType: 1,
            respondedAt: 1795869100n,
          }),
        },
        {
          id: r1,
          record: rep({ status: 2, ackType: 1, respondedAt: 1795861100n }),
        },
      ],
    );
    expect(receipt.amount).toBe("R500.00");
    expect(receipt.repaid).toBe("R500.00");
    expect(receipt.outstanding).toBe("R0.00");
    expect(receipt.status).toBe("Paid in full");
    expect(receipt.waiting).toBeNull();
    expect(receipt.entries.map((e) => e.amount)).toEqual([
      "R500.00",
      "R200.00",
      "R300.00",
    ]);
    expect(receipt.entries[0].signatures).toEqual([
      "Signed by the shop",
      "Confirmed by the customer by SMS",
    ]);
    expect(receipt.entries[1].state).toBe("Verified on Avalanche");
    expect(receipt.entries[2].signatures[1]).toBe(
      "Confirmed by the customer by SMS",
    );
    expect(receipt.summary).toBe("Paid back in full over 2 repayments.");
  });

  it("keeps outstanding at the full amount while waiting, and shows money still waiting", () => {
    const receipt = buildReceipt(
      iouId,
      {
        ...base,
        status: 2,
        acknowledgedAt: 1795860100n,
        ackType: 1,
        pendingCents: 20000n,
      },
      [{ id: r1, record: rep({}) }],
    );
    expect(receipt.status).toBe("Active");
    expect(receipt.outstanding).toBe("R500.00");
    expect(receipt.waiting).toBe("R200.00");
    expect(receipt.entries[1].state).toBe("Waiting for customer");
    expect(receipt.entries[1].signatures[1]).toBe(
      "The customer has not replied yet",
    );
  });

  it("shows nothing owed once declined or cancelled", () => {
    const declined = buildReceipt(
      iouId,
      { ...base, status: 4, ackType: 1, closedAt: 1795860200n },
      [],
    );
    expect(declined.status).toBe("Declined by customer");
    expect(declined.outstanding).toBe("R0.00");
    expect(declined.entries[0].signatures[1]).toBe(
      "Declined by the customer by SMS",
    );
    const cancelled = buildReceipt(iouId, { ...base, status: 5 }, []);
    expect(cancelled.status).toBe("Cancelled");
    expect(cancelled.outstanding).toBe("R0.00");
  });

  it("names the customer's own phone for customer-signed answers", () => {
    const receipt = buildReceipt(
      iouId,
      { ...base, status: 2, ackType: 2, acknowledgedAt: 1n },
      [],
    );
    expect(receipt.entries[0].signatures[1]).toBe(
      "Confirmed by the customer on their own phone",
    );
  });

  it("labels every status in the UI words", () => {
    expect([1, 2, 3, 4, 5].map((s) => iouStatusLabel(s).label)).toEqual([
      "Waiting for customer",
      "Active",
      "Paid in full",
      "Declined by customer",
      "Cancelled",
    ]);
    expect([1, 2, 3, 4].map((s) => repaymentStatusLabel(s).label)).toEqual([
      "Waiting for customer",
      "Verified on Avalanche",
      "Declined by customer",
      "Cancelled",
    ]);
  });

  it("formats dates in South African time", () => {
    expect(formatDate(0n)).toBe("");
    expect(formatDate(1795860000n)).toMatch(/2026/);
  });

  it("only accepts full 32 byte ids", () => {
    expect(isReceiptId(iouId)).toBe(true);
    expect(isReceiptId("0x1234")).toBe(false);
    expect(isReceiptId(`0x${"0".repeat(64)}`)).toBe(false);
    expect(isReceiptId(undefined)).toBe(false);
  });

  it("treats a malformed link as not found without reading anything", async () => {
    expect(await fetchReceipt("nope")).toEqual({
      kind: "not-found",
      reason: "malformed",
    });
  });
});

// One-off check against the live Fuji contract: LIVE_FUJI=1 npx vitest run src/receipt.test.ts
describe.runIf(process.env.LIVE_FUJI === "1")("live Fuji receipt", () => {
  const settled =
    "0xa0d88e58bf6870e621bb2fc2a1d82b3388011d728c535b7125d5bdb4414b09f7";
  it("reads the settled demo credit", async () => {
    const result = await fetchReceipt(settled);
    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    const r = result.receipt;
    expect([r.amount, r.repaid, r.outstanding, r.status]).toEqual([
      "R500.00",
      "R500.00",
      "R0.00",
      "Paid in full",
    ]);
    expect(
      r.entries
        .slice(1)
        .map((e) => e.amount)
        .sort(),
    ).toEqual(["R200.00", "R300.00"]);
    console.log(
      JSON.stringify(
        r.entries.map(({ title, amount, date, state, signatures }) => ({
          title,
          amount,
          date,
          state,
          signatures,
        })),
        null,
        1,
      ),
    );
    const events = await fetchTechnicalEvents(r);
    console.log(events.map((e) => e.name).join(", "));
    expect(events.some((e) => e.name === "IOUCreated")).toBe(true);
  }, 120_000);
  it("reports an unknown id as not found", async () => {
    expect(await fetchReceipt(`0x${"12".repeat(32)}`)).toEqual({
      kind: "not-found",
      reason: "unknown",
    });
  }, 30_000);
});
