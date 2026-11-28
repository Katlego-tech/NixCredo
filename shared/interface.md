# NixCredo: frozen interface

Status: frozen at 12:30 SAST on 2026-11-28. Changed 11:05 before the first deploy: owner-only `setGateway` added (access control). Change it only by agreement between Katlego and Kamo, and update `docs/design.md` in the same change.

All amounts are integer rand cents (`R500.00` = `50000`). All times are Unix seconds. All `bytes32` ids are 32 random bytes made on the device (`crypto.getRandomValues`), written as `0x` + 64 hex characters. In JSON, every `uint` is a decimal string (it becomes a `bigint` in viem).

## 1. EIP-712 domain

```ts
const domain = {
  name: "NixCredo",
  version: "1",
  chainId: 43113,              // Avalanche Fuji
  verifyingContract: config.contractAddress,
} as const;
```

The contract inherits OpenZeppelin `EIP712("NixCredo", "1")`, so `eip712Domain()` (ERC-5267) returns the same values.

## 2. Typed structs (what gets signed)

`ackType` is `uint8` in the typed data and in the type strings (Solidity enums are encoded as `uint8`): `1` = GatewayAttested, `2` = CustomerSigned. `0` is invalid.

| Primary type | Signed by | Type string (exact, used for the typehash) |
|---|---|---|
| `IOU` | merchant key | `IOU(bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt)` |
| `Acknowledgement` | gateway key, or customer key | `Acknowledgement(bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)` |
| `IOURejection` | gateway key, or customer key | `IOURejection(bytes32 iouId,uint8 ackType,uint64 respondedAt)` |
| `IOUCancellation` | merchant key | `IOUCancellation(bytes32 iouId)` |
| `Repayment` | merchant key | `Repayment(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint64 receivedAt)` |
| `RepaymentConfirmation` | gateway key, or customer key | `RepaymentConfirmation(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)` |
| `RepaymentRejection` | gateway key, or customer key | `RepaymentRejection(bytes32 repaymentId,bytes32 iouId,uint8 ackType,uint64 respondedAt)` |
| `RepaymentCancellation` | merchant key | `RepaymentCancellation(bytes32 repaymentId,bytes32 iouId)` |

Field meanings:
- `merchant`: the merchant device key's address. The recovered signer must equal it.
- `customerRef`: a random `bytes32` per customer per shop. It is a pseudonym, not a hash of a name or phone number. It must not be zero.
- `customerKey`: the customer's own device key for the `CustomerSigned` path (stretch). `0x0000000000000000000000000000000000000000` today.
- `detailsHash`: `keccak256(salt ‖ itemsJson)` kept on the merchant's phone, or `0x00…00`. The salt and items never leave the phone.
- `createdAt`, `receivedAt`: the merchant device's clock when the record was made (may be hours before relaying).
- `respondedAt`: the gateway's clock when the customer's SMS reply was checked.

viem types object:

```ts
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
```

Replay protection is by unique id plus contract state, not by expiry: an id can be used once, ever (a cancelled or rejected id stays taken). No signed message has an expiry, so records signed offline stay valid until relayed.

