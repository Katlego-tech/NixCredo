# ShopCredit: research findings on informal shop credit in South Africa

Date: 2026-11-28 (Team1 x OKX Mini Hackathon, Johannesburg). Research time-boxed to about 20 web searches and page fetches.

## Summary

Spaza shops and other township retailers routinely sell to known customers on credit until payday or grant day, and credit is one of the reasons customers choose them over supermarkets. The evidence for this is solid but mostly qualitative: I found no recent national figure for the share of shops that give credit or for the amount lost to bad debt. The sector is large (industry estimates of about 150,000 spaza shops and an informal retail market of about R157 billion). On the law, a debt for goods sold is enforceable for three years, and every acknowledgement or part-payment by the customer restarts that three-year clock, which is the strongest legal reason to record acknowledgements and repayments with a date and a signature. The National Credit Act applies only in a limited way, if at all, when no interest or late fee is charged. Ledger apps in India (Khatabook, OkCredit) reached millions of merchants, which shows demand for a digital credit book; a customer-signed, shared record is what a blockchain adds over those apps, and "a normal database could do this" is the counter-argument the team should expect.

How to read confidence: **high** = I read the primary text or two independent sources agree; **medium** = one credible source, or a secondary summary of a primary source; **low** = seen only in a search-result summary, not on the page itself.

## Verified findings

### How informal shop credit works

1. **Spaza shops give short-term credit to customers they know, repaid when salaries or SASSA grants arrive.** Confidence: medium (newspaper quote and industry commentary, not a study).
   - Evidence: a Business Day report on the 2022 Township CX survey quotes a resident saying that before SASSA grants or salaries arrive they get items on credit at spaza shops "for two to three days". The same reporting says local stores offer credit at month-end in a way large retailers do not, and that the owner's personal relationship with customers matters.
   - Sources: https://www.businessday.co.za/bd/companies/retail-and-consumer/2022-06-29-township-residents-spending-more-at-spaza-shops-poll-shows/ ; https://www.pressreader.com/south-africa/daily-dispatch/20220701/281857237230158

2. **Credit is one of the listed reasons customers prefer spaza shops.** Confidence: medium (the 2026 source is a preprint, not peer reviewed).
   - Evidence: a 2026 preprint on Tlhabane township, Rustenburg, lists proximity, convenience, small pack sizes, credit and the personal relationship with the shopkeeper as what customers value.
   - Source: https://www.preprints.org/manuscript/202610.0349

3. **In older academic surveys, a large share of spaza customers bought on credit.** Confidence: low (figures seen only in search-result summaries; I could not open the papers, and the attribution to a specific paper is not confirmed).
   - Evidence as summarised by the search tool: in one survey of spaza shops that were part of a loan scheme, credit was extended to 81.7% of regular customer households; a 2010 student project in Monwabisi Park, Cape Town, reported 47% of customers buying on credit with an average allowance of R11.26 per customer.
   - Candidate sources (not read in full): https://www.tandfonline.com/doi/full/10.1080/03768350500163030 (Ligthelm, Development Southern Africa, 2005; returned HTTP 403) ; https://wp.wpi.edu/capetown/projects/p2010/spaza/spaza-shops/
   - Do not put these two numbers on a slide without opening the papers.

4. **Comparable evidence from India: store credit is concentrated, poorly recorded and costly to chase.** Confidence: medium (blog summary of a working paper; India, not South Africa).
   - Evidence: a London Business School Wheeler Institute post (13 April 2026) summarising Sungu, Alhorr and Srivastava's working paper says about 12% of customers get store credit in a given month but "those borrowers generate over 30% of total store revenue"; roughly half of about 200 surveyed owners kept any written record, with transactions otherwise "scribbled on notebooks and scraps of paper" or remembered; owners "report spending around eight hours per week tracking and enforcing repayment".
   - Source: https://wheelerblog.london.edu/between-trust-and-trade-on-informal-credit-networks-in-india-2/

### Size

