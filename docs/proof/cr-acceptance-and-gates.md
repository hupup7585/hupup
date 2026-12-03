# Complete Rental: Acceptance Tests 1-24 and Release Gates (Main Proof, Part 2)

For Abraham, Dec 3, 2026. Rows CR-B154 (Complete Rental p17-18 §21, acceptance tests 1-24) and CR-B155 (p18 §22,
release gates per phase). Each row names the test file that proves it and a phrase from that test;
`tests/proof2-acceptance-and-gates.test.ts` checks that every file exists, contains its phrase, and that every switch
named here is a real Admin setting (or, for the preview guard, the environment variable the code reads).

Where today's decided or live behavior differs from the document, today's stays the default and the document's version
is behind the switch named in the last column, Off (CONFLICT-SWITCH). Postgres race tests (`*.int.test.ts`) run in the
"Race tests" job against a real Postgres; the in-memory suite skips them.

## Acceptance Tests 1-24 (Complete Rental p17-18 §21)

| # | Scenario | Status | Proof (file: phrase) | Switch (Off = today) |
|---|---|---|---|---|
| 1 | Two staff book the last unit at once: exactly one succeeds, the other gets a conflict and alternatives | BUILT | race-pos-phone.int.test.ts: exactly one wins; proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts: the next size is suggested | none |
| 2 | Two channels (Admin and phone) race for the last unit: one winner | BUILT | race-pos-phone.int.test.ts: Admin New Booking and phone callers race | none |
| 3 | A 10-minute payment hold blocks stock, then releases after expiry | CONFLICT-SWITCH | cr15-wf21-hold-minutes.test.ts: uniformTenMinutePaymentHold; proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts: ignored at once | uniformTenMinutePaymentHold |
| 4 | A payment webhook arrives twice: one payment, one confirmation | BUILT | item9-webhooks-idempotent.test.ts: the same approved notice twice | none |
| 5 | The browser shows success but the webhook fails: the order stays pending | BUILT | card-statuses-paid-page.test.ts: held, nothing paid | none |
| 6 | Reschedule: old dates released only after the new dates are reserved atomically | BUILT | cr11-reschedule.test.ts: a move onto a full day is refused | none |
| 7 | Event day plus the following day held for pickup and recovery | CONFLICT-SWITCH | wf19-block-pickup-day.test.ts: blockPickupDay | blockPickupDay |
| 8 | Damaged or missing on return: unavailable until cleared | CONFLICT-SWITCH | wf-inspect-on-return.test.ts: after a new pickup the unit waits; units.test.ts: out of service: Owner or Secretary with a reason | inspectOnReturnOn |
| 9 | A package with a shared accessory never over-uses it | BUILT-OFF-SWITCH | cr2-packages.test.ts: packagesOn | packagesOn |
| 10 | A default price change affects new quotes only | BUILT-OFF-SWITCH | wf35-lock-prices-when-confirmed.test.ts: a new booking gets the new price | lockLinePricesWhenConfirmed |
| 11 | No refund permission: no refund through the screen or a direct request | BUILT | refund-admin-only.test.ts: refund permission | none |
| 12 | A driver login sees no prices, balances, payment methods or reports | BUILT | wf38-delivery-redaction.test.ts: no money; api-v1-staff.test.ts: a delivery key gets no money fields | none |
| 13 | The customer declines order texts: the order is still placed and no order text is sent | BUILT | consent-flow.test.ts: no key: no texts | none |
| 14 | Order texts yes, promotions no: only service messages | BUILT | compliance-monitoring.test.ts: flags a promo with no promotional opt-in | none |
| 15 | JOIN without YES within 24 hours: promotions stay blocked | CONFLICT-SWITCH | decided-other-alternatives.test.ts: yes_confirm | startJoinMode |
| 16 | YES within 24 hours: consent recorded with evidence; the yearly cap starts | CONFLICT-SWITCH | nov29-join-start-promos.test.ts: a consent record with keyword; decided-other-alternatives.test.ts: promo_confirm_request | startJoinMode |
| 17 | The sixth promotion in a calendar year is blocked, even for staff | BUILT | campaigns.test.ts: yearly_limit; new-plan-36-promo-texts.test.ts: promosPerYear | promosPerYear |
| 18 | STOP and the other opt-out words suppress promotions at once, kept in the record | BUILT | nov29-join-start-promos.test.ts: STOP wins until the next START or JOIN | none |
| 19 | A promotion outside 8 AM to 9 PM is held or cancelled | BUILT | compliance-monitoring.test.ts: outside quiet hours | none |
| 20 | Every feature switch is Off in a new environment; no paid service is called until approved | BUILT | wf-new-plan-switches-off.test.ts: is Off, in All Settings; wf-feature-registry.test.ts: paidNeedsApprovalOn | paidNeedsApprovalOn |
| 21 | A preview never reaches live customer data, texts, emails or payments | CONFLICT-SWITCH | wf4-preview-write-guard.test.ts: PREVIEW_WRITE_GUARD; wf-preview-never-moves-money.test.ts: previewNoMoney | env PREVIEW_WRITE_GUARD, previewNoMoney |
| 22 | A database backup restores to a separate database and checks pass | BUILT | o24-backup-restore.test.ts: a backup restores into an empty test database | none |
| 23 | The CSV export has the right filters, amounts, tax, refunds, credits and stable ids | BUILT | wf-payment-downloads.test.ts: Total booked; orders-csv-columns.test.ts: the Order column always stays | none |
| 24 | Customer wording, phone prompts, terms and templates match the approved versions | BUILT | extra-check-hp-nov27.test.ts: one live version; campaigns.test.ts: Owner writes, approves, then sends | none |

## Release Gates by Phase (Complete Rental p18 §22)

| Phase | Gate in the document | Status | Proof (file: phrase) |
|---|---|---|---|
| 0 Design and confirmation | Owner approves architecture, scope and paid-service budget | BUILT | wf215-feature-register.test.ts: 849; wf-feature-registry.test.ts: paidNeedsApprovalOn |
| 1 Core foundation | Double-booking and event-day-plus-next-day tests pass | BUILT | race-pos-phone.int.test.ts: exactly one wins; wf19-block-pickup-day.test.ts: blockPickupDay |
| 2 Office operations | A full phone or walk-in rental without spreadsheets | BUILT | wf-pos-quotes.test.ts: Save as Quote; cr11-reschedule.test.ts: CR-11 |
| 3 Fulfillment | Delivery and return work on a phone; stock is not released early | BUILT | proof2-staff-app-backend.test.ts: driverAppInstallOn; wf-inspect-on-return.test.ts: the unit waits |
| 4 Communications | No unapproved script or text can send; opt-out and quiet-hours tests pass | BUILT | campaigns.test.ts: approves, then sends; compliance-monitoring.test.ts: quiet hours |
| 5 Payment integration | Sandbox and live low-value tests reconcile; the Owner approves go-live | BUILT | wf-payments-acceptance.test.ts: acceptance; item9-webhooks-idempotent.test.ts: counted once |
| 6 Website and customer self-service | Each website feature turned on only after the Owner's sign-off | BUILT | wf-new-plan-switches-off.test.ts: is Off, in All Settings |
| 7 Advanced features | Each feature has a cost and benefit approval and a rollback plan | BUILT | wf-feature-registry.test.ts: paidNeedsApprovalOn |

The gates are checks on work already built; going live with a phase stays the 2-hourly merge by the main phone session
(CLAUDE.md). Phase 5's live low-value test and every go-live approval are Abraham's own steps, not code.
