// Receipt page data: reads Avalanche Fuji directly with viem. No backend call.
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  http,
  parseEventLogs,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
} from "viem";
import abiJson from "../../shared/abi/NixCredo.json";
import { config } from "./config";
import { formatRand } from "./money";

export const abi = abiJson as Abi;

// Enum order from shared/interface.md §3.
export const AckType = { None: 0, GatewayAttested: 1, CustomerSigned: 2 };
export const IOUStatus = {
  None: 0,
  Pending: 1,
  Active: 2,
  Settled: 3,
  Rejected: 4,
  Cancelled: 5,
};
export const RepaymentStatus = {
  None: 0,
  Proposed: 1,
  Confirmed: 2,
  Rejected: 3,
  Cancelled: 4,
};

export interface IOURecord {
  merchant: Address;
  customerKey: Address;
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

export type Tone = "ok" | "wait" | "stop";

export interface ReceiptEntry {
  key: string;
  /** Repayment id, or the IOU id for the first entry (technical details only). */
  id: Hex;
  kind: "iou" | "repayment";
  title: string;
  amount: string;
  date: string;
  /** Unix seconds used for ordering. */
  at: bigint;
  state: string;
  tone: Tone;
  /** Plain-words signatures, e.g. "Signed by the shop". */
  signatures: string[];
}

export interface Receipt {
  iouId: Hex;
  amount: string;
  repaid: string;
  outstanding: string;
  waiting: string | null;
  status: string;
  tone: Tone;
  summary: string;
  /** When the record closed (paid in full, declined or cancelled); empty while open. */
  closedDate: string;
  entries: ReceiptEntry[];
  record: IOURecord;
  repayments: { id: Hex; record: RepaymentRecord }[];
}

export type ReceiptResult =
  | { kind: "found"; receipt: Receipt }
  | { kind: "not-found"; reason: "malformed" | "unknown" };

const dateFormat = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatDate(seconds: bigint): string {
  if (seconds <= 0n) return "";
  return dateFormat.format(new Date(Number(seconds) * 1000));
}

export function iouStatusLabel(status: number): { label: string; tone: Tone } {
  switch (status) {
    case IOUStatus.Pending:
      return { label: "Waiting for customer", tone: "wait" };
    case IOUStatus.Active:
      return { label: "Active", tone: "ok" };
    case IOUStatus.Settled:
      return { label: "Paid in full", tone: "ok" };
    case IOUStatus.Rejected:
      return { label: "Declined by customer", tone: "stop" };
    case IOUStatus.Cancelled:
      return { label: "Cancelled", tone: "stop" };
    default:
      return { label: "Not on record", tone: "stop" };
  }
}

export function repaymentStatusLabel(status: number): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case RepaymentStatus.Proposed:
      return { label: "Waiting for customer", tone: "wait" };
    case RepaymentStatus.Confirmed:
      return { label: "Verified on Avalanche", tone: "ok" };
    case RepaymentStatus.Rejected:
      return { label: "Declined by customer", tone: "stop" };
    case RepaymentStatus.Cancelled:
      return { label: "Cancelled", tone: "stop" };
    default:
      return { label: "Not on record", tone: "stop" };
  }
}

function byWhom(ackType: number): string {
  return ackType === AckType.CustomerSigned ? "on their own phone" : "by SMS";
}

/** Who signed what, in plain words. */
function customerLine(verb: "Confirmed" | "Declined", ackType: number): string {
  return `${verb} by the customer ${byWhom(ackType)}`;
}