5. **About 150,000 spaza shops; informal retail market about R157 billion.** Confidence: medium (industry estimates repeated in the press, not a census).
   - Evidence: the 2022 Township CX report (Rogerwilco), as reported by Daily Maverick and Business Day, cites a Nielsen estimate of about 150,000 spaza shops and puts the informal retail market at an estimated R157 billion, about a third of the FMCG market. A different press source gives about R40 billion a year for the spaza sector alone, with 90% or more of transactions in cash, so the figures depend on the definition used.
   - Sources: https://www.dailymaverick.co.za/article/2022-06-26-the-2022-township-cx-report-shows-residents-trust-local-brands-and-distrust-influencers/ ; https://www.businessday.co.za/bd/companies/retail-and-consumer/2022-06-29-township-residents-spending-more-at-spaza-shops-poll-shows/ ; https://www.iol.co.za/pretoria-news/business-report/spaza-shop-fintech-close-the-gap-in-the-market-19829203

6. **Township residents shop at spazas often, and more than before.** Confidence: medium (marketing-agency surveys).
   - Evidence: the 2022 survey of 1,421 township residents found 44% reported spending more at spaza shops; the 2023 survey of more than 1,000 residents found 51% said they shop at spazas daily, up from 44% the year before.
   - Sources: https://www.businessday.co.za/bd/companies/retail-and-consumer/2022-06-29-township-residents-spending-more-at-spaza-shops-poll-shows/ ; https://www.dailymaverick.co.za/article/2023-06-07-township-economy-thrives-while-spaza-shops-offer-better-value

### Evidence of the problem

7. **Bad debt from giving too much credit is a named problem for spaza owners, and defaults rise in hard times.** Confidence: low to medium (search-result summaries of academic papers; pages not opened).
   - Evidence as summarised by the search tool: in the loan-scheme survey in finding 3, owners listed allowing too much credit and so incurring bad debts among their top problems (17.1%). A 2025 paper on spaza shops and community resilience says credit systems help the community but expose shop owners to liquidity risk and late repayment, with shopkeepers noting higher default rates in hard times.
   - Candidate sources: https://www.tandfonline.com/doi/full/10.1080/03768350500163030 ; https://www.researchgate.net/publication/398554795_Spaza_Shops_and_Community_Resilience_in_Post-Pandemic_South_Africa_A_Sustainable_Livelihoods_Framework_Analysis

