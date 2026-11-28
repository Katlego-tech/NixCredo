# NixCredo: who builds what, and how we take up tasks

Katlego (with Claude) and Kamo (with Codex), 2026-11-28. Times are SAST. The shapes to build are in [`design.md`](design.md) and [`../shared/interface.md`](../shared/interface.md). The interface wins if anything here disagrees with it.

## 1. Lanes

There are two lanes, and each lane has its own folders. Nobody edits the other lane's folders.

| Lane | Who | Folders it owns |
|---|---|---|
| **Chain and backend** | Katlego + Claude | `contracts/`, `backend/`, `scripts/` |
| **Web** | Kamo + Codex | `web/` |
| **Shared** | both | `shared/`, `docs/design.md`, `README.md` |

`shared/interface.md` is frozen. To change it, both of us must agree, and the same pull request updates `docs/design.md`. `shared/config.json` is written by Katlego after each deploy. Kamo reads it and never edits it.

## 2. How to take up a task

1. **Pick the next open task in your lane** from section 3, in order. Skip a task only if its "Needs" column is not met yet.
2. **Claim it by opening a draft pull request at once**, before writing code:

   ```bash
   git switch main && git pull
   git switch -c web/W2-offline-queue          # <lane>/<task id>-<short name>
   git commit --allow-empty -m "W2: start"
   git push -u origin HEAD
   gh pr create --draft --title "W2: offline queue" --body "Task W2 in docs/tasks.md"
   ```

   The list of open draft pull requests is the board: whoever has the draft owns the task. Don't edit this file to show progress, because two people editing one table makes merge conflicts.
3. **Work one task at a time.** Finish it or hand it back (close the draft and say so in chat) before claiming the next.
4. **Finish it:** check the "Done when" column yourself, mark the pull request ready, wait for the `checks` workflow to pass, then merge it yourself (squash). A change to `shared/` also needs the other person's approval.
5. **Say it in chat** when a task in the "Hands over" column merges. That is the moment the other lane can start the work that waits on it.

Using an AI on a task: give it the task row, the design or interface section it names, and the exact folder. Codex works best on one task with fixed files and a check that fails until it is done. Read the whole diff and run the check yourself before you merge.

## 3. Tasks

### Chain and backend (Katlego)

