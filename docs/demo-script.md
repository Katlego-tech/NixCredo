# NixCredo: demo script (J1b)

Three minutes, from [design.md](design.md) §9. **Kamo narrates; Katlego operates.** Two windows side by side: the shop app (`/shop`) and the SMS simulator (`/phone`), with a third tab open on the contract in the explorer. Every name and number is synthetic.

Contract: [`0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB`](https://testnet.snowtrace.io/address/0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB) on Avalanche Fuji.

## Before the judges arrive

- Backend running on the demo laptop (`npm --prefix backend start`); `GET /health` shows `relayerFunded: true`.
- Fresh browser profile; customer "Customer T." already added on Phone A with PIN 4821, so the demo starts at the IOU.
- Explorer tab on the contract page. Phone hotspot ready in case the venue network fails.

## The script

| Time | Kamo says | Katlego does | Screen shows |
|---|---|---|---|
| 0:00–0:20 | "Spaza shops sell on credit until payday or grant day. The record is one person's notebook: the customer has no say in it, and it can be changed or lost." | Shows both windows side by side. | Shop app and SMS simulator |
| 0:20–1:00 | "Mma Dineo records R500 of groceries on credit. The customer has a basic phone, no app and no data." | In the shop app: new IOU, R500.00, Save. | "Saved on this phone" → "Sent" → "Waiting for customer" |
| | "The customer gets an SMS and replies with a PIN." | In the simulator: reply `ACCEPT SC#### 4821` (the code from the SMS). | Shop: **"Verified on Avalanche"** |
| 1:00–1:40 | "Now the shop's data drops. She takes R200 cash anyway." | Turn the shop phone's network off. Record cash R200.00. | **"Saved on this phone"**, Offline badge |
| | "When the data comes back, the record goes through by itself, and the customer confirms the payment." | Network back on. Reply `YES #### 4821`. | "Sent" → SMS "Still owed after this: R300.00" → "Verified on Avalanche" |
| 1:40–2:00 | "What if the shop records more than is owed?" | Record cash R400.00, Confirm. | Inline, before anything is signed or sent: **"More than what is still owed (R300.00 left)."** Nothing is saved. |
| | "The app stops it first. The contract on Avalanche refuses it too: our Foundry tests and the Fuji smoke run show it rejecting an overpayment with `OVERPAYMENT`." | Close the dialog. | — |
| 2:00–2:30 | "The last R300 closes the debt by itself." | Record R300.00; reply `YES #### 4821`. | Shop: **"Paid in full"**; phone: "…is paid in full and closed." |
| 2:30–3:00 | "Anyone can check this without trusting us: the receipt page reads Avalanche directly." | Open `/r/<iouId>`, then the explorer tab: the contract and one of its transactions. | Amount, repaid, outstanding, who signed each entry and when |
| | "Each acceptance and part-payment is dated, which matters for the three-year prescription period. The chain can't see cash, and today's SMS acceptance trusts our gateway; the record says so." | — | — |

## If something fails

- **Web app not ready or broken:** run the same flow from the terminal with `npm --prefix backend run smoke` (BACKEND_URL and CONFIG_PATH set). It prints each step and transaction link. Narrate over it, then show the explorer.
- **Venue network down:** switch the laptop to the phone hotspot; the relayer needs only the Fuji RPC.
- **An SMS reply is refused:** check the code in the latest SMS. After 3 wrong PINs the record is locked: cancel it and record it again.

## Words to use and avoid

- Say "designed to be usable as evidence", never "legally binding".
- Say "neither side can change it alone", never "blockchain solves informal credit".
- On the shop and phone screens, the app never shows wallet, gas, AVAX, address, hash, transaction or block; keep the narration the same until the explorer step.
