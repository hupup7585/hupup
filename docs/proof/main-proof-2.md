# Main Proof, Part 2 of 4 (Rows CR-B39 to ED-30)

For Abraham, Dec 3, 2026. Abraham's order: nothing from the four documents may be missed. Branch `claude/main-proof-2`,
started from `e31f7731`. 63 rows from Hark's coverage register (Main's section). Hark's first-pass status was not taken
as proof: every row below was checked against the code and the tests.

Status words: BUILT (works today, file and test), BUILT-OFF-SWITCH (built and tested, behind the named Admin switch,
Off to start), CONFLICT-SWITCH (today's decided or live behavior is the default; the document's version is behind the
switch, Off, and the test checks both), FUTURE PHASE (Customer App or Driver App row, or a row the documents put in a
later phase; any backend piece it names is checked), PLANNED (a decision row; nothing to build by rule), MISSING (not
proved by a file and a test).

Commit = `git log -1 --format=%h -- <test file>`. Tests named "proof2-..." were written in this part. Every new
switch is in `src/lib/settings.ts`, `src/lib/config-registry.ts`, `src/lib/config-explanations.ts` and
`tests/wf-new-plan-switches-off.test.ts`. New code takes orders, availability and pricing from `@/lib/services/<area>`.

## Rows

> **Consolidated Dec 3, 2026 (`claude/main-proof-all`, see `docs/proof/main-proof-summary.md`).** Rows marked "(consolidated)" now point at the one implementation kept when two proof branches built the same feature; the commit column names the consolidation commit.

