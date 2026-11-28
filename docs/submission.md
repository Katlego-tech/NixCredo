# NixCredo: submission

The text and evidence for the organisers' form ([docs/tasks.md](tasks.md) §5). Team name: `NixCredo`. Track 3, ShopCredit.

## Why this needs a blockchain (J1a)

Draft by Katlego, edited after Kamo's review of #8. A few sentences for the form:

> Today a spaza shop's credit record is the shopkeeper's notebook or a ledger app only the shopkeeper writes, so the customer has no say in what it shows. In NixCredo the merchant signs each IOU and cash repayment, and the customer accepts it from a basic phone by SMS reply and PIN (in today's demo, an on-screen SMS simulator; no real SMS is sent). Avalanche keeps the accepted record, and nobody can edit or delete it afterwards: not the shop, not the customer, and not us as the app's operator. It also stays readable if we shut down. The contract enforces the rules itself: an IOU counts only once the customer accepts it, a repayment can never exceed what is owed, and the IOU closes at zero. Each acceptance and part-payment gets a date. That matters because under the Prescription Act a debt for goods sold lapses after three years, an acknowledgement by the debtor restarts that period, and a part-payment can count as a tacit acknowledgement. The chain cannot see cash, and today's SMS acceptance trusts our gateway. A database with SMS confirmation would give part of this, but the database's operator could rewrite it.

## Evidence for the form

| Field | Value |
|---|---|
| Public repository | <https://github.com/Katlego-tech/NixCredo> |
| Contract address on Fuji | `0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB` (https://testnet.snowtrace.io/address/0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB) |
| Transaction 1 (`createIOU`) | `0x407568872f134b033775999bdfeea0e1400cd069d346c299b5e1a8b079effb70` |
| Transaction 2 (`acknowledgeIOU`) | `0x5e08ffe0ddc65f53f962063cf3fcf7e405ce1eacc58eb9c41d6da26f456d1437` |
| Team members' full names | to be confirmed by Katlego and Kamo |

Do not submit `0xDe374B9c20Ce731C8a69986e6A36889ee28415D6`: it was the first deployment, retired because its keys were exposed.

## Demo script (J1b)

Kamo narrates; Katlego operates the phone page. The timed script is [demo-script.md](demo-script.md).