## 3. Solidity interface

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface INixCredo {
    // ---------- enums ----------
    enum AckType { None, GatewayAttested, CustomerSigned }
    enum IOUStatus { None, Pending, Active, Settled, Rejected, Cancelled }
    enum RepaymentStatus { None, Proposed, Confirmed, Rejected, Cancelled }

    // ---------- signed messages (calldata) ----------
    struct IOU {
        bytes32 iouId;
        address merchant;
        bytes32 customerRef;
        address customerKey;
        uint64 amountCents;
        bytes32 detailsHash;
        uint64 createdAt;
    }
    struct Acknowledgement {
        bytes32 iouId;
        uint64 amountCents;
        AckType ackType;
        uint64 respondedAt;
    }
    struct IOURejection {
        bytes32 iouId;
        AckType ackType;
        uint64 respondedAt;
    }
    struct IOUCancellation {
        bytes32 iouId;
    }
    struct Repayment {
        bytes32 repaymentId;
        bytes32 iouId;
        uint64 amountCents;
        uint64 receivedAt;
    }
    struct RepaymentConfirmation {
        bytes32 repaymentId;
        bytes32 iouId;
        uint64 amountCents;
        AckType ackType;
        uint64 respondedAt;
    }
    struct RepaymentRejection {
        bytes32 repaymentId;
        bytes32 iouId;
        AckType ackType;
        uint64 respondedAt;
    }
    struct RepaymentCancellation {
        bytes32 repaymentId;
        bytes32 iouId;
    }

    // ---------- stored records (views) ----------
    struct IOURecord {
        address merchant;
        address customerKey;
        bytes32 customerRef;
        bytes32 detailsHash;
        uint64 amountCents;
        uint64 repaidCents;      // sum of Confirmed repayments
        uint64 pendingCents;     // sum of Proposed repayments
        uint64 createdAt;        // merchant device clock (signed)
        uint64 recordedAt;       // block.timestamp of createIOU
        uint64 acknowledgedAt;   // gateway/customer respondedAt (signed); 0 until acknowledged
        uint64 closedAt;         // block.timestamp of Settled/Rejected/Cancelled; 0 while open
        IOUStatus status;
        AckType ackType;         // type of the acknowledgement or rejection
    }
    struct RepaymentRecord {
        bytes32 iouId;
        uint64 amountCents;
        uint64 receivedAt;       // merchant device clock (signed)
        uint64 recordedAt;       // block.timestamp of proposeRepayment
        uint64 respondedAt;      // gateway/customer clock (signed); 0 until answered
        RepaymentStatus status;
        AckType ackType;
    }

    // ---------- events (the verifiable records; every one names its signer) ----------
    event IOUCreated(bytes32 indexed iouId, address indexed merchant, bytes32 indexed customerRef,
        uint64 amountCents, bytes32 detailsHash, uint64 createdAt);
    event IOUAcknowledged(bytes32 indexed iouId, address indexed signer, AckType ackType,
        uint64 amountCents, uint64 respondedAt);
    event IOURejected(bytes32 indexed iouId, address indexed signer, AckType ackType, uint64 respondedAt);
    event IOUCancelled(bytes32 indexed iouId, address indexed merchant);
    event RepaymentProposed(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed merchant,
        uint64 amountCents, uint64 receivedAt);
    event RepaymentConfirmed(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed signer,
        AckType ackType, uint64 amountCents, uint64 outstandingCents, uint64 respondedAt);
    event RepaymentRejected(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed signer,
        AckType ackType, uint64 respondedAt);
    event RepaymentCancelled(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed merchant);
    event IOUSettled(bytes32 indexed iouId, address indexed signer, uint64 totalRepaidCents, uint64 settledAt);
    // IOUSettled.signer = the signer of the final RepaymentConfirmation.
    event GatewayUpdated(address indexed previousGateway, address indexed newGateway);
    // Emitted at deploy (previousGateway = 0) and on every setGateway.

    // ---------- errors ----------
    error ZeroAddress();                                   // gateway = 0 (constructor or setGateway)
    error InvalidSignature();                              // tryRecover failed (bad length, high s, garbage)
    error SignerMismatch(address expected, address recovered);
    error AckTypeNotAllowed(AckType ackType);              // None, or CustomerSigned with customerKey = 0
    error ZeroAmount();
    error ZeroCustomerRef();
    error ZeroId();
    error DuplicateIOU(bytes32 iouId);
    error DuplicateRepayment(bytes32 repaymentId);
    error UnknownIOU(bytes32 iouId);
    error UnknownRepayment(bytes32 repaymentId);
    error WrongIOUStatus(bytes32 iouId, IOUStatus status);
    error WrongRepaymentStatus(bytes32 repaymentId, RepaymentStatus status);
    error IOUMismatch(bytes32 repaymentId, bytes32 iouId);  // message iouId != stored iouId
    error AmountMismatch(uint64 expected, uint64 given);
    error Overpayment(bytes32 iouId, uint64 amountCents, uint64 roomCents);
    error FutureTimestamp(uint64 timestamp);               // > block.timestamp + MAX_CLOCK_SKEW

    // ---------- writes (anyone may submit; msg.sender is never checked) ----------
    function createIOU(IOU calldata iou, bytes calldata merchantSig) external;
    function acknowledgeIOU(Acknowledgement calldata ack, bytes calldata sig) external;
    function rejectIOU(IOURejection calldata rejection, bytes calldata sig) external;
    function cancelIOU(IOUCancellation calldata cancellation, bytes calldata merchantSig) external;
    function proposeRepayment(Repayment calldata repayment, bytes calldata merchantSig) external;
    function confirmRepayment(RepaymentConfirmation calldata confirmation, bytes calldata sig) external;
    function rejectRepayment(RepaymentRejection calldata rejection, bytes calldata sig) external;
    function cancelRepayment(RepaymentCancellation calldata cancellation, bytes calldata merchantSig) external;

    // ---------- access control (owner only; OpenZeppelin Ownable, owner = deployer) ----------
    function setGateway(address newGateway) external;

    // ---------- reads ----------
    function getOutstandingBalance(bytes32 iouId) external view returns (uint64);
    function getIOU(bytes32 iouId) external view returns (IOURecord memory);
    function getRepayment(bytes32 repaymentId) external view returns (RepaymentRecord memory);
    function getRepaymentIds(bytes32 iouId) external view returns (bytes32[] memory);
    function gateway() external view returns (address);
    function MAX_CLOCK_SKEW() external view returns (uint64); // 900 seconds
}
```

Constructor: `constructor(address gateway_)`. The contract inherits OpenZeppelin `Ownable`; the owner is the deployer. The owner can do exactly one thing: `setGateway(newGateway)` (refuses zero with `ZeroAddress`, others get `OwnableUnauthorizedAccount(caller)`), for replacing a leaked gateway key. The owner cannot create, change or delete any record; `owner()`, `transferOwnership` and `renounceOwnership` come from `Ownable`. No upgrade, no `payable` function, no token.

### Rules per function

"Customer-side signer" means: if `ackType == GatewayAttested`, the signer must be `gateway`; if `ackType == CustomerSigned`, `iou.customerKey` must be non-zero and the signer must be `iou.customerKey`; anything else is `AckTypeNotAllowed`.

| Function | Signer checked | Requires | Effect |
|---|---|---|---|
| `createIOU` | `iou.merchant` | ids/ref non-zero, amount > 0, id unused, `createdAt` not in future | Pending; emits `IOUCreated` |
| `acknowledgeIOU` | customer-side | IOU Pending, `ack.amountCents == amountCents`, `respondedAt` not in future | Active, `acknowledgedAt = respondedAt`; emits `IOUAcknowledged` |
| `rejectIOU` | customer-side | IOU Pending | Rejected, `closedAt`; emits `IOURejected` |
| `cancelIOU` | stored `merchant` | IOU Pending | Cancelled, `closedAt`; emits `IOUCancelled` |
| `proposeRepayment` | stored `merchant` | IOU Active, amount > 0, id unused, `repaid + pending + amount <= amountCents`, `receivedAt` not in future | Proposed, `pending += amount`; emits `RepaymentProposed` |
| `confirmRepayment` | customer-side | repayment Proposed, iouId and amount match, IOU Active | Confirmed, `pending -= a`, `repaid += a`; emits `RepaymentConfirmed`; if `repaid == amountCents` → Settled, `closedAt`, emits `IOUSettled` |
| `rejectRepayment` | customer-side | repayment Proposed, iouId matches | Rejected, `pending -= a`; emits `RepaymentRejected` |
| `cancelRepayment` | stored `merchant` | repayment Proposed, iouId matches | Cancelled, `pending -= a`; emits `RepaymentCancelled` |
| `setGateway` | `msg.sender == owner()` | new gateway non-zero | `gateway = newGateway`; emits `GatewayUpdated`. Later gateway-attested messages must be signed by the new key; existing records are unchanged |

`getOutstandingBalance`: `amountCents - repaidCents` for Pending and Active; `0` for Settled, Rejected, Cancelled; reverts `UnknownIOU` for an unknown id. Invariant: `repaidCents + pendingCents <= amountCents` always.

Check order inside each write: decode and basic checks, then status checks, then signature recovery (OZ `ECDSA.tryRecover` on `_hashTypedDataV4(structHash)`), then writes, then event.

## 4. Relayer API

Base URL: `config.backendUrl` (default `http://localhost:8787`). JSON in and out. CORS open for the demo.

