# NixCredo: submission

The text and evidence for the organisers' form ([docs/tasks.md](tasks.md) §5). Team name: `NixCredo`. Track 3, ShopCredit.

## Why this needs a blockchain (J1a)

Draft by Katlego, edited after Kamo's review of #8. A few sentences for the form:

> Today a spaza shop's credit record is the shopkeeper's notebook or a ledger app only the shopkeeper writes, so the customer has no say in what it shows. In NixCredo the merchant signs each IOU and cash repayment, and the customer accepts it from a basic phone by SMS reply and PIN (in today's demo, an on-screen SMS simulator; no real SMS is sent). Avalanche keeps the accepted record, and nobody can edit or delete it afterwards: not the shop, not the customer, and not us as the app's operator. It also stays readable if we shut down. The contract enforces the rules itself: an IOU counts only once the customer accepts it, a repayment can never exceed what is owed, and the IOU closes at zero. Each acceptance and part-payment gets a date. That matters because under the Prescription Act a debt for goods sold lapses after three years, an acknowledgement by the debtor restarts that period, and a part-payment can count as a tacit acknowledgement. The chain cannot see cash, and today's SMS acceptance trusts our gateway. A database with SMS confirmation would give part of this, but the database's operator could rewrite it.

## Evidence for the form

| Field | Value |
|---|---|
| Public repository | <https://github.com/Katlego-tech/NixCredo> |
| Contract address on Fuji | `0xDe374B9c20Ce731C8a69986e6A36889ee28415D6` (https://testnet.snowtrace.io/address/0xDe374B9c20Ce731C8a69986e6A36889ee28415D6) |
| Transaction 1 (`createIOU`) | `0x3a0efdebe8fd6991e24e8ec489d44669fbc25c8c9a82894d0fab0a9f66e46511` |
| Transaction 2 (`acknowledgeIOU`) | `0x0bfa28da6d8d41ee37df66358dff71aa16d114377665a65b8bf37c41a3c8590b` |
| Team members' full names | to be confirmed by Katlego and Kamo |

## Demo script (J1b)

Kamo narrates; Katlego operates the phone page. Written by 14:45 from [design.md](design.md) §9.
