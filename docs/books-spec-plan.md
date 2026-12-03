# Books Spec Plan (Dec 3, 2026)

Source: two documents Abraham sent on Dec 3, 2026, read in full:
- "Bookkeeping System Developer Specification (REVISED)", 16 pages, dated Dec 2, 2026 (marked **D** below, with its section number).
- "Additional Bookkeeping System Requirements", 8 pages (marked **R** below, with its section number).

Rules for this plan (Abraham's BOOKS SPEC message):
- An item that already exists exactly is only regression-tested. A partly built item is finished. A new item is built in full.
- Every new feature sits behind its own Books Options switch or selector, shown in Admin, **Off to start**.
- Where a document item conflicts with something Abraham already decided, his decision stays on as the default, and the
  document's version is built beside it as a switch, Off to start (logged under Conflicts).
- Money: no money leaves the business without the Owner's express approval. Every refund needs the Owner's approval of
  that exact refund, every time. No automatic retries that could double-charge. No stored card numbers or CVV. Time
  tracking never becomes payroll by itself. All money, refund, payroll and charge features stay Off and Owner only.
- Payment processing setup and merchant accounts are not changed by this work.
- Nothing that costs money is signed up for; each one is listed with its price under Costs.
- New customer-facing words stay draft until Abraham approves the exact text.
- Testing never charges, refunds, voids or deletes live customer data.

Status key: **Exists** (built and working; regression test only), **Partly** (some of it is built; finish the rest),
**New** (not built yet), **Not code** (a document or a sign-off, written as a doc, not a feature).

## Counts

| | Items |
|---|---|
| Items in the two documents (grouped as below) | 192 |
| Already exist | 40 |
| Partly built | 81 |
| New | 62 |
| Not code (documents and sign-offs) | 9 |
| Conflicts with decided items | 7 |
| Costs needing Abraham's yes | 5 (one of them free) |

## Conflicts with decided items (logged)

| # | Document item | Abraham's decision (stays on, the default) | Document's version (built beside it, Off) |
|---|---|---|---|
| X1 | R2 and the BOOKS SPEC message, rule 4: every refund needs the Owner's approval of that exact refund; staff may only prepare a request. | Nov 30, 2026: a Secretary the Owner allowed (the "Can Refund" permission) may refund. Live refunds are still off until Abraham approves them. | Rule 4 of the BOOKS SPEC message says this one is mandatory, so the refund request flow is built and the "Can Refund" permission becomes "Can Prepare a Refund Request". Question Q1 asks Abraham to confirm; the old behavior stays available as a selector choice, Owner only. |
| X2 | D2.2 and D5: a deposit for a future event is a liability, not income, until earned (accrual recognition rule). | Today's books count money on the day it comes in (cash basis); the Deposit category (B-20) is an option. | Selector "Deposits for Future Events": today (income when received) / held as a liability until the event day / held until the event is marked done. Off to start. |
| X3 | D4 and D7: tax rates are date-effective by jurisdiction. | B4: 8.125% for every order. | Already sent to Pricing (rate by date and per-item tax class); the Books side reads whichever rate the order stored. |
| X4 | D14.2: MFA for every user and fresh re-authentication for sensitive actions. | Admin sign-in with a one-time code by text or email (the decided sign-in rules). | Option "Confirm Again Before Sensitive Books Actions": Off / a new one-time code / a typed confirmation phrase, for reopening a month, reopening a reconciliation, changing a vendor's payment details and approving a refund. |
| X5 | D3: chart of accounts import approved by the accountant. | B3: chart of accounts and opening cash are Owner only (enforced in BK-07). | Option "Accountant May Import the Chart of Accounts": Off (decided) / import as a draft for the Owner to approve. |
| X6 | D8: bill approval thresholds by amount, vendor and category. | B2: the purchase log records any expense when it is entered (no approval step). | Option "Bills Need the Owner's Approval Above": Off (decided) / an amount / an amount per category / every new vendor. |
| X7 | D12: all reports can be filtered by location and business line. | Middletown is served but never shown on the public website. | Admin-only filters; nothing about Middletown reaches the public website. Not a real conflict, logged so it stays that way. |

## Costs needing Abraham's yes (nothing signed up for)

| Service | What for | Price as the documents state it (confirm in the vendor's own dashboard before any yes) |
|---|---|---|
| Plaid | Read-only bank feed (D4.1) | Free Trial for eligible new US teams, capped at 10 production connections; after that, priced by product and usage (Transactions price shown only in the Plaid dashboard). Free fallback: bank file import (CSV, OFX, QFX), already built for CSV and finished here for OFX and QFX. |
| QuickBooks Online | Send-only export by API (D16) | Separate QuickBooks subscription (price from Intuit; promotional prices are not permanent). Free fallback: the QuickBooks CSV and IIF exports that already exist. |
| ACH through a new provider | Bank payments from customers (D6) | Stripe ACH Direct Debit 0.8%, capped at $5.00 per payment; compare with Sola's own ACH price first. Payment setup is not changed by this work. |
| Paid receipt OCR | Reading receipt photos (D8) | Per-page or per-image price from the vendor. Free fallback: manual entry from the photo (built), plus free parsing of a typed or emailed receipt's text. |
| IRS IRIS | 1099 filing (D9) | Free (IRS Taxpayer Portal). Needs a Transmitter Control Code registration by Abraham; listed so he decides. |

## Questions for Abraham (every option is built behind a switch; work goes on)

- Q1: Confirm X1: refunds always need your approval of the exact refund, and a Secretary only prepares a request?
- Q2: Deposits for future events: count them as income when received (today), or hold them until the event day?
- Q3: Bill approval above what amount, if any?
- Q4: Insurance and permit reminders: how many days before expiry (choices 90, 60, 30, 14, 7; default 30)?
- Q5: Which of the costs above, if any, may be looked at further?
- Q6: Who is the accountant (name and email) for time-limited accountant access?

## Implementation order (the documents' Section 22)

Each phase is pushed as soon as its tests pass, and goes live with main's next merge.

### Phase 0: audit and safety baseline
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P0-1 | D preface 1 to 3, R final | Central money guard: no payment, refund, transfer, bill payment, subscription or renewal runs unless an Owner approval record matches the exact action, amount, recipient and source; it stops otherwise. | Partly | New `src/lib/money-approval.ts`: single-use approval records (Owner only, exact amount and target, expiry); used by every refund path; test that every path refuses without one. |
| P0-2 | D preface 2 | Approval screen shows action, payee, amount, reason, source, date, one-time or recurring. | Partly | One approval card used by refunds and (later) bills. |
| P0-3 | D preface 2, D18 | Paid service approval screen: provider, plan, trial end, billing, price, overage, renewal, cancellation, monthly and annual cost. | New | Vendor-cost register (P0-6) with a locked "Approve" that only records the Owner's yes; it never signs up. |
| P0-4 | D preface 3 | Money-movement features disabled by default. | Exists | Regression test. |
| P0-5 | D preface 3, R1 | No stored bank passwords, full card numbers or CVV. | Exists | `assertNoCardNumber`; regression test. |
| P0-6 | D18 | Vendor-cost register: service, purpose, plan, accounts, billing cycle, price, renewal, usage, cancellation. | New | Books, Settings, "Paid Services"; Owner only; Off to start. |
| P0-7 | D18 | Usage caps and trial alerts; pause instead of overage. | New | Reminder before a trial end date in the register; no integration exists to pause yet. |
| P0-8 | D preface 3, R6 test 5 | No hidden bypass (API, webhook, admin screen, job, service account). | Partly | Test that scans every server action and route that can refund or charge for the guard. |
| P0-9 | D1 | Screen-by-screen feature inventory, data-flow diagram, integration list, permissions matrix, price sheet. | Not code | `docs/books-inventory.md`. |
| P0-10 | R7 | List of every connected service, payment permission and automated money function. | Not code | Same doc, plus an Admin page reading it. |
| P0-11 | D15 | Backups: daily, separate storage, RPO and RTO, quarterly restore test, pre-migration backup. | Partly | Books files backup exists; add the restore-test reminder (quarterly) and the RPO/RTO record in Settings. |
| P0-12 | D1 | Staging and rollback plan. | Not code | Preview branch already noindex; document the rollback. |

### Phase 1: accounting correctness
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P1-1 | D2.1 | Double-entry ledger; every posting balances. | Exists | gl.ts; regression test. |
| P1-2 | D2.1 | Unique ID, date, creator, amount, tax, account, status, documents for each event. | Exists | Regression test. |
| P1-3 | D2.1 | Posted entries never overwritten; corrections by reversing entries. | Exists | reverseEntry, reverseJournal, audit trigger; acceptance test 10. |
| P1-4 | D2.1 | Draft, pending, approved, posted, voided, reversed, reconciled, closed kept distinct. | Partly | Add reconciled and closed as shown statuses on entries. |
| P1-5 | D2.1 | Duplicate prevention by source IDs. | Exists | Regression test. |
| P1-6 | D2.1 | Transaction date and posting date. | Partly | Add a posting date (defaults to the entry date). |
| P1-7 | D2.1 | Who viewed sensitive records. | Partly | Log views of tax IDs, W-9s and bank details (option, Off). |
| P1-8 | D2.2 | Cash or accrual reporting with the method and its date shown on reports. | Partly | Method exists; show it and its effective date on every report. |
| P1-9 | D2.3 | Monthly, quarterly, annual periods; fiscal-year start month. | Partly | Fiscal start month option. |
| P1-10 | D2.3 | Closing blocks posting in that period. | Exists | book_locks; acceptance test 11. |
| P1-11 | D2.3 | Reopen with Owner re-authentication, reason, audit, Owner notice. | Partly | Reason and audit exist; add re-authentication (X4) and the notice. |
| P1-12 | D2.3 | Late bank data for a closed period flagged, not posted. | New | Bank import puts it on a Review list. |
| P1-13 | D2.3 | Close checklist: bank differences, uncleared deposits, unpaid bills, unapplied credits, tax, missing documents. | Partly | Year close exists; add a month close checklist. |
| P1-14 | D3 | Business profile: legal name, DBA, address, EIN, fiscal year, method, numbering. | Partly | Add the missing fields. |
| P1-15 | D3 | Tax IDs encrypted and masked; revealed to Owner or accountant only. | New | Encrypted column, masked display, reveal logged. |
| P1-16 | D3 | Setup wizard for opening balances (bank, cards, cash, AR, AP, assets, loans, equity). | Partly | Opening cash exists; add the rest. |
| P1-17 | D3 | Opening entries must balance before setup is marked complete. | New | Check and block. |
| P1-18 | D3 | Chart of accounts import; system accounts protected. | Partly | X5; protect system accounts. |
| P1-19 | D3 | Setup completion dashboard. | New | Card on Settings. |
| P1-20 | D4.2 | Bank import with pending/posted, dates, description, amount, account, ID. | Partly | Add pending/posted and posting date. |
| P1-21 | D4.4 | OFX and QFX import (free fallback). | New | Parser plus tests; CSV exists. |
| P1-22 | D4.2 | Match bank lines to invoices, payments, payouts, bills, transfers. | Partly | autoMatch exists; extend to bills and transfers. |
| P1-23 | D4.2 | Match confidence and reason; uncertain stays a suggestion. | New | Score and reason shown. |
| P1-24 | D4.2 | Match, Categorize, Split, Transfer, Exclude, Flag for Owner. | Partly | Add Split, Transfer and Flag. |
| P1-25 | D4.2 | A bank line never creates a second income entry. | Exists | Acceptance test 4. |
| P1-26 | D4.2 | Reviewer, decision and date in the audit. | Partly | Audit each decision. |
| P1-27 | D4.3 | Reconcile to a statement: beginning, ending, date, cleared items, difference. | Partly | bankCheck exists; add statement reconciliation. |
| P1-28 | D4.3 | Uncleared checks, deposits in transit, duplicates, missing entries. | New | Lists on the reconciliation. |
| P1-29 | D4.3 | Reconciled only at zero difference or an Owner-approved adjustment. | New | Block. |
| P1-30 | D4.3 | Permanent snapshot, statement file, who and when. | New | New table, append only. |
| P1-31 | D4.3 | View and print prior reconciliations; reopen with Owner and reason. | New | Page and print. |
| P1-32 | D4.1 | Never change a reconciled bank line by itself. | Partly | Lock reconciled lines. |
| P1-33 | D5, X2 | Deposits held as a liability until earned (recognition rule). | Partly | Selector X2. |
| P1-34 | D5 | Deposit balance by future event, customer, item; flag cancelled or moved events. | New | Report. |
| P1-35 | D6 | Gross sales, fees, refunds, chargebacks, net payout kept apart. | Exists | payoutReconciliation; acceptance test 5. |
| P1-36 | D6 | Settlement batches and the payments in each; unmatched payouts on an exception list. | Partly | Exception list. |

### Phase 2: core operations
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P2-1 | R2 | Refund request flow: staff prepare, Owner approves that exact refund (X1). | New | Refund requests table, approval card with the 8 facts, single-use approval. |
| P2-2 | R2 | The approval shows customer, original payment, amount paid, earlier refunds, proposed amount, reason, order or invoice, where it goes. | Partly | refundsFor and refundable exist; one card shows all eight. |
| P2-3 | R2, D6 | No refund over what was collected less earlier refunds; no duplicates (idempotency). | Exists | Regression test and acceptance test 9. |
| P2-4 | R2 | Refund only to the original payment. | Exists | Regression test. |
| P2-5 | D6 | Refunds above a threshold, to another method, or after a period close need the Owner. | Partly | Covered by P2-1 (every refund). |
| P2-6 | R1 | No unexpected extra charge to a customer without authorization. | Partly | Test (R6 test 2); charge paths need the customer's own checkout. |
| P2-7 | R1 | Failed or uncertain payment stops and is flagged; no automatic retry. | Exists | "unknown" refund status, payment watch; regression test. |
| P2-8 | D5 | One customer record links bookings, quotes, invoices, payments, credits, refunds, chargebacks, notes, certificates, statements. | Exists | Regression test. |
| P2-9 | D5 | Parent customer with child locations (a school district). | New | Option, Off. |
| P2-10 | D5 | Invoice from a booking pulls items, dates, delivery, discount, tax, deposit, balance. | Exists | Acceptance test 1. |
| P2-11 | D5 | Quotes: acceptance, conversion, revisions, expiry. | Partly | Quotes exist in Orders; add revision history and expiry on the Books side. |
| P2-12 | D5 | Partial invoices, milestones, credit memos, customer credits, allocations. | Partly | Credits exist; add credit memo and milestone invoice. |
| P2-13 | D5 | POS receipt fields. | Partly | Add transaction ID and remaining balance. |
| P2-14 | D5 | Invoice delivery tracking (sent, delivered if confirmed, viewed, paid, bounced, reminders). | Partly | Add viewed and bounced. |
| P2-15 | D5 | Recurring and batch invoices need a preview and approval. | Partly | Approval step. |
| P2-16 | D5 | Late fees only as a proposal with Owner approval. | Exists | booksLateFee draft; regression test. |
| P2-17 | D5 | Statements: balance-forward, open-item, transaction. | Partly | Add open-item and transaction styles. |
| P2-18 | D5 | Customer payment link on the approved processor. | Exists | Pay page; not changed. |
| P2-19 | D6 | Payment record with processor, method, reference, fees, net, status. | Exists | Regression test. |
| P2-20 | D6 | Chargeback cases: deadline, reason, evidence checklist, submission, result, fees, treatment. | Partly | Add deadline and evidence checklist. |
| P2-21 | R5 | Customer account: invoice, payments, credits, refunds, balance, due date, days overdue, status. | Partly | One account panel. |
| P2-22 | R5 | Collection notes: date, how, what, promised date, follow-up, staff, documents. | New | Notes table; Off to start. |
| P2-23 | R5 | Disputed charges: items, reason, evidence, agreement, delivery records, photos, decision. | Partly | order_disputes exists; add the rest. |
| P2-24 | R5 | Never automatically: late fees, settlements, write-offs, collection agency, concessions, legal demands. | Exists | Nothing does these; test R6 test 8. |
| P2-25 | D7 | Tax by jurisdiction, effective date, item, delivery, exemption. | Partly | X3 (Pricing). |
| P2-26 | D7 | Taxable base, rate, tax and total shown apart. | Exists | Regression test. |
| P2-27 | D7 | Exemption certificates with type, dates, review status, expiry alert. | Partly | Add expiry alert. |
| P2-28 | D7 | Tax adjustments with reason, evidence, user, approval; filed periods never overwritten. | New | Adjustment entries. |
| P2-29 | D7 | Return prep reconciles taxable, exempt, collected, credits, refunds, use tax, payments to the ledger. | Partly | Add use tax and the difference to the liability account. |
| P2-30 | D7 | Pre-filing checklist. | New | Card on Sales Tax. |
| P2-31 | D7 | Filing record (period, preparer, reviewer, date, confirmation, amount, proof). | Partly | Add preparer, reviewer and proof file. |
| P2-32 | D7 | No automatic filing or payment. | Exists | Regression test. |
| P2-33 | D7 | Use tax on purchases with no sales tax. | New | Flag on expenses. |
| P2-34 | D7 | Amended returns tracked without deleting the original. | New | Amendment records. |
| P2-35 | D7 note | NY: a period with no sales is still a filing obligation. | Partly | Acceptance test 15; show empty periods. |
| P2-36 | D8 | Vendor records with W-9 status, terms, default account, 1099 flag. | New | Vendors table; Off to start. |
| P2-37 | D8 | Bills with lines, tax, files, PO, partial payment, credits, balance. | Partly | Add lines and PO link. |
| P2-38 | D8 | Duplicate bill check (vendor, number, amount, date). | New | Warning. |
| P2-39 | D8, X6 | Bill approval thresholds. | New | X6. |
| P2-40 | D8 | Approval shows vendor, amount, due, files, history, changed payment details. | New | Approval card. |
| P2-41 | D8, D test 14 | Vendor payment detail change needs Owner review, re-authentication and an alert. | New | Held change. |
| P2-42 | D8 | Supplier credits linked to the original bill. | New | Credit link. |
| P2-43 | D8 | Purchase orders with their statuses; received items become bills only after review. | New | Purchase orders; Off to start. |
| P2-44 | D8 | Pass-through costs linked to a booking with markup and margin. | New | Option, Off. |
| P2-45 | D8, R3 | Staff reimbursement requests with approval; never paid by itself. | New | Requests; Off; no payout. |
| P2-46 | D8 | No automatic bill payment or reimbursement payout. | Exists | Nothing pays bills; regression test. |
| P2-47 | D8 | Receipt by phone photo or upload; original kept; OCR suggestion with a person confirming. | Partly | Files exist; free text parsing as a suggestion; paid OCR listed under Costs. |
| P2-48 | D9 | Contractor profile with tax classification, W-9 date, 1099 status. | Partly | Staff and 1099 tab; add fields. |
| P2-49 | D9 | W-9 encrypted, Owner and accountant only, masked, access logged. | New | Same as P1-15. |
| P2-50 | D9 | Paid amounts by year, type, processor, voids, refunds, reportable or not. | Partly | people1099; add reportable flag. |
| P2-51 | D9 | Year-end 1099 review list (missing W-9, address, duplicates, threshold). | Partly | Add the checks. |
| P2-52 | D9 | Export files and recipient copies; no direct IRS filing. | Partly | Recipient copy print. |
| P2-53 | D9 | Filing status, acceptance, correction, delivery, proof. | New | Records. |
| P2-54 | D9, R3 | Time clock: worker, in and out, breaks, job, edits and who approved; never payroll. | New | Time entries; Off to start; no pay is ever made from it. |
| P2-55 | R3 | Worker records: rates, owed, paid, payment dates and methods, year-to-date. | Partly | staff_rates exists; add owed and paid view. |
| P2-56 | R3 | Payroll stays separate and Off. | Exists | Nothing runs payroll; R6 test 6. |
| P2-57 | R4 | Insurance policies with company, agent, number, coverage, limits, deductible, dates, premium, schedule, renewal, documents. | New | Insurance table; Off to start. |
| P2-58 | R4 | Insurance claims with incident, booking, equipment, photos, claim number, status, amounts, resolution. | New | Claims table. |
| P2-59 | R4, D10 | Permits, inspections, certifications, vehicle registrations, certificates with renewal dates. | New | Compliance documents table. |
| P2-60 | R4 | Reminders before expiry; never renew, buy, claim or pay by itself. | New | Daily job, held on Shabbos and Yom Tov; R6 test 7. |

### Phase 3: bank and integrations
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P3-1 | D4.1 | Plaid read-only link, only after the Owner approves the price. | New | Built to the switch, Off; no sign-up (Costs). |
| P3-2 | D4.1 | Never collect the bank password. | Exists | Regression test. |
| P3-3 | D4.1 | Tokens server side, encrypted. | New | With P3-1. |
| P3-4 | D4.1 | Account numbers masked (last four). | Partly | Bank tab. |
| P3-5 | D4.1 | Owner-only connect, reconnect, disconnect, status, with re-authentication. | New | With P3-1. |
| P3-6 | D4.1 | "Disconnect All Bank Connections" emergency button. | New | Stops sync jobs at once (R6 test 9). |
| P3-7 | D4.1, D test 8 | Webhook signatures, timestamps and replay checks. | Partly | Stripe exists; add replay window test for every webhook. |
| P3-8 | D4.1 | Duplicate connection warning. | New | With P3-1. |
| P3-9 | D4.1 | Last sync, next sync, state, safe errors. | New | With P3-1. |
| P3-10 | D4.1 | Nightly sync and Update Now, with backoff. | New | Daily job (Hobby plan), Off. |
| P3-11 | D16 | QuickBooks Online send-only, Off. | New | Built to the switch, Off; no subscription (Costs). |
| P3-12 | D16 | QuickBooks IDs, sync status, retries without duplicates, conflict report. | New | With P3-11. |
| P3-13 | D16 | Spreadsheet import with preview, mapping, validation, duplicates, errors, rollback. | Partly | Preview exists; add rollback. |
| P3-14 | D16 | Full export (ledger, accounts, customers, vendors, invoices, payments, bills, tax, assets, reconciliations, files). | Partly | Add the missing tables. |
| P3-15 | D16 | CSV, Excel and PDF exports without QuickBooks. | Exists | Regression test. |
| P3-16 | D12 | Scheduled report emails only after the Owner sets them. | Partly | Daily summary exists; add any report, Off. |
| P3-17 | D6 | ACH comparison before any new provider. | Not code | Costs table; payment setup unchanged. |
| P3-18 | D8 | Paid OCR. | Not code | Costs table only. |

### Phase 4: rental intelligence
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P4-1 | D10 | Each rental item with asset ID, category, cost, life, method, serial, condition, location, status. | Partly | book_equipment; add the missing fields. |
| P4-2 | D10 | Booking linked to items, dates, venue, staff. | Exists | Regression test. |
| P4-3 | D10 | Costs by booking and item (labor, delivery, fuel, repair, cleaning, fees). | Partly | Profit by booking report. |
| P4-4 | D10 | Item utilization (available, booked, blocked, cancelled, count). | Partly | Finish. |
| P4-5 | D10 | Payback per item with assumptions shown. | Partly | Finish. |
| P4-6 | D10 | Damage deposit as a refundable liability with inspection and deductions (Owner approves any deduction). | New | Off to start. |
| P4-7 | D10 | Damage and incident record. | New | Shared with P2-58. |
| P4-8 | D10 | Rain or weather cancellation record (no automatic refund). | Partly | Record fields. |
| P4-9 | D10 | Repair and maintenance log per item with return-to-service approval. | Partly | unit_status_history; add parts, labor, cost. |
| P4-10 | D10 | Delivery route costing (estimates until reviewed). | Partly | Mileage exists; add review status. |
| P4-11 | D10 | Vehicle cost per mile without double counting. | New | Report. |
| P4-12 | D10 | Profit by item, category, business line, location, customer, booking, staff, channel, promotion, season. | Partly | Add the missing filters. |
| P4-13 | D10 | List price against price charged, discounts, promo codes, add-ons. | Partly | discountsGiven; add list price. |
| P4-14 | D10 | Jewish calendar season labels for reports. | Partly | Season filter. |
| P4-15 | D10 | End-of-day cash count with over or short and a supervisor review. | New | Off to start. |
| P4-16 | D11 | Consumable supplies kept apart from rental equipment. | New | Supplies list. |
| P4-17 | D11 | Stock on hand, reserved, reorder point, low-stock alert, damaged, adjustments. | New | With P4-16. |
| P4-18 | D11 | No negative stock without an Owner override and reason. | New | With P4-16. |
| P4-19 | D11 | Fixed assets: invoice, in-service date, salvage, life, method, accumulated depreciation. | Partly | Add salvage and in-service date. |
| P4-20 | D11 | Depreciation method and life never changed by themselves. | Exists | Regression test. |
| P4-21 | D11 | Book value, depreciation, asset register export. | Exists | Regression test. |
| P4-22 | D11 | Disposals with proceeds and gain or loss. | Exists | Regression test. |

### Phase 5: planning and polish
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P5-1 | D12 | Core reports (P&L, balance sheet, cash flow, trial balance, ledger, journal, AR and AP aging, sales, expenses, tax, assets, reconciliation). | Partly | All exist but the reconciliation report (P1-31). |
| P5-2 | D12 | Report filters for every dimension. | Partly | P4-12. |
| P5-3 | D12 | Drill-down from a total to its entries. | Partly | Finish. |
| P5-4 | D12 | Saved layouts; exports show time, period, basis and filters. | Partly | Add the header lines. |
| P5-5 | D12 | Month-end accountant package. | Partly | Year-end exists; add month-end. |
| P5-6 | D12 | Budgets by month, category, business line, location, with variance. | New | Off to start. |
| P5-7 | D12 | 90-day cash forecast with labeled assumptions. | New | Off to start. |
| P5-8 | D12 | Owner dashboard (cash, held deposits, unpaid invoices, bills, tax, unreconciled, free to spend). | Partly | Overview exists; add the rest. |
| P5-9 | D12 | Free-to-spend estimate, never the bank balance; assumptions and a warning. | New | Off to start. |
| P5-10 | D12 | Goals and scorecard. | New | Off to start. |
| P5-11 | D13 | Categorization helper with confidence; accept, edit or reject. | Partly | Confidence (P1-23). |
| P5-12 | D13 | Books check (duplicates, unbalanced, uncategorized, missing receipts, overdue, tax mismatches, stale bank, unusual changes). | Partly | Add the missing checks. |
| P5-13 | D13 | Recurring items make a draft first. | Partly | P2-15. |
| P5-14 | D13, D19 | Alerts (large expense, unusual refund, failed payment, bank failure, deadlines, negative forecast, vendor detail change). | Partly | Owner alerts exist; add the missing ones, Off. |
| P5-15 | D13 | AI helper rules (if ever on): filtered data, no tax IDs, cites records, never posts or pays; each helper can be turned off. | Exists | No AI helper in Books; the rule is written in the doc. |
| P5-16 | D14.1 | Roles: Owner, bookkeeper, staff and driver, accountant (time-limited). | Partly | Accountant access end date. |
| P5-17 | D14.2, X4 | Re-authentication for sensitive actions. | New | X4. |
| P5-18 | D14.2 | Sessions: expiry, idle timeout, device list, revoke all. | Partly | Device list and revoke all. |
| P5-19 | D14.2 | Server-side role checks on every action. | Exists | Acceptance test 22. |
| P5-20 | D14.2 | Owner notices on new devices, permission changes, exports, failed logins. | Partly | Add export notice. |
| P5-21 | D14.3 | Private files, signed links, type and size checks. | Exists | Acceptance test 12. |
| P5-22 | D14.3, D20 | Document retention policy; deletion only through a reviewed retention step. | New | Setting only; nothing is deleted. |
| P5-23 | D14.4 | Append-only audit; no one erases audit records. | Exists | Migration 0126 trigger. |
| P5-24 | D14.4 | Searchable audit report and evidence package. | Partly | Search and download. |
| P5-25 | D17 | Phone-friendly screens and uploads. | Partly | Check each screen at phone width. |
| P5-26 | D19 | Notification preferences, quiet hours, digest; critical security alerts never quiet. | Partly | Digest. |
| P5-27 | D20 | Fraud checks (duplicate invoices, payments, bills; unusual refunds and amounts). | Partly | Add unusual refund pattern. |
| P5-28 | D20 | Correction workflow with reason, approval, reversing entry, link to original. | Exists | B9 Correct (Owner only). |
| P5-29 | D20 | Multi-location reporting. | New | Location tag, Off. |
| P5-30 | D20 | Disaster export with data dictionary and file list. | New | With P3-14. |
| P5-31 | D20 | System health (integrations, jobs, failed jobs). | Exists | System status page. |
| P5-32 | D20 | Approval separation: the one who enters a high-risk bill or refund is not its only approver. | New | Option, Off. |
| P5-33 | D20 | Timestamps in New York time; original dates kept. | Exists | Regression test. |
| P5-34 | D21 | Original A to T checklist statuses after testing. | Not code | Table in `docs/books-inventory.md`. |
| P5-35 | D23 | The 24 acceptance tests. | Partly | `tests/books-spec-acceptance.test.ts`, one test per item. |
| P5-36 | R6 | The 9 financial security tests. | Partly | `tests/books-spec-security.test.ts`. |
| P5-37 | R7 | Developer written confirmation (8 points). | Not code | Written after the tests pass. |
| P5-38 | D24 | Sign-off before launch. | Not code | Abraham and the accountant. |
| P5-39 | D25 | Cost reference notes. | Not code | Costs table above. |
| P5-40 | R1 | Customer checkout records payment, date, amount, customer, booking, invoice and processor number, once. | Exists | R6 test 1. |
| P5-41 | R1 | Owner approves the processor, fees, methods, deposit rules, capture timing, saved cards, extra charges. | Exists | Decided already; not changed by this work (rule 5). |
| P5-42 | R1 | Customer sees the exact amount and approves; gets a receipt. | Exists | Regression test. |
| P5-43 | R1 | Duplicate charges prevented. | Exists | Regression test. |
| P5-44 | D17 | Drivers see only their own job and expense information. | Exists | Regression test. |
