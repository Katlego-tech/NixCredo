# NixCredo: design

Team1 x OKX Mini Hackathon, Johannesburg, 2026-11-28. Track 3, ShopCredit. Exact field names, signatures and API shapes are in [`shared/interface.md`](../shared/interface.md), which wins if the two disagree.

Finding numbers (F1–F20) refer to the track research in `Avalanche/shopcredit/findings.md`.

## 1. What NixCredo is

NixCredo is a shared credit book for small informal shops whose customers buy on credit until payday or grant day (F1, F2). The shop records an IOU and each cash repayment in an app that works offline; the customer accepts each entry from a basic phone by SMS reply and PIN. Avalanche Fuji keeps the accepted record and enforces the rules: no overpayment, no repayment before acceptance, and the IOU closes by itself at zero.

| User | Has | Does |
|---|---|---|
| Merchant, e.g. "Mma Dineo's Spaza" (synthetic) | a cheap Android phone, patchy data | records credit and cash repayments, sees who owes what |
| Customer, e.g. "Customer T." (synthetic) | a basic phone, no smartphone, no data | accepts or rejects each entry by SMS reply with a PIN |

Today the basic phone is an on-screen **SMS simulator**. No real SMS is sent and no real phone number is used.

## 2. Why a blockchain here

The honest case is narrow (F20). We claim only this:

1. **Neither party can rewrite the record.** Today the record is the shopkeeper's notebook, or a ledger app the shopkeeper alone writes (F4, F15–F18). In NixCredo every entry needs the merchant's signature and the customer's acceptance, and once on Avalanche neither the shop, the customer, nor we (the app vendor) can edit or delete it. It survives us shutting down.
2. **Dates of acknowledgement matter in law.** A debt for goods sold prescribes after three years, and an acknowledgement by the debtor restarts the clock (Prescription Act s14, F10). A part-payment can count as a tacit acknowledgement (F11). NixCredo records a dated acceptance for the IOU and for every part-payment.
3. **Electronic signatures are recognised** where the parties, not a statute, want a signature (ECTA s13(3), Spring Forest v Wilberry, F14). So we say the record is "designed to be usable as evidence", never "legally binding": no court has ruled on this kind of signature (F14).
4. **Interest-free by design.** No interest, fee or penalty field exists, which by our reading keeps an IOU from becoming an incidental credit agreement (NCA s5, F12) and avoids the R0 registration threshold question (F13).
5. **A gentler assurance than holding a grant card.** Some shopkeepers keep customers' SASSA cards as security (F8); a signed acknowledgement is a less harmful alternative.

**What the chain cannot do.** It cannot see cash. It records that the merchant said "I received R200 cash" and that the customer replied "yes". Cash never becomes a token; the contract holds no money.

**Strongest counter-argument** (F20): "A normal database with SMS confirmation does the same, with no keys and no fees." **Answer:** for the shop and customer, yes, mostly. The difference is who can change it. A database belongs to its operator, who can edit or lose it. Here the operator (us, the relayer, the gateway) can only delay or refuse to pass on records; it cannot alter an entry or invent a merchant's IOU, and anyone can check the record from the public receipt page without trusting us. That is a real but modest gain, and we pitch it as such.

## 3. Flows

### 3.1 Set-up (once per customer)
1. Merchant taps "Add customer", picks a nickname (kept on the phone only) and a simulated phone ("Phone A (synthetic)").
2. App makes a random `customerRef` and calls the gateway. Phone A gets: "Reply PIN followed by 4 digits".
3. Customer replies `PIN 4821`. The gateway stores only a salted scrypt of the PIN.