| ID | Status | File | Test | Commit |
|---|---|---|---|---|
| CR-B39 | BUILT-OFF-SWITCH (`fractionalSpanOn`) | `src/lib/span-days.ts` | `tests/cr5-span-days-exact.test.ts` "a 1.5-day span charges exactly 1.5 × the price, to the cent" | af34f82b |
| CR-B40 | CONFLICT-SWITCH (`inspectOnReturnOn`; also `blockPickupDay`) | `src/lib/unit-care.ts` | `tests/wf-inspect-on-return.test.ts` "Off: a picked-up unit is given to the next booking, as today" and "On: after a new pickup the unit waits" | 50404ebd |
| CR-B41 | BUILT-OFF-SWITCH (consolidated: `rentalBuffersOn` with "b:" entries for days before the event and "*" for every item in `rentalBufferDays`; one order's own days `orderBufferDaysOn`; this branch's `orderBuffersOn`, `rentalBufferBeforeDays` and `setOrderBuffers` were the same features (Main proof 4, A256-A258) and were removed) | `src/lib/rental-buffers.ts`, `src/lib/rental-buffer-days.ts`, `src/lib/order-buffers.ts` | `tests/proof2-cr-b41-order-buffers.test.ts` "On: the Monday before is held too" and "On: the order holds the day before and two days after pickup"; `tests/main-proof-4-buffers.test.ts` | 1b211260 |
| CR-B42 | FUTURE PHASE (Complete Rental p18 §22 phase 7: several locations; temporary stock reduction BUILT-OFF-SWITCH `stockBlocksOn`) | `src/lib/stock-blocks.ts` | `tests/wf-stock-blocks.test.ts` "On: blocked units can't be booked on any blocked day" | eb22f2c2 |
| CR-B43 | BUILT | `src/lib/alternatives.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` "the last unit taken: the booking is refused as a whole, the next size is suggested, and no order gets another item" | 1df6607c |
| CR-B44 | BUILT | `src/lib/orders.ts` (`releaseExpired`, `ACTIVE_ORDER_SQL`) | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` "an expired cart hold does not count; the release job marks it Cancelled"; one unit once a day: `tests/units.test.ts` "the database refuses the same unit twice on the same day" | 1df6607c |
| CR-B45 | BUILT | `src/lib/orders.ts` (`markPaid`) | `tests/item9-webhooks-idempotent.test.ts` "the same approved notice twice (one after the other, and two at the same moment): counted once" | 74469194 |
| CR-B46 | BUILT-OFF-SWITCH (`rentalLifecycleOn`; status rules `orderStatusRulesOn`) | `src/lib/rental-lifecycle.ts` | `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts` "every step of the document's table" and "maps every record the system keeps to its step" | 44d06cb9 |
| CR-B47 | CONFLICT-SWITCH (`quoteHoldMode`: never = today; staff_explicit = Website-First; owner_only = Complete Rental) | `src/lib/quote-hold.ts` | `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts` "never (today): refused", "owner_only (Complete Rental)", "staff_explicit (Website-First)" | 44d06cb9 |
| CR-B49 | BUILT-OFF-SWITCH (`itemSearchOn`, with `apiV1On`) | `src/lib/item-search.ts`, `src/app/api/v1/staff/items/route.ts` | `tests/proof2-staff-app-backend.test.ts` "On: free and owned from the booking check, price for office keys, the order that has it, and alternatives" | 7deb0cd2 |
| CR-B50 | BUILT-OFF-SWITCH (`priceRuleVersionsOn`) | `src/lib/price-rules.ts` | `tests/wf27-price-rule-versions.test.ts` "versions go up with each change and each line keeps its own"; snapshot: `tests/wf-price-snapshot.test.ts` | b0a8548b |
| CR-B51 | BUILT-OFF-SWITCH (`pullSheetItemsOn`, `optionalQuoteLinesOn`, `recurringOrdersOn`; multi-day, groups and services already BUILT) | `src/lib/pull-sheet-extras.ts`, `src/lib/quote-optional-lines.ts`, `src/lib/recurring-orders.ts` | `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts` "extras: ... On they show on the packing list, marked not charged", "optional lines: ...", "On: each repeat is its own staff hold" | 44d06cb9 |
| CR-B53 | BUILT-OFF-SWITCH (`orderLostReopenOn`; archive and restore `orderArchiveOn`; edit and reschedule BUILT) | `src/lib/rental-lifecycle.ts` (`markOrderLost`, `reopenOrder`), `src/lib/order-archive.ts` | `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts` "On: a reason is needed; marked lost frees the item ... reopened as a hold re-checks stock"; `tests/cr4-order-archive.test.ts`; `tests/cr11-reschedule.test.ts` | 44d06cb9 |
| CR-B59 | BUILT-OFF-SWITCH (`deliveryMethodsOn`, `deliveryMethodRules`) | `src/lib/delivery-methods.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` "On: customer pickup charges its own fee instead of delivery" and "staffed service is the Owner's, only for its allowed items" | 1df6607c |
| CR-B60 | BUILT-OFF-SWITCH (consolidated: one coupon-conditions module with Main proof 3, A170-A174, one `couponRulesOn`; coupons `couponsOn`; automatic promotions BUILT in `src/lib/offers.ts`) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` "On: each condition is checked; per unit takes the amount off each eligible unit"; `tests/main-proof-3-prices.test.ts`; `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 |
| CR-B61 | CONFLICT-SWITCH (`pricingOrderSpec71`) | `src/lib/price-pipeline.ts` | `tests/cr12-pricing-pipeline.test.ts` "Switch OFF: today's totals to the cent" and "Switch ON: every recalculation follows the document's order" | 075b97af |
| CR-B62 | BUILT-OFF-SWITCH (`priceTraceOn` shows it) | `src/lib/total-breakdown.ts` | `tests/cr13-total-breakdown.test.ts`; `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` "by the delivery zone and its rate, and by what is taxed, to the cent" | 1df6607c |
| CR-B63 | BUILT-OFF-SWITCH (`priceRuleVersionsOn`, `priceTraceOn`) | `src/lib/price-rules.ts`, `src/lib/price-trace.ts` | `tests/wf27-price-rule-versions.test.ts`; `tests/wf36-price-trace.test.ts` "2 items, delivery and tax: the steps add up to the stored total, each with its rule" | 2d87858d |
| CR-B102 | BUILT-OFF-SWITCH (`driverAppInstallOn`) | `src/lib/driver-app.ts`, `src/app/staff-app.webmanifest/route.ts`, `src/app/admin/deliveries/page.tsx` | `tests/proof2-staff-app-backend.test.ts` "Off: the manifest answers 404; On: a staff manifest that opens Deliveries" | 7deb0cd2 |
| CR-B105 | BUILT-OFF-SWITCH (`photoTypesOn`; migration 0192) | `src/lib/delivery-photos.ts` | `tests/proof2-staff-app-backend.test.ts` "On: the type is kept with order, stop, staff and time" | 7deb0cd2 |
| CR-B112 | MISSING (in part) | `docs/feature-register.md`, `src/lib/feature-register.ts` | `tests/wf215-feature-register.test.ts` | 1571928e |
| CR-B115 | BUILT | `src/lib/config-registry.ts` | `tests/long-list-c-every-setting-in-admin.test.ts` "no setting is missing from the settings list"; `tests/nov25-everything-editable.test.ts` | 2a7151fd |
| CR-B116 | BUILT-OFF-SWITCH (`lockLinePricesWhenConfirmed`) | `src/lib/orders.ts` (`pricesFrozen`) | `tests/wf35-lock-prices-when-confirmed.test.ts` "On: a confirmed and paid order keeps its lines and subtotal; a new booking gets the new price" | d8ef7c3d |
| CR-B137 | BUILT-OFF-SWITCH (`apiV1On`: staff keys, scopes, 60 calls a minute, Activity log) | `src/lib/api-v1.ts` | `tests/api-v1-staff.test.ts` "wrong scope: 403", "making and revoking a key are in the Activity log" | 7deb0cd2 |
| CR-B138 | FUTURE PHASE (Complete Rental p18 §22 phase 7, external integrations); backend event list BUILT-OFF-SWITCH `eventFeedOn` | `src/lib/event-feed.ts`, `src/app/api/v1/staff/events/route.ts` | `tests/proof2-staff-app-backend.test.ts` "Off: 404. On: office keys read the events in order with no money" | 7deb0cd2 |
| CR-B140 | BUILT-OFF-SWITCH (`driverAppInstallOn`) | `src/lib/driver-app.ts` | `tests/proof2-staff-app-backend.test.ts` "Off: the manifest answers 404; On: ..." | 7deb0cd2 |
| CR-B141 | BUILT | `docs/performance-targets.md`, `scripts/load-test.ts` | `tests/crb141-load-test.test.ts` "the targets document lists every target" | 1197124a |
| CR-B145 | CONFLICT-SWITCH (env `PREVIEW_WRITE_GUARD`, `previewNoMoney`) | `src/lib/preview-write-guard.ts` | `tests/wf4-preview-write-guard.test.ts` "variable unset on a preview: today's behavior" and "\"on\" + preview: texts, emails and order saves are refused" | f0cb57f6 |
| CR-B147 | BUILT-OFF-SWITCH (`outageImportOn`) | `src/lib/outage-import.ts`, `docs/outage-runbook.md` | `tests/cr17-outage-import.test.ts` "Confirm books 2, the third stays unbooked; never more than the 2 units" | 1fb7134e |
| CR-B154 | CONFLICT-SWITCH (tests 3, 7, 8, 15-16, 21: `uniformTenMinutePaymentHold`, `blockPickupDay`, `inspectOnReturnOn`, `startJoinMode`, `PREVIEW_WRITE_GUARD` / `previewNoMoney`) | `docs/proof/cr-acceptance-and-gates.md` | `tests/proof2-acceptance-and-gates.test.ts` "test N: its test files exist and check it" (24 rows) | 1df6607c |
| CR-B155 | BUILT | `docs/proof/cr-acceptance-and-gates.md` (Release Gates) | `tests/proof2-acceptance-and-gates.test.ts` "phase N: its test files exist and check the gate" | 1df6607c |
| CR-B157 | BUILT | `docs/feature-register.md` | `tests/wf215-feature-register.test.ts` | 1571928e |
| CR-B167 | CONFLICT-SWITCH (`deliveryTwoZoneOnly`; town and ZIP rules `deliveryRulesOn`) | `src/lib/delivery-flat.ts`, `src/lib/delivery-rules.ts` | `tests/delivery-flat.test.ts`; `tests/wf30-delivery-rules.test.ts` | cc1cb95d |
| CR-B168 | PLANNED (decision 27: none at launch, Abraham's Part 0 rule; customer login, cart and self-service booking Rejected) | `docs/future-apps-backend.md` | `tests/proof2-future-apps-backend.test.ts` "CA-01: no customer app, sign-up or customer login exists" | 1df6607c |
| CA-01 | FUTURE PHASE | `docs/future-apps-backend.md` | `tests/proof2-future-apps-backend.test.ts` "CA-01: no customer app, sign-up or customer login exists" | 1df6607c |
| CA-02 | FUTURE PHASE (backend BUILT: one service layer) | `src/lib/services/` | `tests/proof2-future-apps-backend.test.ts` "CA-02 / ED-01: one backend"; `tests/wf1-services-layer.test.ts` | 1df6607c |
| CA-03 | FUTURE PHASE (customer accounts Rejected, Part 0; Q-6) | `docs/future-apps-backend.md` | none needed: nothing is built by rule | e550b6b8 |
| CA-04 | FUTURE PHASE (backend BUILT: `/api/v1` keys are staff only) | `src/lib/api-v1.ts` | `tests/proof2-future-apps-backend.test.ts` "CA-04: /api/v1 keys belong to staff only" | 1df6607c |
| CA-05 | FUTURE PHASE (customer accounts Rejected; staff-side organizations and contacts BUILT-OFF-SWITCH `customerContactsOn`) | `src/lib/customer-contacts.ts` | `tests/wf-customer-contacts.test.ts` | d5d3275b |
| CA-06 | FUTURE PHASE (backend BUILT: catalog `siteCatalogApiOn`, announcements) | `src/app/api/v1/catalog/route.ts`, `src/lib/announcements.ts` | `tests/new-plan-catalog-api.test.ts` "on: public fields only"; `tests/proof2-future-apps-backend.test.ts` "CA-06" | d0781363 |
| CA-09 | FUTURE PHASE (Q-4; option A exists as the website inquiry forms; B and C Rejected, Part 0) | `src/lib/inquiries.ts` | `tests/new-plan-website-inquiries.test.ts` | f8585e25 |
| CA-12 | FUTURE PHASE (backend BUILT: one engine; pickup day, 10-minute hold, blocks, accessories, buffers, one winner, alternatives) | `src/lib/availability.ts` | `tests/proof2-future-apps-backend.test.ts` "CA-12: the central engine pieces" | 1df6607c |
| CA-13 | FUTURE PHASE (customer view Rejected; staff quote versions BUILT `posQuotesOn`, `/api/v1/staff/quotes`) | `src/lib/pos-quotes.ts` | `tests/proof2-future-apps-backend.test.ts` "CA-13"; `tests/wf-pos-quotes.test.ts` | 1df6607c |
| CA-16 | FUTURE PHASE (customer access to records Rejected, Part 0) | `docs/future-apps-backend.md` | none needed: nothing is built by rule | e550b6b8 |
| CA-19 | FUTURE PHASE (needs a customer login, Rejected; staff cancel never refunds by itself: BUILT) | `src/lib/orders.ts` | `tests/cancel-asks-to-refund.test.ts` | 623cfc0e |
| CA-24 | FUTURE PHASE (costs listed, nothing bought) | `docs/future-apps-backend.md` §5 | none needed: a comparison | e550b6b8 |
| CA-25 | FUTURE PHASE (the backend acceptance pieces: staff-only keys, inquiry holds nothing, one engine, webhook once, consent, cap, STOP, cancel without refund) | `docs/proof/cr-acceptance-and-gates.md` | `tests/proof2-acceptance-and-gates.test.ts`; `tests/proof2-future-apps-backend.test.ts` | 1df6607c |
| CA-26 | FUTURE PHASE (Abraham's decisions Q-4, Q-5, Q-6, Website Q12) | `docs/future-apps-backend.md` | none needed: questions | e550b6b8 |
| ED-01 | FUTURE PHASE (backend BUILT: same services, never a separate count) | `src/lib/services/` | `tests/proof2-future-apps-backend.test.ts` "CA-02 / ED-01: one backend" | 1df6607c |
| ED-02 | FUTURE PHASE (Q-5; the phone web app option BUILT-OFF-SWITCH `driverAppInstallOn`) | `src/lib/driver-app.ts` | `tests/proof2-staff-app-backend.test.ts` "CR-B102 / CR-B140" | 7deb0cd2 |
| ED-03 | FUTURE PHASE (roles BUILT: Delivery, Secretary, Owner, custom roles) | `src/lib/staff-perms.ts` | `tests/roles-permissions.test.ts` | 0289c009 |
| ED-07 | BUILT-OFF-SWITCH (`reauthOn`) | `src/lib/reauth.ts` | `tests/ea3-reauth.test.ts` "On: fresh sign-in is enough; after the minutes it asks" | b503e521 |
| ED-08 | FUTURE PHASE (backend BUILT: sign out everywhere, revoke an app key; no card data is ever stored) | `src/lib/api-v1.ts` (`revokeStaffKey`) | `tests/proof2-future-apps-backend.test.ts` "ED-08: a lost phone is handled on the server"; `tests/api-v1-staff.test.ts` "no key, an unknown key and a revoked key: 401" | 1df6607c |
| ED-09 | BUILT-OFF-SWITCH (`apiV1On`) | `src/lib/api-v1.ts` (`staffRoute`, `scopeRefusal`) | `tests/api-v1-staff.test.ts` "the same Admin screen tick: an office person whose Orders tick the Owner took away gets 403" | 7deb0cd2 |
| ED-10 | FUTURE PHASE (backend BUILT: today's stops route) | `src/app/api/v1/staff/deliveries/route.ts` | `tests/api-v1-staff.test.ts` "a delivery key gets no money fields, and a Delivery login only its own stops" | 7deb0cd2 |
| ED-11 | BUILT | `src/lib/api-v1-views.ts`, `src/lib/staff-perms.ts` | `tests/wf38-delivery-redaction.test.ts` "a Delivery login gets no prices, balances or payment details"; `tests/api-v1-staff.test.ts` | 0bdd7160 |
| ED-14 | BUILT-OFF-SWITCH (`stopUndoOn`; transitions `orderStatusRulesOn`; no duplicate completion BUILT) | `src/lib/delivery-stop-steps.ts` (`undoStopDone`) | `tests/proof2-staff-app-backend.test.ts` "On: a reason is needed; only one step back; a driver only on their own stop; a second press does nothing"; `tests/wf17-status-rules.test.ts` | 7deb0cd2 |
| ED-18 | BUILT-OFF-SWITCH (`photoTypesOn`; migration 0192) | `src/lib/delivery-photos.ts` | `tests/proof2-staff-app-backend.test.ts` "the same upload id again returns the same photo, stored once" | 7deb0cd2 |
| ED-21 | FUTURE PHASE (backend BUILT-OFF-SWITCH `vehiclesOn`: vehicles, helpers, items per day, crew warnings) | `src/lib/vehicles.ts` | `tests/wf-vehicles-helpers.test.ts` "warns past the items per day and when the helper is the driver" | 2f82414c |
| ED-25 | BUILT-OFF-SWITCH (`apiOfflineSyncOn`; migration 0192; the app's own offline screens are future) | `src/lib/api-v1.ts` (`idempotent`, `staleChange`) | `tests/proof2-staff-app-backend.test.ts` "On: the same key twice records once" and "a change made before the office's later change is refused (409)" | 7deb0cd2 |
| ED-26 | FUTURE PHASE (push needs wording and approval; backend event list BUILT-OFF-SWITCH `eventFeedOn`) | `src/lib/event-feed.ts` | `tests/proof2-staff-app-backend.test.ts` "On: office keys read the events in order" | 7deb0cd2 |
| ED-29 | FUTURE PHASE (app screens) | `docs/future-apps-backend.md` | none needed: no app screen is built | e550b6b8 |
| ED-30 | FUTURE PHASE (costs listed, nothing bought) | `docs/future-apps-backend.md` §5 | none needed: a comparison | e550b6b8 |

## Notes on Rows

- **CR-B41 (consolidated):** the plan had only cleaning days after pickup per item. Kept design (Main proof 4): days
  before the event are "b:" entries in the same buffer list (`{"b:*": 1, "b:12": 0, "b:c:3": 2}`, `rentalBuffersOn`),
  "*" is every item, and one order's own days before and after are `orderBufferDaysOn` (the order page's Buffer Days
  box, Owner and Secretary), checked under the stock locks; one getUsage step counts the larger of the item's and the
  order's days. The reason this branch asked for is kept in the Activity log when given (optional). An order's own days
  never shorten the item's own cleaning days (question 6).
- **CR-B43:** the plan's proof file (`tests/extra-check-hp-nov27.test.ts`) does not test alternatives; a real test was written.
- **CR-B44:** the Postgres version (`tests/reserve.int.test.ts`) is skipped without a database; an in-memory test was added.
- **CR-B47:** the documents disagree (D-1); every option is built behind `quoteHoldMode`, set to never (today).
- **CR-B51:** recurring bookings were planned as future (CR-24), but no document puts them in a later phase, so they
  were built: each repeat is its own staff hold, never charged, never sent.
- **CR-B59:** customer pickup is priced through the order's address today (the sales tax zone comes from it); an order
  with no address is not priced, as today (question 4).
- **CR-B60 (consolidated):** one module with Main proof 3: from, min, uses, per customer, items (names or numbers),
  days (weekdays, A174, so question 5 is answered by the build), only (phones) and per unit; written with spaces or
  after semicolons. A percent limited to items counts only their lines. Off: a coupon with conditions is refused.
- **CR-B62:** one jurisdiction per order today (its delivery zone and rate). The split by category is in whole cents and
  adds up to the stored sales tax.
- **CR-B112 (still MISSING in part):** the register covers all 849 items with a test, but 399 rows still say Needs
  Section Check (68 of them Main's: pricing types, packages, conflicts, permissions). They are not in this part's rows.
- **CR-B137:** the staff keys cover availability, catalog, the office price, customers and orders, with scopes, rate
  limits and the Activity log. Keys for outside systems and OAuth are not built (D-2, question 2).
- **CR-B138:** the outbound webhook sender is phase 7 (external integrations). Its backend piece, the event list, is built.
- **CR-B154:** 24 tests mapped one by one in `docs/proof/cr-acceptance-and-gates.md`; the test checks each file and phrase.
- **ED-25:** a resent change answers from the saved first answer. Two copies at the very same moment: the second is told
  to try again (409), never recorded twice.

## Totals

- **Checked:** 63 rows.
- **BUILT:** 8 (CR-B43, CR-B44, CR-B45, CR-B115, CR-B141, CR-B155, CR-B157, ED-11).
- **BUILT-OFF-SWITCH:** 22 (CR-B39, CR-B41, CR-B46, CR-B49, CR-B50, CR-B51, CR-B53, CR-B59, CR-B60, CR-B62, CR-B63,
  CR-B102, CR-B105, CR-B116, CR-B137, CR-B140, CR-B147, ED-07, ED-09, ED-14, ED-18, ED-25).
- **PLANNED:** 1 (CR-B168, a decision row; Rejected by the Part 0 rule).
- **FUTURE PHASE:** 25 (CR-B42, CR-B138, all 14 CA rows, ED-01, ED-02, ED-03, ED-08, ED-10, ED-21, ED-26, ED-29, ED-30).
- **CONFLICT-SWITCH:** 6 (CR-B40, CR-B47, CR-B61, CR-B145, CR-B154, CR-B167).
- **Still MISSING:** 1 (CR-B112, in part: 399 register rows still need their section's check).
- **New tests:** 6 test files, 95 tests (`tests/proof2-cr-b41-order-buffers.test.ts`,
  `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts`, `tests/proof2-staff-app-backend.test.ts`,
  `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts`, `tests/proof2-acceptance-and-gates.test.ts`,
  `tests/proof2-future-apps-backend.test.ts`), plus 2 routes added to `tests/api-v1-staff.test.ts`.
- **New switches (all Off, or "never"):** `orderBuffersOn` (+ `rentalBufferBeforeDays`), `rentalLifecycleOn`,
  `orderLostReopenOn`, `quoteHoldMode`, `itemSearchOn`, `pullSheetItemsOn`, `optionalQuoteLinesOn`,
  `recurringOrdersOn`, `deliveryMethodsOn` (+ `deliveryMethodRules`), `couponRulesOn`, `photoTypesOn`,
  `apiOfflineSyncOn`, `eventFeedOn`, `stopUndoOn`, `driverAppInstallOn`.
- **Migration:** one, `0192_photo_type_idempotency` (journal "when" 1796271492460), additive only.
- **Costs:** none bought or turned on. Listed only: Apple Developer Program $99 a year and Google Play $25 once, only
  for store apps (the phone web app is $0); push through standard web push, Apple or Firebase $0; Google Maps distance
  pricing stays a locked placeholder (paid per use); Vercel Pro $20 a member a month (plan CR-31, Abraham's decision).
- **Drafts:** none. No new customer-facing words: every new word is staff only (Admin labels, staff messages, the
  staff manifest name). Delivery method fees start empty and wait for Abraham.
- **Questions for Abraham:** see below.

## Questions for Abraham

1. Quote holds (D-1): who may put a quote's items on hold: never (today), any staff member on one quote
   (Website-First), or only the Owner (Complete Rental)?
2. Outside systems (D-2, Q-2): should another company's system ever get a key (read-only availability and catalog, or
   more)? Today keys are for staff only, and OAuth is not built.
3. Driver app (Q-5, D-5): the phone web app is built behind a switch; do you want it, or a store app later?
4. Delivery methods: the fees for customer pickup and staffed service, which items each allows, and whether a pickup
   order with no address should still be priced (the sales tax area comes from the address today).
5. Coupons: weekday-only coupons (checklist A174) are now built (Main proof 3, consolidated into `couponRulesOn`, Off). Is a weekday condition wanted?
6. Buffer days for one order: should an order's own days after pickup be able to shorten an item's cleaning days? Built
   as no (they only add).
7. Repeat orders: each repeat is a staff hold that staff confirm. Should repeats be confirmed right away instead?
8. Lifecycle words: "Needs Staff Attention" shows as Held, a spam inquiry as Declined. Right?
9. Decision 26: the final town and ZIP list and the $10 / $15 delivery table (today's fees stay; `deliveryTwoZoneOnly` Off).
10. Preview isolation (CR-B145): may Hark create a free second Neon database for previews ($0)?

## Photo Types and Admin's Migration 0179 (Consolidation Note, Dec 3, 2026)

`photoTypesOn` and migration `0192_photo_type_idempotency` (CR-B105, ED-18, ED-25) are kept as built here, nothing
renamed. Admin's own branch has migration `0179_delivery_photo_type` for a delivery photo type, not live yet. **At the
next merge, Admin's 0179 must be reconciled with 0192:** both add a photo type to `delivery_photos`; keep one column
and one switch. 0192 also adds `client_upload_id` (a resent upload is saved once) and the `api_idempotency` table
(ED-25), which 0179 does not; every statement in 0192 is `IF NOT EXISTS`, so it can run after 0179 unchanged.