export function buildReceipt(
  iouId: Hex,
  record: IOURecord,
  repayments: { id: Hex; record: RepaymentRecord }[],
): Receipt {
  const status = iouStatusLabel(record.status);
  const outstanding =
    record.status === IOUStatus.Pending || record.status === IOUStatus.Active
      ? record.amountCents - record.repaidCents
      : 0n;

  const iouSignatures = ["Signed by the shop"];
  if (record.status === IOUStatus.Rejected)
    iouSignatures.push(customerLine("Declined", record.ackType));
  else if (record.status === IOUStatus.Cancelled)
    iouSignatures.push("Cancelled by the shop before the customer replied");
  else if (record.acknowledgedAt > 0n)
    iouSignatures.push(customerLine("Confirmed", record.ackType));
  else iouSignatures.push("The customer has not replied yet");

  const iouEntry: ReceiptEntry = {
    key: iouId,
    id: iouId,
    kind: "iou",
    title: "Credit given",
    amount: formatRand(record.amountCents),
    date: formatDate(record.createdAt),
    at: record.createdAt,
    state:
      record.status === IOUStatus.Pending
        ? "Waiting for customer"
        : record.status === IOUStatus.Rejected
          ? "Declined by customer"
          : record.status === IOUStatus.Cancelled
            ? "Cancelled"
            : "Verified on Avalanche",
    tone:
      record.status === IOUStatus.Pending
        ? "wait"
        : record.status === IOUStatus.Rejected ||
            record.status === IOUStatus.Cancelled
          ? "stop"
          : "ok",
    signatures: iouSignatures,
  };

  const repaymentEntries = repayments
    .map(({ id, record: r }): ReceiptEntry => {
      const s = repaymentStatusLabel(r.status);
      const signatures = ["Recorded by the shop"];
      if (r.status === RepaymentStatus.Confirmed)
        signatures.push(customerLine("Confirmed", r.ackType));
      else if (r.status === RepaymentStatus.Rejected)
        signatures.push(customerLine("Declined", r.ackType));
      else if (r.status === RepaymentStatus.Cancelled)
        signatures.push("Withdrawn by the shop");
      else signatures.push("The customer has not replied yet");
      return {
        key: id,
        id,
        kind: "repayment",
        title: "Cash repaid",
        amount: formatRand(r.amountCents),
        date: formatDate(r.receivedAt),
        at: r.receivedAt,
        state: s.label,
        tone: s.tone,
        signatures,
      };
    })
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const confirmed = repayments.filter(
    (r) => r.record.status === RepaymentStatus.Confirmed,
  ).length;
  const summary =
    record.status === IOUStatus.Settled
      ? `Paid back in full over ${confirmed} ${confirmed === 1 ? "repayment" : "repayments"}.`
      : record.status === IOUStatus.Active
        ? "The customer confirmed this credit. Repayments appear below as they are confirmed."
        : record.status === IOUStatus.Pending
          ? "The shop has recorded this credit. It counts once the customer confirms it by SMS."
          : record.status === IOUStatus.Rejected
            ? "The customer declined this credit. Nothing is owed."
            : "The shop cancelled this credit before the customer replied. Nothing is owed.";

  return {
    iouId,
    amount: formatRand(record.amountCents),
    repaid: formatRand(record.repaidCents),
    outstanding: formatRand(outstanding),
    waiting: record.pendingCents > 0n ? formatRand(record.pendingCents) : null,
    status: status.label,
    tone: status.tone,
    summary,
    closedDate: formatDate(record.closedAt),
    entries: [iouEntry, ...repaymentEntries],
    record,
    repayments,
  };
}

export function isReceiptId(value: string | undefined): value is Hex {
  return (
    !!value && /^0x[0-9a-fA-F]{64}$/.test(value) && !/^0x0{64}$/.test(value)
  );
}

export function receiptClient(cfg = config): PublicClient {
  return createPublicClient({
    transport: http(cfg.rpcUrl, { timeout: 15_000, retryCount: 2 }),
  });
}

function isUnknown(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
  return (
    revert instanceof ContractFunctionRevertedError &&
    (revert.data?.errorName === "UnknownIOU" ||
      revert.data?.errorName === "UnknownRepayment")
  );
}

/** Reads one receipt from the contract. Throws on network or RPC failure. */
export async function fetchReceipt(
  iouId: string | undefined,
  client: PublicClient = receiptClient(),
  contract: Address | null = config.contractAddress,
): Promise<ReceiptResult> {
  if (!isReceiptId(iouId)) return { kind: "not-found", reason: "malformed" };
  if (!contract) throw new Error("No contract configured");
  const id = iouId.toLowerCase() as Hex;
  const read = <T>(functionName: string, arg: Hex) =>
    client.readContract({
      address: contract,
      abi,
      functionName,
      args: [arg],
    }) as Promise<T>;
  let record: IOURecord;
  try {
    record = await read<IOURecord>("getIOU", id);
  } catch (error) {
    if (isUnknown(error)) return { kind: "not-found", reason: "unknown" };
    throw error;
  }
  if (record.status === IOUStatus.None)
    return { kind: "not-found", reason: "unknown" };
  const ids = await read<readonly Hex[]>("getRepaymentIds", id);
  const repayments = await Promise.all(
    ids.map(async (rid) => ({
      id: rid,
      record: await read<RepaymentRecord>("getRepayment", rid),
    })),
  );
  return { kind: "found", receipt: buildReceipt(id, record, repayments) };
}

