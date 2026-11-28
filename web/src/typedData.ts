export const types = {
  IOU: [
    { name: "iouId", type: "bytes32" },
    { name: "merchant", type: "address" },
    { name: "customerRef", type: "bytes32" },
    { name: "customerKey", type: "address" },
    { name: "amountCents", type: "uint64" },
    { name: "detailsHash", type: "bytes32" },
    { name: "createdAt", type: "uint64" },
  ],
  Acknowledgement: [
    { name: "iouId", type: "bytes32" },
    { name: "amountCents", type: "uint64" },
    { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  IOURejection: [
    { name: "iouId", type: "bytes32" },
    { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  IOUCancellation: [{ name: "iouId", type: "bytes32" }],
  Repayment: [
    { name: "repaymentId", type: "bytes32" },
    { name: "iouId", type: "bytes32" },
    { name: "amountCents", type: "uint64" },
    { name: "receivedAt", type: "uint64" },
  ],
  RepaymentConfirmation: [
    { name: "repaymentId", type: "bytes32" },
    { name: "iouId", type: "bytes32" },
    { name: "amountCents", type: "uint64" },
    { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  RepaymentRejection: [
    { name: "repaymentId", type: "bytes32" },
    { name: "iouId", type: "bytes32" },
    { name: "ackType", type: "uint8" },
    { name: "respondedAt", type: "uint64" },
  ],
  RepaymentCancellation: [
    { name: "repaymentId", type: "bytes32" },
    { name: "iouId", type: "bytes32" },
  ],
} as const;