### 3.2 New IOU (R500 groceries)
| Step | Merchant sees | Customer sees | Chain |
|---|---|---|---|
| 1. Merchant enters R500.00, taps Save. App signs `IOU` with the device key. | "Saved on this phone" | — | — |
| 2. When online, app sends to `POST /relay` (`createIOU`). | "Sent" | — | Pending, `IOUCreated` |
| 3. App calls `POST /gateway/iou-requests`. Gateway reads the amount from chain, sends SMS. | "Waiting for customer" | "…R500.00 on credit, ref SC1042. Reply ACCEPT SC1042 <PIN>…" | — |
| 4. Customer replies `ACCEPT SC1042 4821`. Gateway checks phone + PIN, signs `Acknowledgement`, relays. | "Verified on Avalanche" | "Thank you. IOU SC1042 for R500.00 is recorded." | Active, `IOUAcknowledged` |

`REJECT SC1042 <PIN>` instead → "Declined by customer" (Rejected). Before a reply, the merchant may cancel (Cancelled).

### 3.3 Cash repayment (R200, then R300)
1. Customer hands over R200 cash. Merchant taps "Record cash", enters R200.00. App signs `Repayment` → "Saved on this phone".
2. App relays `proposeRepayment` → "Sent"; then `POST /gateway/repayment-requests` → SMS "…you paid R200.00 cash on SC1042, ref 8214. Still owed after this: R300.00. Reply YES 8214 <PIN>…" → "Waiting for customer".
3. `YES 8214 4821` → gateway signs `RepaymentConfirmation`, relays → "Verified on Avalanche". Outstanding R300.00.
4. Same again for R300. On that confirmation the contract sets Settled and emits `IOUSettled`. App shows "Paid in full"; phone gets "SC1042 is paid in full and closed."

`NO 8214 <PIN>` → Rejected; the balance does not change and the merchant sees "Declined by customer". The merchant may also cancel a repayment still waiting for the customer.

### 3.4 Offline
1. Phone has no data (badge "Offline"). Merchant records the IOU and, later, a cash payment. Both are signed at once and stored in IndexedDB: "Saved on this phone".
2. Data returns. The queue sends the IOU first. The repayment waits until the IOU is "Verified on Avalanche" (the contract refuses repayments before acceptance).
3. Because ids are made on the phone and signatures have no expiry, a record signed at 10:00 and sent at 14:00 is still valid, and a retry can never create a second copy.

### 3.5 Anyone checks
`/r/<iouId>` (the receipt page) reads Fuji directly with viem: amount, repaid, outstanding, status, and the dated list of entries with who signed each. No backend involved.

## 4. Trust model

| Who | Can do alone | Cannot do | What forging needs |
|---|---|---|---|
| Merchant | create an IOU (stays Pending, owed by nobody until accepted); propose or cancel repayments; cancel a Pending IOU | make an IOU Active; raise an amount; mark a repayment confirmed | the gateway key (or customer key) |
| Customer | accept or reject via SMS + PIN | create an IOU; record a payment the merchant did not propose | the merchant key |
| Gateway (us, today) | sign an acceptance or confirmation **for a record the merchant already signed** | create an IOU; change an amount (it must match the chain) | the merchant key |
| Relayer (us) | delay or refuse to send | alter or invent anything (`msg.sender` is never checked) | nothing it holds is enough |
| Contract owner (the deployer) | replace the gateway key (`setGateway`), e.g. after a leak; give up that right (`renounceOwnership`) | create, change or delete any record; sign for a merchant | to forge an acceptance: rotate to a key it holds, plus the merchant key, the same as gateway collusion |
| Merchant + gateway together | forge a whole accepted IOU | — | both keys |

**Gateway trust, plainly.** On today's path (`GatewayAttested`) the customer has no key. We trust the gateway to sign only when the right phone sent the right code and PIN. A dishonest gateway colluding with a merchant could forge an accepted IOU. Every record says which path it used (`ackType`), the gateway keeps an audit log of what it signed, and the gateway key is separate from the relayer key. Only the contract owner (the deployer) can replace it, with `setGateway`; each change emits `GatewayUpdated`, and every record names the key that signed it. The `CustomerSigned` path (customer's own device key, stretch) removes this trust.

## 5. The contract

### 5.1 States