### `GET /health`

```json
{ "ok": true, "chainId": 43113, "contractAddress": "0x…", "relayerFunded": true }
```

### `POST /relay`

Request:

```json
{
  "action": "createIOU",
  "message": {
    "iouId": "0x9f…",
    "merchant": "0xA1…",
    "customerRef": "0x4c…",
    "customerKey": "0x0000000000000000000000000000000000000000",
    "amountCents": "50000",
    "detailsHash": "0x0000000000000000000000000000000000000000000000000000000000000000",
    "createdAt": "1795860000"
  },
  "signature": "0x…(65 bytes)"
}
```

`action` is one of: `createIOU`, `acknowledgeIOU`, `rejectIOU`, `cancelIOU`, `proposeRepayment`, `confirmRepayment`, `rejectRepayment`, `cancelRepayment`. `message` has exactly the fields of the matching typed struct.

The relayer: validates the shape; runs `simulateContract`; if that passes, sends with the relayer key; waits for the receipt (one confirmation); answers.

Success (HTTP 200):

```json
{ "ok": true, "status": "verified", "txHash": "0x…", "blockNumber": "41234567", "explorerUrl": "https://…" }
```

Retry of something already on chain (HTTP 200): when the simulation fails with `DuplicateIOU`/`DuplicateRepayment` and every stored field of the record matches the message (IOU: merchant, customerRef, customerKey, amountCents, detailsHash, createdAt; repayment: iouId, amountCents, receivedAt; hex compared without case), the relayer answers

