import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { closeBook, saveAgreement, listQueue } from "./book";
import { randomId } from "./money";
import { syncQueue } from "./sync";
import { request } from "./api";
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  backendAvailable: vi.fn().mockResolvedValue(true),
  request: vi.fn(),
}));
vi.mock("./chain", () => ({
  refreshSnapshot: vi.fn().mockResolvedValue({ status: 1 }),
  readRepayment: vi.fn(),
}));
vi.stubGlobal("window", { dispatchEvent: vi.fn() });
vi.stubGlobal("navigator", { onLine: true });
beforeEach(async () => {
  await closeBook();
  await deleteDB("nixcredo");
  vi.mocked(request).mockReset();
});
it("reuses the exact signed payload on retry and accepts already_recorded", async () => {
  await saveAgreement(randomId(), 50000n, "");
  const [before] = await listQueue();
  vi.mocked(request)
    .mockResolvedValueOnce({ ok: true, status: "already_recorded" })
    .mockResolvedValueOnce({ ok: true, refCode: "SC1042" });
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
  await syncQueue();
  expect(vi.mocked(request)).toHaveBeenCalledTimes(2);
});
