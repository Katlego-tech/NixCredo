import { config } from "./config";
import { backendAvailable, request, ServiceError, friendlyReason } from "./api";
import { listQueue, openBook, notifyBook, type QueueRecord } from "./book";
import { refreshSnapshot, readRepayment } from "./chain";
import type { Hex } from "viem";
const delays = [5000, 15000, 60000];
// IOU states after which nothing can change on chain: Settled, Rejected, Cancelled.
const finalStatuses = [3, 4, 5];
export const lockedReason =
  "Customer confirmation is locked after too many wrong PINs. Cancel and record it again.";
export function retryDecision(
  code: string,
  record: QueueRecord,
  parentStatus?: number,
) {
  if (code === "CHAIN_ERROR") return record.chainErrors < 3;
  if (code === "WRONG_STATE")
    return record.action === "proposeRepayment" && parentStatus === 1;
  return ["NETWORK", "RELAYER_UNAVAILABLE", "NOT_FOUND"].includes(code);
}
let running = false;
async function processQueue() {
  if (running) return;
  running = true;
  try {
    if (!(await backendAvailable())) return;
    const db = await openBook();
    const refreshed = new Set<string>();
    const refresh = async (iouId: Hex) => {
      const snapshot = await refreshSnapshot(iouId);
      refreshed.add(iouId);
      return snapshot;
    };
    for (const record of await listQueue()) {
      if (
        record.state === "Failed" ||
        record.state === "Cancelled" ||
        record.state === "Declined by customer" ||
        record.state === "Verified on Avalanche" ||
        record.state === "Paid in full" ||
        record.retryAt > Date.now()
      )
        continue;
      if (record.deployment !== config.contractAddress?.toLowerCase()) {
        record.state = "Failed";
        record.reason = "This saved record belongs to a previous setup.";
        await db.put("queue", record);
        continue;
      }
      let parentStatus: number | undefined;
      let confirmationReason: string | undefined;
      try {
        // The parent gate only guards sending. Once relayed, a repayment is
        // judged by its own on-chain status: the final YES settles the IOU.
        if (record.action !== "createIOU" && !record.relayed) {
          const parent = await refresh(record.iouId);
          parentStatus = parent.status;
          if (record.action === "proposeRepayment" && parentStatus === 1)
            continue;
          if (record.action === "proposeRepayment" && parentStatus !== 2)
            throw new ServiceError(
              "WRONG_STATE",
              "This agreement is no longer accepting repayments.",
            );
        }
        if (!record.relayed) {
          record.state = "Sent";
          await db.put("queue", record);
          notifyBook();
          const result = await request<{
            ok: boolean;
            status: string;
            txHash?: `0x${string}`;
          }>("/relay", {
            action: record.action,
            message: record.message,
            signature: record.signature,
          });
          if (
            !result.ok ||
            !["verified", "already_recorded"].includes(result.status)
          )
            throw new ServiceError(
              "NETWORK",
              "The service has not confirmed this request.",
            );
          record.relayed = true;
          record.txHash = result.txHash;
          await db.put("queue", record);
        }
        if (
          record.action === "cancelIOU" ||
          record.action === "cancelRepayment"
        ) {
          record.state = "Cancelled";
          await refresh(record.iouId);
        } else {
          if (!record.refCode) {
            const path =
              record.action === "createIOU"
                ? "/gateway/iou-requests"
                : "/gateway/repayment-requests";
            const result = await request<{ ok: boolean; refCode: string }>(
              path,
              record.action === "createIOU"
                ? { iouId: record.id }
                : { repaymentId: record.id },
            );
            record.refCode = result.refCode;
            record.state = "Waiting for customer";
            await db.put("queue", record);
          }
          const parent = await refresh(record.iouId);
          if (record.action === "createIOU") {
            record.state =
              parent.status === 3
                ? "Paid in full"
                : parent.status === 2
                  ? "Verified on Avalanche"
                  : parent.status === 4
                    ? "Declined by customer"
                    : parent.status === 5
                      ? "Cancelled"
                      : "Waiting for customer";
          } else {
            const payment = await readRepayment(record.id);
            record.state =
              Number(payment.status) === 2
                ? "Verified on Avalanche"
                : Number(payment.status) === 3
                  ? "Declined by customer"
                  : Number(payment.status) === 4
                    ? "Cancelled"
                    : "Waiting for customer";
          }
        }
        confirmationReason = record.reason;
        if (record.state === "Waiting for customer" && record.refCode) {
          try {
            const confirmation = await request<{
              state: string;
              code?: string;
            }>(`/gateway/requests?id=${encodeURIComponent(record.id)}`);
            confirmationReason = undefined;
            if (confirmation.state === "locked")
              confirmationReason = lockedReason;
            else if (confirmation.state === "failed") {
              confirmationReason = friendlyReason(confirmation.code || "");
              record.state = "Failed";
            }
          } catch {
            /* The record is on chain; a missed status poll changes nothing. */
          }
        } else confirmationReason = undefined;
        record.reason = confirmationReason;
        record.retryAt = 0;
        record.attempts = 0;
      } catch (error) {
        const e =
          error instanceof ServiceError
            ? error
            : new ServiceError(
                "NETWORK",
                "Could not refresh the saved record.",
              );
        record.attempts++;
        if (e.code === "CHAIN_ERROR") record.chainErrors++;
        record.reason = e.message;
        if (retryDecision(e.code, record, parentStatus)) {
          record.state = record.relayed
            ? "Waiting for customer"
            : "Saved on this phone";
          record.retryAt =
            Date.now() + delays[Math.min(record.attempts - 1, 2)];
        } else {
          record.state = "Failed";
          record.retryAt = 0;
        }
      }
      await db.put("queue", record);
      notifyBook();
    }
    // An accepted agreement may later settle while its creation record is already final.
    const snapshots = new Map(
      (await db.getAll("snapshots")).map((s) => [s.iouId, s.status]),
    );
    for (const agreement of await db.getAll("agreements")) {
      const status = snapshots.get(agreement.iouId);
      if (
        refreshed.has(agreement.iouId) ||
        status === undefined ||
        finalStatuses.includes(status)
      )
        continue;
      try {
        await refreshSnapshot(agreement.iouId);
      } catch {
        /* Retain the last successful read when disconnected. */
      }
    }
    notifyBook();
  } finally {
    running = false;
  }
}
export async function syncQueue() {
  if (typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request(
      "nixcredo-sync",
      { ifAvailable: true },
      (lock) => (lock ? processQueue() : undefined),
    );
  return processQueue();
}