```json
{ "ok": true, "status": "already_recorded" }
```

Refusal (HTTP 4xx/5xx):

```json
{ "ok": false, "code": "OVERPAYMENT", "message": "Amount is more than what is still owed.", "detail": { "roomCents": "30000" } }
```

| `code` | HTTP | From contract error | Retry? |
|---|---|---|---|
| `INVALID_REQUEST` | 400 | (shape check) | no |
| `BAD_SIGNATURE` | 422 | `InvalidSignature`, `SignerMismatch` | no |
| `ACK_TYPE_NOT_ALLOWED` | 422 | `AckTypeNotAllowed` | no |
| `ZERO_VALUE` | 422 | `ZeroAmount`, `ZeroCustomerRef`, `ZeroId` | no |
| `AMOUNT_MISMATCH` | 422 | `AmountMismatch`, `IOUMismatch` | no |
| `OVERPAYMENT` | 422 | `Overpayment` | no |
| `FUTURE_TIME` | 422 | `FutureTimestamp` | no (fix device clock) |
| `NOT_FOUND` | 404 | `UnknownIOU`, `UnknownRepayment` | yes, later (the parent record may still be queued) |
| `DUPLICATE_ID` | 409 | `DuplicateIOU`, `DuplicateRepayment` with different content | no |
| `WRONG_STATE` | 409 | `WrongIOUStatus`, `WrongRepaymentStatus` | `proposeRepayment` on a Pending IOU: yes, later; otherwise no |
| `RELAYER_UNAVAILABLE` | 503 | (relayer has no test funds, or RPC down) | yes |
| `CHAIN_ERROR` | 502 | (anything else) | yes, up to 3 times |