| ID | Task | Needs | Done when | Hands over | Target |
|---|---|---|---|---|---|
| K1 | Merge the contract, deploy script and tests (`feat/contract`) | — | `forge test --root contracts` passes in CI on the pull request | — | 11:05 |
| K1a | Access control: an owner who can replace the gateway key, with tests; interface, design and README updated ([pull request #3](https://github.com/Katlego-tech/NixCredo/pull/3)) | K1; **Kamo's review**, because it changes `shared/interface.md` | #3 is merged before anything is deployed | **interface change to Kamo** | 11:15 |
| K2 | Create and fund the deployer, relayer and gateway keys; deploy to Fuji; write `shared/config.json` and `shared/abi/NixCredo.json` (the deploy script writes both, interface §6) | K1a | the contract is verified on the explorer; a script runs `createIOU` then `acknowledgeIOU` on Fuji | **config.json and ABI to Kamo** | 11:30 |
| K3 | Backend: `GET /health` and `POST /relay` with every refusal code (interface §4) | K2 | the R500 IOU sent with curl comes back `verified`; the same request sent again comes back `already_recorded`; an overpayment comes back `OVERPAYMENT` | **relay URL to Kamo** | 12:30 |
| K4 | Gateway: phones, customer link, PIN set and check, IOU and repayment SMS, inbox, inbound replies, signing and relaying (interface §5) | K3 | from curl alone: welcome → `PIN 4821` → IOU SMS → `ACCEPT` → Active on Fuji; 3 wrong PINs lock the reference | **gateway routes to Kamo** | 13:15 |
| K6 | Submission evidence, straight after K2: put the contract address and at least two successful transaction hashes in the README, with <https://testnet.snowtrace.io> links. Ask a mentor how the automatic check finds tests, since ours are in `contracts/test/` | K2 | the README shows the address and two hashes; the mentor's answer is in chat | — | 11:45 |
| K5 | Final deploy, freeze the contract, fill in the README status table and commit `contracts/broadcast/` for chain 43113. If the address changed since K6, replace the address and both hashes | K2 | README shows the final address and two transactions sent to it | — | 12:30 (deploy), 15:00 (README) |

### Web (Kamo)

| ID | Task | Needs | Done when | Hands over | Target |
|---|---|---|---|---|---|
| W1 | Vite + React + TypeScript PWA in `web/`; config loader; EIP-712 domain and types; rand formatting with integer maths only (interface §1, §2, §6, §7) | — (use `shared/config.example.json` until K2) | `npm run build` passes; unit tests show `50000` cents → `R500.00` and the typed data matches interface §2 | — | 11:45 |
| W2 | Merchant key in IndexedDB; sign each record when it is saved; offline queue with the six rules in design §6 | W1 | with the network off, a saved IOU shows "Saved on this phone" and survives a reload; it is never signed again on retry | — | 12:45 |
| W3 | Merchant screens: `/shop`, `/shop/customers/new`, `/shop/iou/new`, `/shop/iou/:iouId` (design §6), states and words from interface §7 | W2, K3 | an IOU made in the app shows "Verified on Avalanche" after the customer accepts | — | 14:00 |
| W4 | `/phone`, titled "SMS simulator": pick Phone A or B, inbox polled every 2 s, reply box | W1, K4 | a reply typed here moves the merchant screen to "Verified on Avalanche" | — | 14:00 |
| W5 | `/r/:iouId` receipt page that reads Fuji directly with viem; technical details collapsed | W1, K2 | the page shows amount, repaid, outstanding, status and who signed each entry, with the backend switched off | — | 14:15 |

Before K3 and K4 are ready, build W1, W2 and W5 first: none of them needs the backend. W5 needs only the deployed contract.

### Together

| ID | Task | Done when | Target |
|---|---|---|---|
| J1 | The full demo flow (design §9): R500 → offline R200 → refused R400 → R300 → Paid in full → receipt page | it works twice in a row from a fresh browser profile | 14:15 |
| J1a | The "why this needs a blockchain" answer for the form: a few sentences, taken from the README's "Why blockchain" section. Katlego drafts it, Kamo edits it | both agree on the text and it is saved in `docs/submission.md` | 14:30 |
| J1b | Demo script: who clicks and who speaks at each step, including the contract and one transaction on the explorer, which the organisers ask to see. Kamo narrates and Katlego operates the phone page | it is written in `docs/submission.md` and fits in 3 minutes | 14:45 |
| J2 | Feature freeze. After this, only fixes | — | 15:00 |
| J3 | Rehearse the demo twice, from a fresh start | each run is under 3 minutes | 15:10, 15:25 |
| J4 | Submit the organisers' form (section 5) | the submission is confirmed | 15:35 |

## 4. Running it together

- The backend runs on Katlego's laptop on port 8787 and holds the keys. Keys are never shared or committed. During development Kamo points the web app at Katlego's laptop on the venue network (set `backendUrl` in a local config that is not committed). The demo runs on one laptop.
- If a task in the other lane is late, keep working on your own tasks that don't need it. Don't build a stand-in for the other lane, because it hides the delay until the demo.
- If something is blocked, say so in chat with what would unblock it. Don't wait in silence.
- Scope cuts are decided together at 13:15, using the tiers in design §8.

## 5. Scoring and submission

From the organisers' student page and guide, read on 2026-11-28: <https://mrpetermanda.github.io/team1-okx-mini-hackathon/>. The pages do not say how each automatic check works.

| Scored | Points | Covered by |
|---|---|---|
| The contract exists on Fuji | 10 | K2, K5 |
| Two successful transactions sent to the contract | 10 | K6, K5 |
| Your answer on why it needs a blockchain | 5 | J1a |
| A README in the repository | 5 | done; K5 fills in the status table |
| Tests in the repository | 5 | K1, K1a; K6 asks how they are found |
| Access control in the contract | 5 | K1a |
| Originality compared with other teams | 10 | the design: signed records, offline capture, the phone simulator |
| **Live demo, awarded by the judges** | **50** | W1 to W5, J1, J1b, J3 |

Contract verification on the explorer is not scored.

**The form asks for:**

1. Team name and track. Use `NixCredo` and track 3, ShopCredit.
2. The full names of the team members.
3. The public repository: <https://github.com/Katlego-tech/NixCredo>.
4. The contract address on Fuji.
5. At least two transaction hashes sent to that contract.
6. A few sentences on why this needs a blockchain (J1a).

**Rules**

- Submit by 15:45. The form closes at 15:50. Our target is 15:35.
- One submission per team. To correct it, submit again with **exactly the same team name**; the latest one counts.
- Fuji only, chain ID 43113. No real funds and no real customer information.
- The `.env` file must never be on GitHub.
