import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import type { Hex } from "viem";
import {
  closeBook,
  openBook,
  saveAgreement,
  saveRepayment,
  listQueue,
  type QueueRecord,
} from "./book";
import { randomId } from "./money";
import { syncQueue, lockedReason } from "./sync";
import { request } from "./api";
import { refreshSnapshot, readRepayment } from "./chain";
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  backendAvailable: vi.fn().mockResolvedValue(true),
  request: vi.fn(),
}));
vi.mock("./chain", () => ({
  refreshSnapshot: vi.fn(),
  readRepayment: vi.fn(),
}));
vi.stubGlobal("window", { dispatchEvent: vi.fn() });
vi.stubGlobal("navigator", { onLine: true });
const snapshot = (iouId: Hex, status: number, repaidCents = "0") => ({
  iouId,
  amountCents: "50000",
  repaidCents,
  pendingCents: "0",
  status,
  checkedAt: Date.now(),
  repayments: [],
});
const relayCalls = () =>
  vi.mocked(request).mock.calls.filter(([path]) => path === "/relay").length;
async function markRelayed(record: QueueRecord, refCode: string) {
  await (
    await openBook()
  ).put("queue", {
    ...record,
    relayed: true,
    refCode,
    state: "Waiting for customer",
  });
}
beforeEach(async () => {
  await closeBook();
  await deleteDB("nixcredo");
  vi.mocked(request).mockReset();
  vi.mocked(readRepayment).mockReset();
  vi.mocked(refreshSnapshot).mockReset();
  vi.mocked(refreshSnapshot).mockImplementation(
    async (iouId) => snapshot(iouId, 1) as never,
  );
});
it("reuses the exact signed payload on retry and accepts already_recorded", async () => {
  await saveAgreement(randomId(), 50000n, "");
  const [before] = await listQueue();
  vi.mocked(request).mockImplementation(async (path) =>
    path === "/relay"
      ? { ok: true, status: "already_recorded" }
      : path === "/gateway/iou-requests"
        ? { ok: true, refCode: "SC1042" }
        : { state: "sms_sent" },
  );
  await syncQueue();
  const [after] = await listQueue();
  expect(after.signature).toBe(before.signature);
  expect(after.message).toEqual(before.message);
  expect(after.relayed).toBe(true);
  expect(after.state).toBe("Waiting for customer");
  expect(vi.mocked(request).mock.calls[0][1]).toEqual({
    action: before.action,
    message: before.message,
    signature: before.signature,
  });
  // The second pass only polls the gateway; nothing is relayed or requested again.
  await syncQueue();
  expect(relayCalls()).toBe(1);
  expect(
    vi
      .mocked(request)
      .mock.calls.filter(([path]) => path.startsWith("/gateway/requests")),
  ).toHaveLength(2);
});
it("keeps a relayed record waiting when the gateway poll fails", async () => {
  await saveAgreement(randomId(), 50000n, "");
  const [record] = await listQueue();
  await markRelayed(record, "SC1042");
  vi.mocked(request).mockRejectedValue(new TypeError("fetch failed"));
  await syncQueue();
  const [after] = await listQueue();
  expect(after.state).toBe("Waiting for customer");
  expect(after.retryAt).toBe(0);
  expect(after.attempts).toBe(0);
});
it("shows the locked reason while the record stays on record", async () => {
  await saveAgreement(randomId(), 50000n, "");
  const [record] = await listQueue();
  await markRelayed(record, "SC1042");
  vi.mocked(request).mockResolvedValue({ state: "locked" });
  await syncQueue();
  const [after] = await listQueue();
  expect(after.state).toBe("Waiting for customer");
  expect(after.reason).toBe(lockedReason);
});
it("verifies the final relayed repayment after the IOU settles", async () => {
  const iouId = await saveAgreement(randomId(), 50000n, "");
  const db = await openBook();
  await db.put("snapshots", snapshot(iouId, 2, "20000"));
  await saveRepayment(iouId, 30000n);
  const records = await listQueue();
  for (const r of records)
    await markRelayed(r, r.action === "createIOU" ? "SC1042" : "8214");
  // The customer replied YES: the IOU is Settled and the repayment Confirmed.
  vi.mocked(refreshSnapshot).mockImplementation(
    async (id) => snapshot(id, 3, "50000") as never,
  );
  vi.mocked(readRepayment).mockResolvedValue({ status: 2 } as never);
  vi.mocked(request).mockResolvedValue({ state: "recorded" });
  await syncQueue();
  const repayment = (await listQueue()).find(
    (r) => r.action === "proposeRepayment",
  )!;
  expect(repayment.state).toBe("Verified on Avalanche");
  expect(repayment.reason).toBeUndefined();
  expect(relayCalls()).toBe(0);
});
it("does not re-read agreements that are already final", async () => {
  const iouId = await saveAgreement(randomId(), 50000n, "");
  const db = await openBook();
  await db.put("snapshots", snapshot(iouId, 3, "50000"));
  const [record] = await listQueue();
  await db.put("queue", { ...record, relayed: true, state: "Paid in full" });
  await syncQueue();
  expect(refreshSnapshot).not.toHaveBeenCalled();
});