```
IOU
            createIOU (merchant)
  None ───────────────────────────► Pending
                                      │  acknowledgeIOU (gateway | customer) ──► Active
                                      │  rejectIOU      (gateway | customer) ──► Rejected  [final]
                                      └─ cancelIOU      (merchant)           ──► Cancelled [final]
  Active ── confirmRepayment brings repaid == amount ──► Settled [final]

Repayment (only while IOU is Active)
            proposeRepayment (merchant)
  None ───────────────────────────► Proposed
                                      │  confirmRepayment (gateway | customer) ──► Confirmed
                                      │  rejectRepayment  (gateway | customer) ──► Rejected
                                      └─ cancelRepayment  (merchant)           ──► Cancelled
```

### 5.2 Data model
- `IOURecord` by `iouId`: merchant, customerKey (zero today), customerRef, detailsHash, amountCents, repaidCents, pendingCents, createdAt (device), recordedAt (chain), acknowledgedAt (gateway clock), closedAt, status, ackType.
- `RepaymentRecord` by `repaymentId`: iouId, amountCents, receivedAt (device), recordedAt (chain), respondedAt, status, ackType. Plus `repaymentIds[iouId]` so the receipt page needs no log queries.
- Amounts `uint64` rand cents. No interest, fee, due date or penalty fields. No names, numbers or items.
- Invariant: `repaidCents + pendingCents <= amountCents`. The amount never changes after creation.
- Constructor takes the gateway address. OpenZeppelin `Ownable` (owner = deployer, may only call `setGateway`), `EIP712` + `ECDSA.tryRecover`. Custom errors only.

### 5.3 Functions
| Function | Signed by | Refused when |
|---|---|---|
| `createIOU` | merchant | zero id/ref/amount; id used before (any status); signer ≠ `merchant`; createdAt > now + 15 min |
| `acknowledgeIOU` | gateway, or customer key | not Pending; amount ≠ stored; wrong signer for ackType; ackType None; future time |
| `rejectIOU` | gateway, or customer key | not Pending; wrong signer |
| `cancelIOU` | merchant | not Pending; signer ≠ stored merchant |
| `proposeRepayment` | merchant | IOU not Active (Pending, Settled, closed); zero amount; id used; repaid + pending + amount > amount owed; wrong signer |
| `confirmRepayment` | gateway, or customer key | not Proposed; iouId or amount mismatch; wrong signer. Closes the IOU at zero. |
| `rejectRepayment` | gateway, or customer key | not Proposed; mismatch; wrong signer |
| `cancelRepayment` | merchant | not Proposed; wrong signer |
| `getOutstandingBalance`, `getIOU`, `getRepayment`, `getRepaymentIds`, `gateway` | — (views) | unknown id reverts |

Every state change emits an event naming the signer. The events plus the views are the verifiable record.

## 6. Backend and web app

**Backend** (`backend/`, Node + TypeScript + viem, port 8787, no database):
- `POST /relay`: shape check → `simulateContract` → send with relayer key → wait for receipt → plain error code. Treats a duplicate with identical content as `already_recorded`.
- Gateway routes (`/gateway/*`): simulated phones, customer link, PIN set and check, SMS inbox, request status, signing with the gateway key, then relaying. State in memory, saved to `backend/data/*.json`.
- Two keys in `.env`: relayer (pays test fees) and gateway (signs attestations). Never the same key.

**Web** (`web/`, Vite + React + TypeScript PWA, service worker caches the app shell):

| Route | Screen |
|---|---|
| `/shop` | customer list with outstanding rand amounts, Offline badge, queue count |
| `/shop/customers/new` | add customer (nickname stays on the phone; pick a simulated phone) |
| `/shop/iou/new` | amount + optional items note (items stay on the phone; only a salted hash may go on record) |
| `/shop/iou/:iouId` | balance, entries with states, "Record cash", "Cancel" |
| `/phone` | **SMS simulator**: pick Phone A/B, inbox, reply box |
| `/r/:iouId` | public receipt: reads Fuji directly; technical details collapsed |