## 5. Gateway (SMS simulator) API

Same service and base URL. Everything is simulated: phones are `sim-1`, `sim-2`, … labelled "Phone A (synthetic)", "Phone B (synthetic)". No real phone numbers are accepted or stored. State is in memory, saved to `backend/data/gateway.json`.

| Route | Called by | Request | Response |
|---|---|---|---|
| `GET /gateway/phones` | merchant app, simulator | — | `{ "phones": [{ "phoneId": "sim-1", "label": "Phone A (synthetic)" }] }` |
| `POST /gateway/customers` | merchant app | `{ "customerRef": "0x…", "phoneId": "sim-1" }` | `{ "ok": true }`; sends the welcome SMS |
| `POST /gateway/iou-requests` | merchant app, after `/relay createIOU` succeeded | `{ "iouId": "0x…" }` | `{ "ok": true, "refCode": "SC1042" }`; sends the IOU SMS |
| `POST /gateway/repayment-requests` | merchant app, after `/relay proposeRepayment` succeeded | `{ "repaymentId": "0x…" }` | `{ "ok": true, "refCode": "8214" }`; sends the repayment SMS |
| `GET /gateway/requests?id=0x…` | merchant app (poll every 3 s) | iouId or repaymentId | `{ "refCode": "SC1042", "kind": "iou", "state": "sms_sent", "updatedAt": 1795860300 }` |
| `GET /gateway/inbox/:phoneId` | simulator (poll every 2 s) | — | `{ "messages": [{ "id": "m7", "direction": "in", "body": "…", "at": 1795860300 }] }` |
| `POST /gateway/sms/inbound` | simulator "Send" button | `{ "phoneId": "sim-1", "body": "ACCEPT SC1042 4821" }` | `{ "ok": true, "reply": "Thank you. IOU SC1042 for R500.00 is recorded." }` |

Request `state` values: `sms_sent`, `accepted`, `rejected`, `recorded` (the signed reply is on chain), `locked` (3 wrong PINs), `failed` (relay refused; `code` field added).

The gateway reads amounts from the chain (`getIOU`, `getRepayment`), not from the merchant app, so the SMS always shows what is on record.

### SMS texts and replies

| Step | SMS sent to the phone | Accepted replies (case-insensitive, extra spaces ignored) |
|---|---|---|
| Welcome | `NixCredo: <shop label> added you as a credit customer. Reply PIN followed by 4 digits to set your PIN, e.g. PIN 4821.` | `PIN dddd` (only if no PIN set yet) |
| IOU | `NixCredo: <shop label> records R500.00 on credit, ref SC1042. Reply ACCEPT SC1042 <PIN> or REJECT SC1042 <PIN>.` | `ACCEPT SCdddd dddd`, `REJECT SCdddd dddd` |
| Repayment | `NixCredo: <shop label> says you paid R200.00 cash on SC1042, ref 8214. Still owed after this: R300.00. Reply YES 8214 <PIN> or NO 8214 <PIN>.` | `YES dddd dddd`, `NO dddd dddd` |
| Settled | `NixCredo: SC1042 is paid in full and closed.` | — |

Shop label comes from the merchant app at `POST /gateway/customers` time as an optional `shopLabel` field (synthetic name, e.g. "Mma Dineo's Spaza (synthetic)"); default "Your shop".

### Reference codes

- IOU codes: `SC` + 4 digits, `SC1000`–`SC9999`. Repayment codes: 4 digits, `1000`–`9999`. Chosen at random by the gateway; unique among requests that are not yet `recorded`.
- The code is off-chain only. The gateway keeps `refCode → { kind, id, customerRef }`.

