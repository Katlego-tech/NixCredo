import { createPublicClient, http, type Abi, type Hex } from "viem";
import { avalancheFuji } from "viem/chains";
import sharedAbi from "../../shared/abi/NixCredo.json";
import { config } from "./config";
import { openBook, type Snapshot } from "./book";
export const abi = sharedAbi as Abi;
export const chain = createPublicClient({
  chain: avalancheFuji,
  transport: http(config.rpcUrl, { timeout: 10000, retryCount: 1 }),
});
export interface IOURecord {
  merchant: Hex;
  customerKey: Hex;
  customerRef: Hex;
  detailsHash: Hex;
  amountCents: bigint;
  repaidCents: bigint;
  pendingCents: bigint;
  createdAt: bigint;
  recordedAt: bigint;
  acknowledgedAt: bigint;
  closedAt: bigint;
  status: number;
  ackType: number;
}
export interface RepaymentRecord {
  iouId: Hex;
  amountCents: bigint;
  receivedAt: bigint;
  recordedAt: bigint;
  respondedAt: bigint;
  status: number;
  ackType: number;
}
export async function readIOU(iouId: Hex) {
  if (!config.contractAddress)
    throw Error("Verification is not available yet.");
  const record = (await chain.readContract({
    address: config.contractAddress,
    abi,
    functionName: "getIOU",
    args: [iouId],
  })) as IOURecord;
  if (!record.status) throw Error("Agreement not found.");
  return record;
}
export async function readRepayment(repaymentId: Hex) {
  if (!config.contractAddress)
    throw Error("Verification is not available yet.");
  return chain.readContract({
    address: config.contractAddress,
    abi,
    functionName: "getRepayment",
    args: [repaymentId],
  }) as Promise<RepaymentRecord>;
}
export async function refreshSnapshot(iouId: Hex) {
  const record = await readIOU(iouId);
  const repaymentIds = (await chain.readContract({
    address: config.contractAddress!,
    abi,
    functionName: "getRepaymentIds",
    args: [iouId],
  })) as Hex[];
  const repayments = await Promise.all(
    repaymentIds.map(async (repaymentId) => {
      const payment = await readRepayment(repaymentId);
      return {
        repaymentId,
        amountCents: String(payment.amountCents),
        receivedAt: String(payment.receivedAt),
        respondedAt: String(payment.respondedAt),
        status: Number(payment.status),
      };
    }),
  );
  const snapshot: Snapshot = {
    repayments,
    iouId,
    amountCents: String(record.amountCents),
    repaidCents: String(record.repaidCents),
    pendingCents: String(record.pendingCents),
    status: Number(record.status),
    checkedAt: Date.now(),
  };
  await (await openBook()).put("snapshots", snapshot);
  return snapshot;
}
