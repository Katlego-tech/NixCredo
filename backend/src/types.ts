// Typed structs from shared/interface.md §2 (what gets signed), and the relay actions of §4.

export const types = {
  IOU: [
    { name: "iouId", type: "bytes32" }, { name: "merchant", type: "address" },
    { name: "customerRef", type: "bytes32" }, { name: "customerKey", type: "address" },
    { name: "amountCents", type: "uint64" }, { name: "detailsHash", type: "bytes32" },
    { name: "createdAt", type: "uint64" },
  ],
  Acknowledgement: [
    { name: "iouId", type: "bytes32" }, { name: "amountCents", type: "uint64" },
    { name: "ackType", type: "uint8" }, { name: "respondedAt", type: "uint64" },
  ],
  IOURejection: [
    { name: "iouId", type: "bytes32" }, { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  IOUCancellation: [{ name: "iouId", type: "bytes32" }],
  Repayment: [
    { name: "repaymentId", type: "bytes32" }, { name: "iouId", type: "bytes32" },
    { name: "amountCents", type: "uint64" }, { name: "receivedAt", type: "uint64" },
  ],
  RepaymentConfirmation: [
    { name: "repaymentId", type: "bytes32" }, { name: "iouId", type: "bytes32" },
    { name: "amountCents", type: "uint64" }, { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  RepaymentRejection: [
    { name: "repaymentId", type: "bytes32" }, { name: "iouId", type: "bytes32" },
    { name: "ackType", type: "uint8" }, { name: "respondedAt", type: "uint64" },
  ],
  RepaymentCancellation: [
    { name: "repaymentId", type: "bytes32" }, { name: "iouId", type: "bytes32" },
  ],
} as const;

export type PrimaryType = keyof typeof types;

/** Relay action (contract function name) → the typed struct its message must match. */
export const ACTIONS = {
  createIOU: "IOU",
  acknowledgeIOU: "Acknowledgement",
  rejectIOU: "IOURejection",
  cancelIOU: "IOUCancellation",
  proposeRepayment: "Repayment",
  confirmRepayment: "RepaymentConfirmation",
  rejectRepayment: "RepaymentRejection",
  cancelRepayment: "RepaymentCancellation",
} as const satisfies Record<string, PrimaryType>;

export type Action = keyof typeof ACTIONS;

/** A message as it travels in JSON: every uint is a decimal string. */
export type JsonMessage = Record<string, string>;

export const ACK_GATEWAY_ATTESTED = 1;

export const IOU_STATUS = ["None", "Pending", "Active", "Settled", "Rejected", "Cancelled"] as const;
export const REPAYMENT_STATUS = ["None", "Proposed", "Confirmed", "Rejected", "Cancelled"] as const;

export type Hex = `0x${string}`;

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