Merchant key: made with viem `generatePrivateKey` on first launch, stored in IndexedDB, never sent anywhere. Backup is out of scope today.

**Offline queue rules**
1. Sign at the moment of saving; store the signed message, never re-sign on retry.
2. Send in creation order. A repayment waits until its IOU is "Verified on Avalanche".
3. Before signing a repayment, check locally that it fits: amount ≤ outstanding − amounts still waiting.
4. Network error, `CHAIN_ERROR`, `RELAYER_UNAVAILABLE`, `NOT_FOUND`: retry with back-off (5 s, 15 s, 60 s). Other refusals: "Failed" with the plain reason, no retry.
5. `already_recorded` counts as success.
6. Online check: `navigator.onLine` plus `GET /health`.

**States shown**: Saved on this phone → Sent → Waiting for customer → Verified on Avalanche, or Failed; plus Paid in full, Declined by customer, Cancelled. The main screens never say wallet, gas, AVAX, address, hash, transaction or block (full list in the interface).

## 7. Refusal tests (Foundry)

Signature attacks
- `test_RevertWhen_CreateSignedByOtherKey`
- `test_RevertWhen_AckSignedByRelayer` / `…ByMerchant` / `…ByRandomKey`
- `test_RevertWhen_CustomerSignedWithNoCustomerKey`
- `test_RevertWhen_AckTypeNone`
- `test_RevertWhen_AckReplayedOnOtherIOU`
- `test_RevertWhen_SignatureForOtherChainId` / `…OtherContract`
- `test_RevertWhen_MalformedOrHighSSignature`
- `test_RevertWhen_ConfirmationAmountChanged`
- `test_RevertWhen_CancelSignedByNonMerchant`
- `test_RelayerIdentityIrrelevant` (any `msg.sender` works with valid signatures)

Rule attacks
- `test_RevertWhen_DuplicateIOU`, `…DuplicateRepayment`, `…ReuseCancelledId`
- `test_RevertWhen_RepayBeforeAck`
- `test_RevertWhen_Overpayment`, `…PendingPlusNewExceedsOwed`
- `test_RevertWhen_AnythingAfterSettled` (propose, confirm, ack, reject, cancel)
- `test_RevertWhen_AckAfterRejectOrCancel`, `…CancelAfterAck`
- `test_RevertWhen_ConfirmTwice`, `…ConfirmAfterRejectOrCancel`
- `test_RevertWhen_ZeroAmount`, `…ZeroCustomerRef`, `…ZeroId`
- `test_RevertWhen_FutureTimestamp`
- `test_RevertWhen_ConfirmWithWrongIouId`

Balance invariants
- `test_ExampleFlow_500_200_300_Settles` (the demo, with event checks)
- `test_ExactFinalPaymentCloses`, `test_OutstandingAfterRejectUnchanged`
- `invariant_RepaidPlusPendingLeAmount`, `invariant_AmountNeverChanges`, `invariant_SettledIffRepaidEqualsAmount`, `invariant_ContractBalanceZero`
- `testFuzz_RepaymentsNeverExceedAmount`

## 8. Scope and checkpoints

| Tier | Items |
|---|---|
| Must ship | contract + tests on Fuji; `/relay`; gateway with PIN and SMS simulator; merchant create/record cash; receipt page; the R500 → R200 → R300 flow end to end |
| Differentiator | offline queue with visible "Saved on this phone"; refusal shown in plain words; settled SMS |
| Stretch | `CustomerSigned` path (customer device key); merchant key backup; per-customer history export |
| Cut today | real SMS/USSD, database, conflict resolution beyond "duplicate refused", voice |

| Time (SAST) | Checkpoint |
|---|---|
| 11:30 | first Fuji deploy; `createIOU` + `acknowledgeIOU` work from a script |
| 12:30 | final deploy, contract and interface frozen, `config.json` filled |
| 13:15 | after lunch: relay + gateway running against Fuji |
| 14:15 | full flow through the web app and simulator |
| 15:00 | feature freeze; only fixes and demo rehearsal |
| 15:35 | submit (repo, deployed address, README); 15:50 close; 16:15 demo |

