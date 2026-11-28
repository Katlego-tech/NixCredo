# NixCredo: product concept

> Two decisions changed after this concept was written: the merchant signs every record on the device and the contract checks it, and the contract is built with Foundry instead of Hardhat. See `docs/design.md`.

Cash payments. Any phone. Offline-first.

Avalanche Uncharted: Mini Hackathon, Johannesburg. Track 3: ShopCredit.

## 01 / Product vision

NixCredo is a credit platform for informal retailers and for customers without smartphones, crypto wallets or reliable internet access. We do not ask South Africans to adapt to blockchain. We adapt blockchain to how they already transact.

The merchant records credit and cash repayments. The customer acknowledges them through a basic-phone channel. Avalanche keeps the confirmed record and enforces balance and settlement rules.

## 02 / Competition fit

Team1 Africa, Africa's Blockchain Club and WeThinkCode_, in partnership with OKX, host the mini hackathon. Every team must deploy a working contract to Avalanche Fuji, demonstrate real testnet transactions and explain why blockchain is useful. No real funds or personal data may be used.

## 03 / Customer journey

This is a synthetic, illustrative scenario. Thabo buys R500 of groceries on credit from Mokoena Spaza Shop. All identities and payments are fictional.

| Step | Action and outcome |
|---|---|
| 1. Purchase | Merchant creates a R500 IOU. The agreement is pending. |
| 2. Consent | Customer receives: "R500 credit. Reply ACCEPT SC1042 or REJECT SC1042." |
| 3. Activate | The authenticated acknowledgement is submitted to Fuji. The agreement becomes active. |
| 4. Repay | Merchant records R200 cash. Customer confirms reference 8214. |
| 5. Verify | The relayer submits the repayment. The contract records R200 repaid and R300 outstanding. |
| 6. Settle | The remaining R300 is confirmed. The contract closes the IOU automatically. |

Cash-to-blockchain means recording acknowledged cash payments. It does not mean converting rand into AVAX. The chain cannot independently observe physical cash.

## 04 / Offline demonstration

Disconnect the merchant device. Record a fictional cash repayment. Reload the application to show that it persists. Reconnect, confirm the payment and open the real Fuji transaction receipt. Show the difference between local, pending confirmation, submitted and verified states.

## 05 / Technical architecture

Merchant PWA, local queue, backend API, authorised relayer, Fuji smart contract. Customer SMS or USSD, or a clearly labelled simulator, feeds authenticated consent into the API. The backend pays test AVAX fees. Customers never hold a wallet.

| Component | Recommended implementation |
|---|---|
| Frontend | React, TypeScript, Vite; PWA service worker |
| Offline storage | IndexedDB and Dexie.js; durable outbox |
| Backend | Node.js and Express; SQLite for speed (PostgreSQL later) |
| Messaging | SMS simulator first; Africa's Talking or Twilio if permitted; USSD later |
| Contract | Solidity, Hardhat, OpenZeppelin, ethers.js |
| Network | Avalanche Fuji C-Chain, chain ID 43113 |
| Deployment and tests | Vercel optional; Hardhat and Vitest |

Contract functions: createIOU, acknowledgeIOU, proposeRepayment, confirmRepayment, getOutstandingBalance. Store amounts as integer cents. Use unique agreement and repayment IDs. Enforce authorised callers. Reject overpayments, duplicates and payments before consent.

## 06 / MVP and execution

| Priority | Deliverables |
|---|---|
| Mandatory | Create IOU; acknowledge; partial repayments; automatic settlement; deploy and show real Fuji transactions. |
| Differentiators | Cash confirmation; walletless relayer; basic-phone simulator; offline capture; persistent queue; safe sync. |
| Polish | Verifiable receipts, explorer links, security tests, README and a rehearsed demo. |

## 08 / Risks and safeguards

| Risk | Mitigation |
|---|---|
| Cash cannot be observed on-chain | Both parties acknowledge. We disclose trust in the gateway. |
| No internet or cellular coverage | Persist locally. Defer confirmation and chain submission. |
| Duplicate or conflicting records | Unique IDs, idempotency, contract checks and a conflict state. |
| SMS impersonation or SIM swap | PIN and authenticated gateway. Production hardening required. |
| Privacy and fees | Fictional IDs only. No personal data on-chain. Server-held test wallet. |
| SMS unavailable | Clearly labelled simulator. No live personal numbers. |
| Fuji unavailable | Show previously confirmed transactions. Do not claim pending records are verified. |

## 09 / Competitive positioning

A typical basic implementation records debt and repayments. Our prototype also supports cash, walletless customers, basic-phone consent and offline capture. This is a hypothetical comparison. It is not evidence about competitors.

Working name: NixCredo. ShopCredit is the challenge track name. Alternative product names that were considered: WordBond, Sithembane, Khumbula, OnTrust or Handshake. Final branding remains open.

## 10 / Pitch

What good is financial innovation if the people who need it most cannot access it? We bring blockchain to informal retail without asking customers to change how they pay or communicate. Pay with cash. Confirm with any phone. Keep trading without internet. Once connectivity returns, Avalanche secures the acknowledged record.

Source: organiser event description and product concept written by Kamo. Proposed implementation is a team recommendation. Live SMS and production readiness are not claimed.
