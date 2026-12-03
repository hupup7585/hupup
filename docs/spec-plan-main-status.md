# Main's plan: status of every checklist row (section 7)

Checked Dec 3, 2026 against `claude/main-0446` at 516562a1, on branch `claude/main-verify`. One row for each of the 38 rows in section 7 of `docs/spec-plan-main.md`. Sources: the progress table in section 0, then a search of the code and tests.

Status words:

- **built:** made for this plan (by Main or another section). Every switch starts at today's behavior.
- **existed:** already in the system before the plan.
- **missing:** not found, or only partly built. The Notes column says which part exists.

A "missing" row is a row whose acceptance line no test proves yet. Nothing in that column is guessed.

The race tests (`*.int.test.ts`) were also run on Dec 3 against a throwaway local Postgres 16, not the live database. All 7 race test files passed (16 tests); `tests/sms.int.test.ts` was not run. On GitHub they run in the "Race tests" job.

| # | ID | Status | Switch (default) | Where | Test that proves it | Notes |
|---|---|---|---|---|---|---|
| 1 | CR-18 | built | none (CI job) | `.github/workflows/race-tests.yml`, `tests/race-pos-phone.int.test.ts` | `tests/race-pos-phone.int.test.ts`, `tests/plan-verify-cr18.test.ts` | The job runs on every push to the live branch and by hand. It does not run on pushes to other branches. |
| 2 | WF-22 | existed | none | `src/lib/stock-lock.ts` `lockStock`, `src/lib/orders.ts` | `tests/reserve.int.test.ts`, `tests/race-pos-phone.int.test.ts`, `tests/plan-verify-wf22.test.ts` | |
| 3 | WF-35 | built | `lockLinePricesWhenConfirmed` (Off) | `src/lib/orders.ts` `pricesFrozen` | `tests/wf35-lock-prices-when-confirmed.test.ts` | |
| 4 | WF-19 | built | `blockPickupDay` (Off) | `src/lib/availability.ts` | `tests/wf19-block-pickup-day.test.ts` | |
| 5 | WF-20 | built | `inspectOnReturnOn` (Off) | `src/lib/unit-care.ts` `awaitingInspection` | `tests/wf-inspect-on-return.test.ts` | Built by Admin. The plan called the switch `requireReturnInspection`. |
| 6 | WF-21 | built | `uniformTenMinutePaymentHold` (Off) | `src/lib/uniform-payment-hold.ts` | `tests/cr15-wf21-hold-minutes.test.ts` | |
| 7 | WF-18 + WF-25 | built | `stockBlocksOn` (Off) | `src/lib/stock-blocks.ts` | `tests/wf-stock-blocks.test.ts`, `tests/race-stock-blocks.int.test.ts` | Built by Admin. |
| 8 | WF-16 | built | `accessoryStockCheck` (Off) | `src/lib/accessory-stock.ts` | `tests/wf16-accessory-stock.test.ts`, `tests/wf16-accessory-race.int.test.ts` | |
| 9 | CR-2 | built | `packagesOn` (Off) | `src/lib/packages.ts` | `tests/cr2-packages.test.ts`, `tests/cr2-packages-race.int.test.ts` | |
| 10 | CR-7 | built | `rentalBuffersOn` (Off) | `src/lib/rental-buffers.ts` | `tests/cr7-rental-buffers.test.ts` | |
| 11 | WF-23 | built | `stockViewOn` (Off) | `src/lib/stock-view.ts` | `tests/wf-stock-view.test.ts` | Built by Admin. Shows owned, booked, held, kept back and free. |
| 12 | WF-13 | built | `orderEditConflictCheckOn` (Off) | `src/lib/edit-order.ts` `editConflict`, `src/app/admin/(app)/pos/edit-actions.ts` | `tests/wf-order-edit-conflict.test.ts`, `tests/plan-verify-wf13.test.ts` | Built by Admin. It warns and does not lock (D-6 is still open). |
| 13 | WF-12 | built | `orderFieldHistoryOn` (Off) | `src/lib/order-field-history.ts` | `tests/wf12-order-field-history.test.ts` | |
| 14 | WF-17 | built | `orderStatusRulesOn` (Off) | `src/lib/order-status-rules.ts` | `tests/wf17-status-rules.test.ts` | |
| 15 | CR-12 | missing | `pricingOrderSpec71` (not found) | none | none | No single pricing pipeline was found. |
| 16 | WF-27 | missing | none found | none | none | Part exists: `priceHistoryOn` (Off) keeps catalog price history (`tests/wf-price-history.test.ts`). Order lines do not store a rule id or version. |
| 17 | WF-34 | missing | `taxCategoriesOn` (not found) | none | none | |
| 18 | WF-36 | built | `priceTraceOn` (Off) | `src/lib/price-trace.ts` | `tests/wf36-price-trace.test.ts` | |
| 19 | CR-13 | missing | none | none | none | No taxable subtotal, tax breakdown, deposit or credit columns. |
| 20 | WF-37 | built | `taxOverrideOn` (Off) | `src/lib/tax-override.ts` | `tests/wf37-tax-override.test.ts` | |
| 21 | WF-38 | built | none (always enforced) | role checks in Admin pages, actions and routes | `tests/wf38-delivery-redaction.test.ts` | |
| 22 | WF-4 | built | env `PREVIEW_WRITE_GUARD` (off unless "on") | `src/lib/orders.ts`, `src/lib/sms.ts`, `src/lib/notify.ts` | `tests/wf4-preview-write-guard.test.ts` | The plan called it `PREVIEW_OWN_DATABASE`. Also `previewNoMoney` (Off) in `tests/wf-preview-never-moves-money.test.ts`. |
| 23 | WF-31 | built | `deliveryTwoZoneOnly` (Off) | `src/lib/delivery-flat.ts` | `tests/delivery-flat.test.ts` | |
| 24 | WF-28, WF-29, WF-33, CR-14 | missing | `couponsOn`, `minOrderOn`, `freeDeliveryOverOn`, `autoFeesOn` (all Off) | various | `tests/wf-coupons.test.ts`, `tests/wf-order-thresholds.test.ts` (parts only) | Part exists: coupons, minimum order and free delivery over an amount. Not found: duration rules, customer price lists and damage waiver. There is no "all Off gives today's totals" test across all of them. |
| 25 | WF-30 | missing | none | none | none | No ZIP, distance or per-mile delivery rules. |
| 26 | WF-10 | built | `siteInquiryFormOn`, `siteInquiryOrgFormOn` (Off) | `src/lib/inquiries.ts` `submitInquiry`, table `website_inquiries`, Admin Inquiries | `tests/new-plan-website-inquiries.test.ts`, `tests/plan-verify-wf10.test.ts` | Built by Website and Admin. The plan's `leads` and `leadsOn` became `website_inquiries` with the two form switches. |
| 27 | WF-11 | built | `posQuotesOn` (Off) | `src/lib/pos-quotes.ts`, table `pos_quote_versions` (0152) | `tests/wf-pos-quotes.test.ts`, `tests/plan-verify-wf11.test.ts` | Built by Admin. A quote never holds stock. The optional quote hold waits for D-1. |
| 28 | CR-3 | built | `customerContactsOn` (Off), `savedVenuesOn` (Off, new) | `src/lib/customer-contacts.ts` (0151), `src/lib/saved-venues.ts` | `tests/wf-customer-contacts.test.ts`, `tests/plan-verify-cr3.test.ts` | The organization is a customer with a type (School). Its venues are its saved addresses. The order's link to its venue is new in this branch, with no migration. |
| 29 | WF-1, WF-2, CR-1 | missing | none | none | none | No `src/domain` service layer. |
| 30 | WF-8, CA-1, ED-1 | missing | `apiV1On` (not found) | `src/app/api/v1/catalog/route.ts` (part) | `tests/new-plan-catalog-api.test.ts` (part only) | Part exists: a read-only catalog behind `siteCatalogApiOn` (Off). Not found: staff keys, availability, price and driver scopes. |
| 31 | CR-11 | built | none | `src/lib/orders.ts` `editOrderItems` | `tests/cr11-reschedule.test.ts`, `tests/cr11-reschedule-race.int.test.ts` | There is no function named `changeOrderDates()`. Edit Order and the Weather Day move both use `editOrderItems`. |
| 32 | CR-4 | missing | `ordersNoDeleteOn` (Off) (part) | migration 0136 | `tests/wf-orders-no-delete.test.ts` (part only) | Part exists: deleting an order can be refused. Not found: archiving orders, and RESTRICT on the history tables. |
| 33 | CR-15 | existed | `phoneLinkHoldMinutes` 10, `adminLinkHoldMinutes` 25, `timerCartHoldMinutes` 15 | `src/lib/settings.ts` | `tests/cr15-wf21-hold-minutes.test.ts` | |
| 34 | CR-5 | missing | none | `src/lib/db/schema.ts` (`span_days` is still `real`) | none | |
| 35 | WF-6 | missing | none | `scripts/migration-order-guard.ts` (part) | `tests/wf6-empty-database-migrations.test.ts`, `tests/migration-order-guard.test.ts` (part only) | Part exists: every migration runs on an empty database, and the deploy stops when a migration is dated too early. Not done: `vercel-build` still migrates before `next build`. |
| 36 | WF-26 | built | `equipmentDetailsOn` (Off) | equipment details (migration 0160) | `tests/wf-equipment-details.test.ts` | Built by Admin. The details are never shown on public pages. |
| 37 | CR-17 | missing | none | none | none | No outage import and no runbook. |
| 38 | CR-19, CR-20 | missing | none | `docs/erd.md`, `docs/data-dictionary.md`, `docs/api-surface.md` (part) | none | The CR-19 documents exist, but no test checks them against the schema. CR-20 is the accountant's review, which is not code. |

## Counts

| Status | Rows |
|---|---|
| built | 23 |
| existed | 2 |
| missing | 13 |
| **Total** | **38** |