### PIN check

1. The inbound `phoneId` must be the phone linked to the request's `customerRef`. Otherwise reply `This reference is not for this phone.` (no attempt counted).
2. PIN stored as `scrypt(pin, randomSalt)`; compared with `timingSafeEqual`.
3. 3 wrong PINs on one record (an IOU or repayment id), counted across every re-sent code → `locked` for good; reply `Too many wrong PINs. Ask the shop to record it again.` Re-sending a locked record returns 409 `WRONG_STATE`; the merchant cancels it and records it again under a new id. 6 wrong PINs across all of a customer's records disable that customer's PIN until the shop adds the customer again.
4. A correct reply is used once; replies to a code already answered get `This reference is already answered.`

### What the gateway signs

With the gateway key (distinct from the relayer key; its address is `config.gatewayAddress` and the contract's `gateway()`), `ackType = 1`, `respondedAt` = gateway clock when the PIN was checked:

| Reply | Typed message signed | Then |
|---|---|---|
| `ACCEPT` | `Acknowledgement { iouId, amountCents (from chain), 1, respondedAt }` | relays `acknowledgeIOU` |
| `REJECT` | `IOURejection { iouId, 1, respondedAt }` | relays `rejectIOU` |
| `YES` | `RepaymentConfirmation { repaymentId, iouId, amountCents (from chain), 1, respondedAt }` | relays `confirmRepayment` |
| `NO` | `RepaymentRejection { repaymentId, iouId, 1, respondedAt }` | relays `rejectRepayment` |

The gateway appends each signed message and its signature to `backend/data/attestations.jsonl` (its audit log).

## 6. `shared/config.json`

Public values only. Keys live in `backend/.env` (`RELAYER_PRIVATE_KEY`, `GATEWAY_PRIVATE_KEY`) and are never committed.

```json
{
  "chainId": 43113,
  "chainName": "Avalanche Fuji",
  "rpcUrl": "https://api.avax-test.network/ext/bc/C/rpc",
  "explorerTxUrl": "https://explorer-test.avax.network/tx/",
  "contractAddress": "0x0000000000000000000000000000000000000000",
  "gatewayAddress": "0x0000000000000000000000000000000000000000",
  "relayerAddress": "0x0000000000000000000000000000000000000000",
  "deployBlock": 0,
  "backendUrl": "http://localhost:8787",
  "eip712": { "name": "NixCredo", "version": "1" },
  "maxClockSkewSeconds": 900
}
```

The deploy script writes `contractAddress`, `gatewayAddress`, `relayerAddress` and `deployBlock`. The ABI is exported to `shared/abi/NixCredo.json` by the deploy script.

## 7. UI states and words

Record states shown in the merchant app (one per IOU and per repayment):

| UI state | Meaning |
|---|---|
| `Saved on this phone` | signed and stored on the device, not yet sent |
| `Sent` | the relayer has it; waiting for Avalanche to record it |
| `Waiting for customer` | on record; SMS sent; no reply yet |
| `Verified on Avalanche` | the customer's acceptance or confirmation is on record |
| `Failed` | refused; show the plain reason (e.g. "More than what is still owed") |

Secondary labels allowed: `Paid in full` (IOU Settled), `Declined by customer` (Rejected), `Cancelled`, `Offline` (badge).

Banned on the merchant screens and the SMS simulator (case-insensitive, also as part of a word): `wallet`, `gas`, `AVAX`, `address`, `hash`, `transaction`, `block`. Also avoid: `token`, `crypto`, `private key`, `seed`, and any string starting `0x`. The receipt/verify page may show technical details only inside a collapsed "Technical details" section. The simulator is always titled `SMS simulator`.

Money is always shown as rand with two decimals: `R500.00`. Convert with integer maths only (`cents / 100n`, `cents % 100n`).