// ---------- technical details: find the records' entries in the public log ----------

export interface TechnicalEvent {
  name: string;
  txHash: Hex;
  signer: Address | null;
  /** Repayment id when the event belongs to a repayment. */
  repaymentId: Hex | null;
}

/** The public Fuji endpoint answers log queries of at most 100 blocks. */
const LOG_WINDOW = 100n;

async function blockAt(
  client: PublicClient,
  seconds: bigint,
  low: bigint,
  high: bigint,
  cache: Map<bigint, bigint>,
): Promise<bigint> {
  const time = async (n: bigint) => {
    let t = cache.get(n);
    if (t === undefined) {
      t = (await client.getBlock({ blockNumber: n })).timestamp;
      cache.set(n, t);
    }
    return t;
  };
  // First block whose timestamp is >= seconds.
  while (low < high) {
    const mid = (low + high) / 2n;
    if ((await time(mid)) < seconds) low = mid + 1n;
    else high = mid;
  }
  return low;
}

/**
 * Finds the events for this receipt so the technical details can link to the
 * explorer. Anchored on the times stored in the records, because the public
 * endpoint only searches 100 blocks per query.
 */
export async function fetchTechnicalEvents(
  receipt: Receipt,
  client: PublicClient = receiptClient(),
  contract: Address | null = config.contractAddress,
  deployBlock: bigint = config.deployBlock,
): Promise<TechnicalEvent[]> {
  if (!contract) return [];
  const latest = await client.getBlockNumber();
  const anchors = new Set<bigint>();
  const r = receipt.record;
  for (const t of [r.recordedAt, r.acknowledgedAt, r.closedAt])
    if (t > 0n) anchors.add(t);
  for (const p of receipt.repayments)
    for (const t of [p.record.recordedAt, p.record.respondedAt])
      if (t > 0n) anchors.add(t);
  const cache = new Map<bigint, bigint>();
  const starts = new Set<bigint>();
  for (const t of [...anchors].sort((a, b) => (a < b ? -1 : 1))) {
    const b = await blockAt(client, t, deployBlock, latest, cache);
    let from = b > deployBlock + 10n ? b - 10n : deployBlock;
    // Skip windows that are already covered.
    if ([...starts].some((s) => from >= s && from < s + LOG_WINDOW)) continue;
    if (from > latest) from = latest;
    starts.add(from);
  }
  const logs: Log[] = [];
  for (const from of starts) {
    const to =
      from + LOG_WINDOW - 1n > latest ? latest : from + LOG_WINDOW - 1n;
    logs.push(
      ...(await client.getLogs({
        address: contract,
        fromBlock: from,
        toBlock: to,
      })),
    );
  }
  const repaymentIds = new Set(
    receipt.repayments.map((p) => p.id.toLowerCase()),
  );
  const seen = new Set<string>();
  const out: TechnicalEvent[] = [];
  for (const log of parseEventLogs({ abi, logs })) {
    const args = (log.args ?? {}) as Record<string, unknown>;
    const iou =
      typeof args.iouId === "string" ? args.iouId.toLowerCase() : null;
    const rep =
      typeof args.repaymentId === "string"
        ? args.repaymentId.toLowerCase()
        : null;
    if (iou !== receipt.iouId.toLowerCase() && !(rep && repaymentIds.has(rep)))
      continue;
    const key = `${log.transactionHash}:${log.logIndex}`;
    if (seen.has(key) || !log.transactionHash) continue;
    seen.add(key);
    const signer = (args.signer ?? args.merchant ?? null) as Address | null;
    out.push({
      name: log.eventName,
      txHash: log.transactionHash,
      signer: signer && signer !== zeroAddress ? signer : null,
      repaymentId: rep as Hex | null,
    });
  }
  return out;
}