## 9. Demo (about 3 minutes)

1. (20 s) Problem: credit until payday, kept in one person's notebook (F1, F4). Two screens side by side: shop app and SMS simulator.
2. (40 s) Mma Dineo (synthetic) records R500. Phone A gets the SMS; reply `ACCEPT SC1042 4821`. Shop shows "Verified on Avalanche".
3. (40 s) **Offline moment:** switch the shop phone offline. Record R200 cash: "Saved on this phone". Back online: "Sent" → SMS ref 8214 → `YES 8214 4821` → outstanding R300.00.
4. (20 s) **Refusal:** try to record R400 cash. Shown: "Failed: more than what is still owed (R300.00)". The contract refused it, not just the app (show the error name in the receipt page's technical details or terminal).
5. (30 s) Record R300, confirm: "Paid in full"; phone gets the closed SMS.
6. (30 s) Open `/r/<id>`: anyone can check, straight from Avalanche, who signed each entry and when. Close with the honest pitch: why the dates matter (F10, F11), what the chain cannot see (cash), and the gateway trust.

## 10. Limits, stated openly

- The chain records acknowledged cash payments; it cannot observe cash.
- Today's acceptance is attested by our gateway; a gateway colluding with a merchant could forge one. The record says so (`ackType`).
- `customerRef` reused across a customer's IOUs links them publicly (pseudonymous, not anonymous).
- Device clocks are signed claims; the chain's `recordedAt` is the trustworthy upper bound.
- A lost merchant phone means a lost key: existing records stay, new ones need a new key.
- The owner (us) can replace the gateway key. Every change emits `GatewayUpdated`, and every record names the key that signed it, so a swap is visible. Owner + merchant could forge an acceptance, the same as gateway + merchant.
- Not legal advice; the NCA reading needs a lawyer or the NCR to confirm (F12, "Could not verify").
- No real SMS, no real customers, Fuji test fees only.

| Claim | Safe to say? | Finding |
|---|---|---|
| "An estimated 150,000 spaza shops, informal retail about R157 billion" | yes, with "estimated" | F5 |
| "Shops give credit until payday or grant day" | yes | F1, F2 |
| "Acknowledgement or part-payment restarts the three-year clock" | yes, "under the Prescription Act" | F10, F11 |
| "Legally binding signature" | **no**; say "designed to be usable as evidence" | F14 |
| "Interest-free keeps it outside the heavier parts of the NCA" | yes, "by our reading" | F12, F13 |
| "Most spaza shops give credit" / "47% of customers buy on credit" | **no**, unverified | F3 |
| "Bad debt costs spazas R X" | **no**, no figure found | F7, Could not verify |
| "Ledger apps reached millions of merchants in India" | yes | F15, F16 |
| "No existing app has the customer sign" | only "none we found" | F15–F18 |
| "Shopkeepers hold SASSA cards as security" | yes, "reported by Black Sash" | F8 |
| "Blockchain solves informal credit" | **no**; claim the narrow tamper-proof, co-signed record | F19, F20 |

## Open points

1. Repayments are confirmed by the customer before they count. If Katlego prefers, merchant-recorded cash could count at once (merchant only loses by recording it); we chose confirmation because the customer's act is what restarts prescription (F11).
2. `acknowledgedAt` stores the gateway's clock, not the block time; both are kept. Confirm this is the date we want to show.
3. Max clock skew 15 minutes for "future" timestamps: check device clocks in the demo.
4. Explorer link format for Fuji (`explorer-test.avax.network/tx/…`) not checked.
5. Whether a `GatewayAttested` confirmation should be refused when the IOU has a `customerKey` (stretch path only; today both are allowed).
6. Fuji fee for `getRepaymentIds` array writes is small but untested; drop the array if gas becomes an issue and read events instead.
