import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { recoverTypedDataAddress } from "viem";
import { deleteDB } from "idb";
import {
  openBook,
  closeBook,
  merchantAccount,
  saveAgreement,
  saveRepayment,
  listQueue,
} from "./book";
import { types } from "./typedData";
import { signingDomain } from "./config";
import { randomId } from "./money";
import { retryDecision } from "./sync";
vi.stubGlobal("window", { dispatchEvent: vi.fn() });
beforeEach(async () => {
  await closeBook();
  await deleteDB("nixcredo");
});
it("persists a signed record and the same merchant across reloads", async () => {
  const first = await merchantAccount();
  const id = await saveAgreement(randomId(), 50000n, "Groceries");
  const [saved] = await listQueue();
  expect(saved.state).toBe("Saved on this phone");
  await closeBook();
  const [reopened] = await listQueue();
  expect(reopened).toEqual(saved);
  expect((await merchantAccount()).address).toBe(first.address);
  const message = Object.fromEntries(
    types.IOU.map((f) => [
      f.name,
      f.type.startsWith("uint")
        ? BigInt(saved.message[f.name])
        : saved.message[f.name],
    ]),
  );
  expect(
    await recoverTypedDataAddress({
      domain: signingDomain(),
      types,
      primaryType: "IOU",
      message: message as never,
      signature: saved.signature,
    }),
  ).toBe(first.address);
  expect(saved.id).toBe(id);
  expect(JSON.stringify(saved)).not.toContain("Groceries");
});
it("prevents zero, excess and concurrent pending repayments", async () => {
  const iouId = randomId();
  await (
    await openBook()
  ).put("snapshots", {
    iouId,
    amountCents: "50000",
    repaidCents: "20000",
    pendingCents: "10000",
    status: 2,
    checkedAt: Date.now(),
  });
  await expect(saveRepayment(iouId, 0n)).rejects.toThrow();
  await expect(saveRepayment(iouId, 20001n)).rejects.toThrow();
  const results = await Promise.allSettled([
    saveRepayment(iouId, 20000n),
    saveRepayment(iouId, 20000n),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});
it("uses documented retry and refusal rules", async () => {
  await saveAgreement(randomId(), 50000n, "");
  const [record] = await listQueue();
  expect(retryDecision("OVERPAYMENT", record)).toBe(false);
  expect(retryDecision("NOT_FOUND", record)).toBe(true);
  expect(retryDecision("CHAIN_ERROR", { ...record, chainErrors: 3 })).toBe(
    false,
  );
  expect(
    retryDecision("WRONG_STATE", { ...record, action: "proposeRepayment" }, 1),
  ).toBe(true);
  expect(
    retryDecision("WRONG_STATE", { ...record, action: "proposeRepayment" }, 3),
  ).toBe(false);
});