8. **Without a trusted record, some shopkeepers take harsher security: SASSA cards.** Confidence: medium (advocacy group's helpline observations reported in the press).
   - Evidence: Briefly News, citing Black Sash, reports that spaza shop owners confiscate SASSA cards when customers take food on credit.
   - Source: https://briefly.co.za/south-africa/205269-organisation-concerned-rise-loan-sharks-withholding-sassa-cards
   - Relevance: a signed acknowledgement is a far less harmful form of assurance than holding someone's grant card.

9. **Poor records hold spaza shops back more generally.** Confidence: medium.
   - Evidence: BFA Global's Digital Spazas work (2 December 2022, Winiecki and Mburu; demand research with 100 spazas) notes that "most spazas blend their personal and business finances". Note that this article is about suppliers giving stock credit to shops, not shops giving credit to customers; its "default rates of less than one percent" figure is for a supplier stock-credit pilot and must not be quoted as a customer default rate.
   - Source: https://bfaglobal.com/digital-spazas/insights/how-credit-can-unlock-growth-and-contribute-to-the-financial-health-of-spazas-in-south-africas-informal-economy/

### Law (not legal advice; the team is not giving any)

10. **A debt for goods sold prescribes after three years, and an acknowledgement restarts the clock.** Confidence: high for section 14 (statute text read); high for the three-year period (law-firm commentary and case law; section 11(d) text itself not read).
    - Evidence: Prescription Act 68 of 1969, section 14(1): "The running of prescription shall be interrupted by an express or tacit acknowledgement of liability by the debtor." Section 14(2): prescription "shall commence to run afresh from the day on which the interruption takes place".
    - Sources: https://api.acts.co.za/prescription-act-1969/14__interruption_of_prescripti.php ; https://www.cliffedekkerhofmeyr.com/en/news/publications/2020/dispute/Dispute-Resolution-Alert-22-September-2020-Your-time-is-up-An-analysis-of-Investec-Bank-Limited-v-Erf-436-Elandspoort-Pty-Ltd-and-the-interpretation-of-the-Prescription-Act-.html

11. **A part-payment can count as a tacit acknowledgement that interrupts prescription.** Confidence: medium (search summary of the judgment; judgment not read in full).
    - Evidence: Investec Bank Limited v Erf 436 Elandspoort (Pty) Ltd [2020] ZASCA 104 (16 September 2020) considered whether payments were acknowledgements of liability that interrupted prescription; a payment was treated as a tacit acknowledgement of liability.
    - Source: https://lawlibrary.org.za/akn/za/judgment/zasca/2020/104
    - Relevance: each on-chain repayment is a dated, attributable record of exactly the kind of act that restarts the three years.

12. **National Credit Act 34 of 2005: an "incidental credit agreement" gets only limited application of the Act, and it only arises when a late fee, interest or a higher late price is charged.** Confidence: high for section 5 (summary of the statute text read); medium for the conclusion about interest-free shop credit (my reading of the structure, see "Could not verify").
    - Evidence: section 5(1) applies only listed parts of the Act to an incidental credit agreement (Chapters 1, 2, 7, 8, 9; sections 54 and 59 of Chapter 3; parts of Chapters 4, 5 and 6). Chapter 3 Part A (registration) is not in the list. Section 5(2) deems the agreement to be made 20 business days after the supplier first charges a late payment fee or interest, or after a pre-determined higher price first applies. Section 5(3)(b) allows a fee or interest only if it was disclosed to and accepted by the consumer on or before the date of supply. Section 1 defines "credit" as "a deferral of payment of money owed to a person, or a promise to defer such a payment".
    - Sources: https://www.acts.co.za/national-credit/5__limited_application_of_act_to_incidental_credit_agreements ; https://www.acts.co.za/national-credit/1__definitions
    - Practical reading: an IOU with no interest, no fee and no higher late price does not trigger section 5(2). The contract should therefore have no interest or late-fee feature. That keeps the design on the simplest legal footing.

13. **The credit-provider registration threshold is nil (R0) since 2016.** Confidence: high.
    - Evidence: Government Notice 513, Government Gazette 39981, 11 May 2016: the threshold under section 42(1) "is nil (R0)". It was previously R500,000; law-firm notes say the change took effect on 11 November 2016. Section 40(1) requires registration if total principal debt owed under all outstanding credit agreements exceeds the threshold.
    - Sources: https://www.gov.za/sites/default/files/gcis_document/201605/39981gon513.pdf ; https://www.simmons-simmons.com/en/publications/ck0a1p388mwuu0b36e1k240kt/02-change-in-threshold-for-registration-as-a-credit-provider ; https://serr.co.za/the-national-credit-act-and-zero-registration-threshold
    - Why it matters: if a shop did charge interest so that its IOUs became credit agreements, there is no small-lender exemption by amount. Another reason to keep the contract interest-free.

14. **Electronic signatures are recognised: where the parties themselves want a signature, an ordinary electronic signature is enough.** Confidence: medium to high (law-firm commentary on the SCA judgment; I did not read section 13 or the judgment directly).
    - Evidence: in Spring Forest Trading CC v Wilberry (SCA, 2015), typed names at the foot of emails satisfied the electronic signature requirement in section 13(3) of the Electronic Communications and Transactions Act 25 of 2002. The court read "required by law" in section 13(1) (which demands an advanced electronic signature) as meaning required by statute, not a signature requirement set by the parties. Caution: Global and Local Investment Advisors v Fouche (SCA, 2021), which involved fraudulent emails, took a stricter line, and commentators disagree about how the two fit together.
    - Sources: https://www.cliffedekkerhofmeyr.com/en/news/publications/2015/dispute-resolution/dispute-resolution-matters-18-june-email-signatures-the-modern-autograph.html ; https://werksmans.com/electronic-signatures-recent-developments/
    - Relevance: no statute requires an acknowledgement of debt for goods sold to be signed by hand, so a wallet signature is at least arguably an electronic signature under section 13(3). No court has ruled on a blockchain wallet signature that I could find, so say "designed to be usable as evidence", not "legally binding".

### Existing digital attempts

15. **Khatabook (India)**: digital credit ledger for small merchants. TechCrunch reported 5 million merchants in 2020 and later more than 8 million. Confidence: medium. https://techcrunch.com/?p=1888997 ; https://techcrunch.com/?p=1991180
16. **OkCredit (India)**: digital "udhar khata" (credit book). YourStory (December 2021) reported almost 40 million registrations and 5.5 million daily active users. Confidence: medium. https://yourstory.com/2021/12/okcredit-helping-small-businesses-maintain-credit-transactions
17. **My Spaza (app store listing)**: point-of-sale app for spaza owners with a "Customer Credit" feature that records what customers owe, tracks repayments and flags overdue debt. Confidence: low (vendor's own listing; no usage figures). https://apps.apple.com/us/app/id6764386379
18. **South African spaza fintech has mostly gone the other way**: stock credit to the shop (Zande: interest-free stock credit for up to 14 days; Yebo Fresh and Vuleka pilots) and payments (Spazapp with Masterpass, Shop2Shop), not a customer credit book. Confidence: medium. https://www.iol.co.za/pretoria-news/business-report/spaza-shop-fintech-close-the-gap-in-the-market-19829203 ; https://bfaglobal.com/digital-spazas/insights/how-credit-can-unlock-growth-and-contribute-to-the-financial-health-of-spazas-in-south-africas-informal-economy/
    - What 15 to 18 show: tens of millions of small merchants adopted a free digital credit book in India, so the demand is real; in South Africa the customer-side credit book looks under-served. All of these are single-party ledgers: the shopkeeper writes the record and the customer does not sign it.

### Why blockchain rather than a notebook app

19. **Precedent: Twiga Foods and IBM in Kenya (2018) put small traders' order and repayment history on a blockchain to build credit histories.** Confidence: medium.
    - Evidence: an IBM Research executive: "If you put the whole transaction history on the blockchain, then you have something that doesn't change forever and you are forming the history". The same coverage carries the caveat from an IBM executive: "I wouldn't say that blockchain technology will solve the challenges that affect this group of transactors... I would say it has got the potential to."
    - Source: https://www.americanbanker.com/payments/articles/blockchain-opens-up-kenyas-20-billion-informal-economy
20. **Strongest counter-argument (my assessment; I found no published critique specific to shop credit):** a hosted database with customer confirmation by SMS or app would give most of the same benefit with no gas fees, no wallets and no key management, and the customers in question often have feature phones. The honest answer is narrow: the chain gives a record that neither the shopkeeper nor the app vendor can alter or delete, that the customer co-signs, and that survives the vendor shutting down. That is a real but modest advantage, and the pitch should claim only that.

## Useful for the pitch

- "South Africa has an estimated 150,000 spaza shops in an informal retail market of about R157 billion." (finding 5; say "estimated")
- "Customers buy on credit until payday or grant day; it is one of the reasons they choose the spaza over the supermarket." (findings 1, 2)
- "Today the record is one person's notebook. In ShopCredit both sides sign the same record." (findings 4, 15 to 18)
- "Under the Prescription Act a debt lapses after three years, but every acknowledgement or part-payment restarts the clock. ShopCredit timestamps both." (findings 10, 11)
- "No interest and no late fees, by design: that keeps the IOU outside the heavier parts of the National Credit Act." (findings 12, 13; say "by our reading")
- "Ledger apps in India reached millions of merchants, so shopkeepers will use a digital credit book. None of them has the customer sign." (findings 15, 16)

## Contract design note (my own reasoning, not a sourced finding)

**Minimum data model.** One struct per IOU, stored in a mapping by id:

- `shop` (address): the retailer's wallet, set to `msg.sender` at creation.
- `customer` (address): the customer's wallet.
- `principal` (uint256): amount owed, in the smallest unit of the test token.
- `repaid` (uint256): running total repaid.
- `status` (enum): `Proposed`, `Acknowledged`, `Settled`, optionally `Cancelled`.
- `refHash` (bytes32): hash of the off-chain details (see below). Optional but useful.
- `createdAt`, `acknowledgedAt`, `settledAt` (uint64 timestamps). These dates are what matter for prescription (findings 10, 11).

No interest rate, no late fee, no due-date penalty (findings 12, 13).

**Functions, mapped to the four required features.**

1. Create an IOU: `createIOU(customer, amount, refHash)` callable by the shop; status `Proposed`; emits `IOUCreated`.
2. Record acknowledgement: `acknowledge(id)` callable only by the named customer; status `Proposed` to `Acknowledged`; emits `IOUAcknowledged`. The customer's transaction signature is the acknowledgement. Repayments are rejected before acknowledgement.
3. Partial repayments: `repay(id, amount)`; requires `Acknowledged`; requires `amount > 0` and `repaid + amount <= principal` (reject overpayment instead of holding a surplus); pulls the test token from the payer to the shop with `transferFrom`, or accepts native test AVAX and forwards it; emits `Repayment(id, amount, remaining)`.
4. Close on full settlement: inside `repay`, when `repaid == principal`, set status `Settled`, set `settledAt`, emit `IOUSettled`. Closing must be automatic, not a separate call, so the account cannot stay open after the last cent.

Also worth five lines each: `cancel(id)` by the shop while still `Proposed`; a view `outstanding(id)`.

**Acknowledgement options.**

- Simplest and safest for a demo: the customer calls `acknowledge` from their own wallet. Cost: the customer needs test AVAX for gas.
- Better for the real user (a customer with no gas): the customer signs an EIP-712 typed message `(iouId, shop, customer, amount, refHash, chainId, contract)` off-chain, and the shop submits it with `acknowledgeWithSig(id, signature)`. The contract recovers the signer with `ECDSA.recover` and checks it equals `customer`. Bind the signature to the chain id and contract address and mark the IOU acknowledged so it cannot be replayed. Use OpenZeppelin's `EIP712` and `ECDSA`, not hand-written recovery.
- Whichever is used, show the customer the amount in plain language before they sign; that is what makes it an acknowledgement and not just a click.

**Cash repayments.** Most real repayments would be in cash. The track asks for the contract to accept repayments, so token repayment is the core path. If time allows, a `recordCashRepayment(id, amount)` callable by the shop only is safe in one direction: the shop is the party that loses by recording a payment, so the shop cannot use it to cheat the customer.

**No personal data on-chain.**

- Store only wallet addresses, amounts, timestamps and a hash. No names, phone numbers, ID numbers, addresses or item lists, not even in event logs or revert strings.
- Keep the human details (customer nickname, what was bought) off-chain in the shop's app, and store `refHash = keccak256(details, randomSalt)` on-chain. The salt matters: without it, a short string such as a phone number can be recovered from its hash by guessing.
- A wallet address reused across IOUs is a pseudonym that links all of a customer's debts, visible to anyone. For the demo, say so plainly; a later version could use a fresh address per customer per shop.
- Anything written on-chain cannot be erased, which is the opposite of what privacy law expects for personal information. Keeping the chain free of personal data is the only clean answer.

**Safety basics.** Checks before state changes before token transfer; `ReentrancyGuard` on `repay`; OpenZeppelin `SafeERC20`; custom errors; tests for: repayment before acknowledgement, acknowledgement by the wrong address, overpayment, repayment after settlement, exact final payment closing the account, and replay of a signature.

## Could not verify

- **A national figure for the share of spaza shops that give customer credit, or the share of households buying on credit from them.** I looked for FinScope, Stats SA, Sustainable Livelihoods Foundation, Trade Intelligence, Nielsen and the Competition Commission grocery retail market inquiry; none surfaced a figure. The 81.7% and 47% figures in finding 3 are old, from small samples, and I could not open the papers.
- **A rand value or rate of bad debt on spaza customer credit**, or a documented case of a shop closing because of unpaid customer credit. The 17.1% figure in finding 7 is unconfirmed for the same reason.
- **Typical amounts and terms, the exercise book as the recording method, and whether interest is charged in South Africa.** "On the book" in an exercise book and interest-free credit are widely described anecdotally, but I found no source I can quote for either. The only term found is the "two to three days" quote in finding 1. Do not state "interest-free" or an average amount as fact.
- **Disputes or lost records** specifically: no sourced South African finding. The India study (finding 4) is the nearest evidence on poor records.
- **The full definition of "incidental credit agreement"** in section 1 of the National Credit Act: the page truncated after "an account was tendered for goods or services that have been provided to the consumer". My recollection is that it continues with two conditions (a late fee or interest becoming payable, or two prices quoted with the higher applying after a date), which matches section 5(2), but I did not read it in this session.
- **Whether a purely interest-free, fee-free shop tab is a "credit agreement" at all** under section 8 of the National Credit Act, and whether a supplier under an incidental credit agreement must register. Section 5(1) leaves out the registration part of Chapter 3, which points to "no", but I found no source that says so directly. A lawyer or the National Credit Regulator should confirm before any real-world use.
- **The text of section 13 of the Electronic Communications and Transactions Act** and of section 11(d) of the Prescription Act: relied on commentary, not the statute pages. Also not checked: section 15 of the same Act on the admissibility of data messages as evidence, which is probably the more relevant section for an on-chain record.
- **Any court decision on a blockchain or wallet signature** as an electronic signature or as an acknowledgement of debt in South Africa: none found.
- **A published critique of blockchain for informal shop credit**: none found; finding 20 is my own assessment.
- **South African apps**: no usage numbers for any customer credit-book app; nothing found for Kazang, Vuleka or Yebo Fresh offering one.

## Sources

- https://www.businessday.co.za/bd/companies/retail-and-consumer/2022-06-29-township-residents-spending-more-at-spaza-shops-poll-shows/
- https://www.pressreader.com/south-africa/daily-dispatch/20220701/281857237230158
- https://www.dailymaverick.co.za/article/2022-06-26-the-2022-township-cx-report-shows-residents-trust-local-brands-and-distrust-influencers/
- https://www.dailymaverick.co.za/article/2023-06-07-township-economy-thrives-while-spaza-shops-offer-better-value
- https://www.preprints.org/manuscript/202610.0349
- https://www.iol.co.za/pretoria-news/business-report/spaza-shop-fintech-close-the-gap-in-the-market-19829203
- https://briefly.co.za/south-africa/205269-organisation-concerned-rise-loan-sharks-withholding-sassa-cards
- https://bfaglobal.com/digital-spazas/insights/how-credit-can-unlock-growth-and-contribute-to-the-financial-health-of-spazas-in-south-africas-informal-economy/ (read in full)
- https://wheelerblog.london.edu/between-trust-and-trade-on-informal-credit-networks-in-india-2/ (read in full)
- https://www.tandfonline.com/doi/full/10.1080/03768350500163030 (not readable, HTTP 403)
- https://wp.wpi.edu/capetown/projects/p2010/spaza/spaza-shops/ (page opened; relevant text not reached)
- https://www.researchgate.net/publication/398554795_Spaza_Shops_and_Community_Resilience_in_Post-Pandemic_South_Africa_A_Sustainable_Livelihoods_Framework_Analysis (not opened)
- https://api.acts.co.za/prescription-act-1969/14__interruption_of_prescripti.php (read)
- https://lawlibrary.org.za/akn/za/judgment/zasca/2020/104 (not opened)
- https://www.cliffedekkerhofmeyr.com/en/news/publications/2020/dispute/Dispute-Resolution-Alert-22-September-2020-Your-time-is-up-An-analysis-of-Investec-Bank-Limited-v-Erf-436-Elandspoort-Pty-Ltd-and-the-interpretation-of-the-Prescription-Act-.html (not opened)
- https://www.acts.co.za/national-credit/5__limited_application_of_act_to_incidental_credit_agreements (read)
- https://www.acts.co.za/national-credit/1__definitions (read in part)
- https://www.gov.za/sites/default/files/gcis_document/201605/39981gon513.pdf (not opened; quoted in search results)
- https://www.simmons-simmons.com/en/publications/ck0a1p388mwuu0b36e1k240kt/02-change-in-threshold-for-registration-as-a-credit-provider (not opened)
- https://serr.co.za/the-national-credit-act-and-zero-registration-threshold (not opened)
- https://www.cliffedekkerhofmeyr.com/en/news/publications/2015/dispute-resolution/dispute-resolution-matters-18-june-email-signatures-the-modern-autograph.html (not opened)
- https://werksmans.com/electronic-signatures-recent-developments/ (not opened)
- https://techcrunch.com/?p=1888997 and https://techcrunch.com/?p=1991180 (not opened)
- https://yourstory.com/2021/12/okcredit-helping-small-businesses-maintain-credit-transactions (not opened)
- https://apps.apple.com/us/app/id6764386379 (not opened)
- https://www.americanbanker.com/payments/articles/blockchain-opens-up-kenyas-20-billion-informal-economy (not opened)

"Not opened" means the claim rests on the search tool's summary of that page, so check the page before quoting it on a slide.
