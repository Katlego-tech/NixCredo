import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  concat,
  keccak256,
  toHex,
  zeroAddress,
  zeroHash,
  type Hex,
} from "viem";
import { signingDomain } from "./config";
import { types } from "./typedData";
import { randomId } from "./money";
export type RecordState =
  | "Saved on this phone"
  | "Sent"
  | "Waiting for customer"
  | "Verified on Avalanche"
  | "Failed"
  | "Paid in full"
  | "Declined by customer"
  | "Cancelled";
export type Action =
  "createIOU" | "proposeRepayment" | "cancelIOU" | "cancelRepayment";
export interface QueueRecord {
  seq?: number;
  id: Hex;
  iouId: Hex;
  action: Action;
  message: Record<string, string>;
  signature: Hex;
  deployment: string;
  state: RecordState;
  created: number;
  attempts: number;
  chainErrors: number;
  retryAt: number;
  relayed: boolean;
  reason?: string;
  txHash?: Hex;
  refCode?: string;
}
export interface Customer {
  customerRef: Hex;
  nickname: string;
  phoneId: string;
}
export interface LocalAgreement {
  iouId: Hex;
  customerRef: Hex;
  amountCents: string;
  notes: string;
  salt: Hex;
  createdAt: string;
}
export interface StoredRepayment {
  repaymentId: Hex;
  amountCents: string;
  receivedAt: string;
  respondedAt: string;
  status: number;
}
export interface Snapshot {
  repayments?: StoredRepayment[];
  iouId: Hex;
  amountCents: string;
  repaidCents: string;
  pendingCents: string;
  status: number;
  checkedAt: number;
}
interface BookDB extends DBSchema {
  keys: { key: string; value: Hex };
  queue: { key: number; value: QueueRecord; indexes: { id: Hex } };
  customers: { key: Hex; value: Customer };
  agreements: { key: Hex; value: LocalAgreement };
  snapshots: { key: Hex; value: Snapshot };
}
let connection: Promise<IDBPDatabase<BookDB>> | undefined;
export const openBook = () =>
  (connection ??= openDB<BookDB>("nixcredo", 1, {
    upgrade(db) {
      db.createObjectStore("keys");
      const queue = db.createObjectStore("queue", {
        keyPath: "seq",
        autoIncrement: true,
      });
      queue.createIndex("id", "id");
      db.createObjectStore("customers", { keyPath: "customerRef" });
      db.createObjectStore("agreements", { keyPath: "iouId" });
      db.createObjectStore("snapshots", { keyPath: "iouId" });
    },
  }));
export async function closeBook() {
  (await connection)?.close();
  connection = undefined;
}
export function notifyBook() {
  window.dispatchEvent(new Event("book-changed"));
}
export async function merchantAccount() {
  const db = await openBook();
  const candidate = generatePrivateKey();
  const tx = db.transaction("keys", "readwrite");
  let key = await tx.store.get("merchant");
  if (!key) {
    key = candidate;
    await tx.store.put(key, "merchant");
  }
  await tx.done;
  return privateKeyToAccount(key);
}
const primaryTypes = {
  createIOU: "IOU",
  proposeRepayment: "Repayment",
  cancelIOU: "IOUCancellation",
  cancelRepayment: "RepaymentCancellation",
} as const;
export async function signRecord(
  action: Action,
  message: Record<string, string>,
): Promise<QueueRecord> {
  const domain = signingDomain();
  const account = await merchantAccount();
  const primaryType = primaryTypes[action];
  const converted = Object.fromEntries(
    types[primaryType].map((field) => [
      field.name,
      field.type.startsWith("uint")
        ? BigInt(message[field.name])
        : message[field.name],
    ]),
  );
  const signature = await account.signTypedData({
    domain,
    types,
    primaryType,
    message: converted as never,
  });
  return {
    id: (message.repaymentId || message.iouId) as Hex,
    iouId: message.iouId as Hex,
    action,
    message,
    signature,
    deployment: domain.verifyingContract.toLowerCase(),
    state: "Saved on this phone",
    created: Date.now(),
    attempts: 0,
    chainErrors: 0,
    retryAt: 0,
    relayed: false,
  };
}
export async function saveAgreement(
  customerRef: Hex,
  amountCents: bigint,
  notes: string,
) {
  if (amountCents <= 0n || amountCents > 2n ** 64n - 1n)
    throw Error("Enter a valid credit amount.");
  const account = await merchantAccount();
  const iouId = randomId();
  const salt = randomId();
  const createdAt = String(Math.floor(Date.now() / 1000));
  const message = {
    iouId,
    merchant: account.address,
    customerRef,
    customerKey: zeroAddress,
    amountCents: String(amountCents),
    detailsHash: notes
      ? keccak256(concat([salt, toHex(JSON.stringify({ notes }))]))
      : zeroHash,
    createdAt,
  };
  const signed = await signRecord("createIOU", message);
  const db = await openBook();
  const tx = db.transaction(["queue", "agreements"], "readwrite");
  await tx.objectStore("queue").add(signed);
  await tx.objectStore("agreements").put({
    iouId,
    customerRef,
    amountCents: String(amountCents),
    notes,
    salt,
    createdAt,
  });
  await tx.done;
  notifyBook();
  return iouId;
}
export async function saveRepayment(iouId: Hex, amountCents: bigint) {
  const db = await openBook();
  const snapshot = await db.get("snapshots", iouId);
  if (!snapshot || snapshot.status !== 2)
    throw Error("Wait for customer acceptance before recording cash.");
  const signed = await signRecord("proposeRepayment", {
    repaymentId: randomId(),
    iouId,
    amountCents: String(amountCents),
    receivedAt: String(Math.floor(Date.now() / 1000)),
  });
  const tx = db.transaction(["queue", "snapshots"], "readwrite");
  const current = await tx.objectStore("snapshots").get(iouId);
  const queue = await tx.objectStore("queue").getAll();
  const localPending = queue
    .filter(
      (r) =>
        r.iouId === iouId &&
        r.action === "proposeRepayment" &&
        !current?.repayments?.some((p) => p.repaymentId === r.id) &&
        !["Failed", "Declined by customer", "Cancelled"].includes(r.state),
    )
    .reduce((sum, r) => sum + BigInt(r.message.amountCents), 0n);
  if (
    !current ||
    current.status !== 2 ||
    amountCents <= 0n ||
    amountCents >
      BigInt(current.amountCents) -
        BigInt(current.repaidCents) -
        BigInt(current.pendingCents) -
        localPending
  ) {
    tx.abort();
    await tx.done.catch(() => {});
    throw Error("Enter an amount within the available balance.");
  }
  await tx.objectStore("queue").add(signed);
  await tx.done;
  notifyBook();
  return signed.id;
}
export async function saveCancellation(iouId: Hex, repaymentId?: Hex) {
  const signed = await signRecord(
    repaymentId ? "cancelRepayment" : "cancelIOU",
    repaymentId ? { iouId, repaymentId } : { iouId },
  );
  const db = await openBook();
  await db.add("queue", signed);
  notifyBook();
}
export async function listQueue() {
  return (await openBook()).getAll("queue");
}
