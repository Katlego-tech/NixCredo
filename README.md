# NixCredo

NixCredo is a credit record for informal retailers: the shop records an IOU and cash repayments, the customer acknowledges them from a basic phone, and a contract on Avalanche Fuji keeps the acknowledged record.

Track 3, "ShopCredit", at the Team1 x OKX Mini Hackathon, Johannesburg, 28 November 2026.

## Status

| Item | State |
|---|---|
| Contract on Fuji (chain 43113) | [`0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB`](https://testnet.snowtrace.io/address/0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB), deployed 2026-11-28 in [`0xcf0a60ca…`](https://testnet.snowtrace.io/tx/0xcf0a60caa9585e6396bdb466440b1c2b4d631eae0b55ff55265c1f5c4e49bb1e) |
| Live demo | runs locally (backend on :8787 against Fuji, web app on :5173); see "How to run". The full flow (R500 → R200 offline → R400 refused → R300 → Paid in full → receipt) passed twice on Fuji from a fresh browser |
| Demo video | [youtu.be/H6GAbzoj88U](https://youtu.be/H6GAbzoj88U) (3 minutes, narrated) |
| Hosted copy | [d2u39xp7282ndg.cloudfront.net](https://d2u39xp7282ndg.cloudfront.net) on AWS (S3 + CloudFront, one EC2 backend; see [`deploy/aws/README.md`](deploy/aws/README.md)). Same Fuji contract and gateway, its own relayer, and its own customers and inbox, separate from the local demo |
| Transactions | [`0x40756887…`](https://testnet.snowtrace.io/tx/0x407568872f134b033775999bdfeea0e1400cd069d346c299b5e1a8b079effb70) `createIOU` (synthetic R500.00 IOU); [`0x5e08ffe0…`](https://testnet.snowtrace.io/tx/0x5e08ffe0ddc65f53f962063cf3fcf7e405ce1eacc58eb9c41d6da26f456d1437) `acknowledgeIOU` (accepted through the gateway). Both sent by the relayer to the contract. |
| Retired | [`0xDe374B9c20Ce731C8a69986e6A36889ee28415D6`](https://testnet.snowtrace.io/address/0xDe374B9c20Ce731C8a69986e6A36889ee28415D6), the first deployment earlier the same day, is a historical synthetic test only: its keys were exposed, so it is not the demo contract. |

This table records the state at the end of the build on 2026-11-28.

## Tests

The contract tests are in [`contracts/test/`](contracts/test/) (Foundry): signature refusals, rule refusals, balance invariants, fuzz tests and access control. Run them with `forge test --root contracts` after cloning with `--recurse-submodules`. The backend's tests are in `backend/test/` (vitest, against a local anvil chain): `npm --prefix backend test`.

## Access control

- **Records:** every write checks an EIP-712 signature, not the sender. The merchant's key signs IOUs and repayments; the gateway's key (or the customer's own key) signs acceptances and confirmations. Anyone may relay a signed record.
- **Owner:** the deployer owns the contract (OpenZeppelin `Ownable`). The owner can do one thing: replace the gateway key with `setGateway`, for example after a leak. The change emits `GatewayUpdated`. Calls from anyone else are refused, and so is the zero address.
- **What the owner cannot do:** create, change or delete any record, or sign for a merchant.

## The problem

Spaza shops and other township retailers often sell on credit to customers they know. Customers repay when salaries or grants arrive. The evidence for this is mostly qualitative (see `docs/research.md`).

Today the record is one person's notebook. In a study of Indian shops, about half of the surveyed owners kept any written record. Digital credit books exist, but they are single-party ledgers: the shopkeeper writes and the customer does not sign.

Industry estimates put South Africa at about 150,000 spaza shops in an informal retail market of about R157 billion. These are estimates, not a census. We found no national figure for how much credit is given or lost.

## What NixCredo does

The merchant records an IOU and cash repayments in a web app that keeps working offline. The customer acknowledges each record by SMS on any phone. No wallet and no smartphone are needed.

Today the SMS channel is an on-screen simulator. A relayer pays the test AVAX fees. The contract on Fuji keeps the acknowledged record and closes the IOU when it is fully repaid. There is no interest and no late fee by design.

Cash is not observed by the chain. The record shows what both sides acknowledged.

## How it meets the track requirements

| Requirement | How NixCredo does it | State |
|---|---|---|
| Create an IOU | The merchant signs the IOU on the device and the contract checks the signature. | on Fuji: [`createIOU`](https://testnet.snowtrace.io/tx/0x407568872f134b033775999bdfeea0e1400cd069d346c299b5e1a8b079effb70) |
| Record the customer's acknowledgement | The customer replies by SMS (simulated). The gateway submits the acknowledgement. | on Fuji: [`acknowledgeIOU`](https://testnet.snowtrace.io/tx/0x5e08ffe0ddc65f53f962063cf3fcf7e405ce1eacc58eb9c41d6da26f456d1437) |
| Accept partial repayments | The merchant records cash repayments, the customer confirms, the contract tracks the balance and rejects overpayment. | on Fuji: R200.00 [proposed](https://testnet.snowtrace.io/tx/0x057a7e1ce2fe217ece9e9a2a1778afc5bdcc980adcb235279a2927fec49b6e52) and confirmed by SMS; R400.00 refused as `Overpayment` |
| Close when settled | The contract closes the IOU automatically on the final repayment. | on Fuji: the final R300.00 ([proposed](https://testnet.snowtrace.io/tx/0xfc3e4f953b3f4af223f11fcb97e265d980575b47a764df2eeb74ccdfab3b36e6)) confirmed; IOU `0xa0d88e58…09f7` is Settled |
| Deployed on Fuji (chain ID 43113) | Foundry deploy script to Fuji (`scripts/deploy-fuji.sh`). | done: `0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB` |
| Real transactions | The demo shows the Fuji transactions in the explorer. | done: see the status table above |

## Why blockchain

- No single party can rewrite the record. The merchant signs it and the customer acknowledges it, so neither the shop nor an app vendor can change or delete it alone.
- Dates matter. Under the Prescription Act, a debt for goods sold lapses after three years, and an acknowledgement or part-payment by the customer restarts the clock (research findings 10 and 11; not legal advice). The chain gives each acknowledgement and part-payment a date.
- Customers need no wallet and no smartphone. The relayer pays the fees and the customer uses SMS.
- What the chain cannot do: it cannot observe cash. Today's acknowledgement also trusts a gateway. A hosted database with SMS confirmation could give some of the same benefit; our advantage is a record that neither side can alter alone (research finding 20).

## Repository layout

- `contracts/`: Solidity contracts, tests and deploy scripts (Foundry).
- `backend/`: relayer and SMS-simulator gateway.
- `web/`: merchant app, basic-phone simulator and receipt page.
- `shared/`: the contract between the parts, and `config.example.json`.
- `docs/`: concept, design, research and event notes, and the task plan (`docs/tasks.md`).

## How to run

**Without running anything:** open the hosted copy at <https://d2u39xp7282ndg.cloudfront.net/shop> (merchant screens) and `/phone` (SMS simulator), or watch the [demo video](https://youtu.be/H6GAbzoj88U).

**Prerequisites:** [Foundry](https://book.getfoundry.sh/getting-started/installation) (`forge`, `cast`, `anvil`), Node 24 or newer, and git. Every command below starts from the repository root.

```
git clone --recurse-submodules https://github.com/Katlego-tech/NixCredo.git
cd NixCredo
```

### What runs without any keys

```
forge build --root contracts && forge test --root contracts     # contract tests
npm --prefix backend ci && npm --prefix backend test            # 32 backend tests on a local anvil chain (needs the forge build)
npm --prefix web ci && npm --prefix web test                    # web unit tests
npm --prefix web run dev                                        # http://localhost:5173
```

With only the web app running, the receipt page `/r/<iouId>` works, because it reads the contract on Fuji directly. Creating customers and records needs the backend.

### Full local demo (backend + web app)

The backend starts only with keys that match `shared/config.json`: the relayer key must belong to `relayerAddress` and the gateway key to `gatewayAddress`, which is also the contract's gateway (`backend/src/config.ts`). The committed config points at our deployment, so to run the backend yourself, deploy your own copy of the contract first:

1. Create three Fuji wallets (deployer, relayer, gateway) and fund the deployer and the relayer from the [Fuji faucet](https://core.app/tools/testnet-faucet/). Steps in [`docs/setup.md`](docs/setup.md) §1–2.
2. `cp .env.example backend/.env` and fill in the relayer and gateway keys and addresses. The file is ignored by git; never commit it.
3. Import the deployer key into a Foundry keystore with `cast wallet import nixcredo-deployer --interactive` (it asks for the key and a password, so the key never goes on the command line), then run `scripts/deploy-fuji.sh`. It deploys the contract and rewrites `shared/config.json` and `shared/abi/NixCredo.json` with your addresses.
4. Start both parts, each in its own terminal:

   ```
   npm --prefix backend start        # http://localhost:8787
   npm --prefix web run dev          # http://localhost:5173/shop, /phone, /r/<iouId>
   ```

5. Optional: `npm --prefix backend run smoke` runs the whole demo flow against the running backend, and `scripts/first-records.sh` sends a first IOU and its acknowledgement.

More in [`backend/README.md`](backend/README.md) and [`web/README.md`](web/README.md). The AWS deployment is described in [`deploy/aws/README.md`](deploy/aws/README.md).

## Built before and during the event

- Everything in this repository was written during the event on 2026-11-28.
- Research and planning notes were prepared the same morning.
- AI coding assistants (Claude and Codex) were used.
- Third-party code: OpenZeppelin Contracts (MIT) and Foundry's forge-std.

## Limits

- Test network only. No real funds.
- SMS is simulated. No real phone numbers are used.
- Acknowledgements trust the gateway.
- No personal data on-chain.

## Team

- Katlego (`Katlego-tech`): contracts and backend.
- Kamo (`Kamogelo-Skhosana`): web app foundation, offline queue and merchant screens.

Who takes which task, and how: [`docs/tasks.md`](docs/tasks.md).

## Licence

Apache 2.0. See `LICENSE`.
