# Main Proof, Consolidated Summary (All Four Parts)

Branch `claude/main-proof-all`, from `claude/main-2246` (e31f7731), with `claude/main-proof-1` (f18d06db),
`claude/main-proof-2` (5d9a6bb4), `claude/main-proof-3` (80c2910f) and `claude/main-proof-4` (5d25de16) merged in that
order (Dec 3, 2026). Where two parts built the same feature, one implementation was kept, the other's code and switch
were removed, and both parts' rows and tests now point at the kept one. Every new switch is Off, so today's behavior is
the default. The rows themselves are in `docs/proof/main-proof-1.md` to `main-proof-4.md`; the consolidation checks are
in `tests/main-proof-all-consolidation.test.ts` and `tests/sms-second-number-off.test.ts`.

## Totals (315 Rows)

| | Part 1 | Part 2 | Part 3 | Part 4 | **All** |
|---|---|---|---|---|---|
| Checked | 68 | 63 | 95 | 89 | **315** |
| BUILT | 26 | 8 | 18 | 17 | **69** |
| BUILT-OFF-SWITCH | 28 | 22 | 75 | 28 | **153** |
| PLANNED | 1 | 1 | 0 | 1 | **3** |
| FUTURE PHASE | 2 | 25 | 2 | 41 | **70** |
| CONFLICT-SWITCH | 11 | 6 | 0 | 2 | **19** |
| Still MISSING | 0 | 1 | 0 | 0 | **1** |

- The one row still missing is CR-B112 in part: the feature register still has **332** rows marked "Needs section
  check" (408 at the first register), for their owning sections. `tests/wf215-feature-register.test.ts` BASELINE = 332.
- Four rows moved from FUTURE PHASE to BUILT-OFF-SWITCH in the consolidation, because another part had built them: A148
  and A149 (Part 3) and A336 (Part 4), customer pickup and delivery methods (`deliveryMethodsOn`, Part 2 CR-B59); A295
  (Part 4), repeat orders (`recurringOrdersOn`, Part 2 CR-B51).
- Still waiting for a cost, not a build: driving distance by road (WF-123, A141/A142/A146 by road; straight-line miles
  are built, `deliveryMilesOn`).
- New tests: Part 1, 26 (2 files); Part 2, 95 (6 files); Part 3, 45 (3 files); Part 4, 36 (8 files); the consolidation,
  2 files (`tests/main-proof-all-consolidation.test.ts`, `tests/sms-second-number-off.test.ts`). The duplicate tests
  were rewritten against the kept code, none deleted.
- Migrations: `0191_record_profiles` (Part 1, "when" 1796271491460) and `0192_photo_type_idempotency` (Part 2, "when"
  1796271492460), both in `drizzle/meta/_journal.json` in idx order; both additive.
- Other guards: the services guard (`tests/wf1-services-layer.test.ts`) passes with no new direct import of
  `@/lib/orders`, `@/lib/availability` or `@/lib/order-pricing`; the O26 audit sweep stays at its baseline (68).

## De-duplication Decisions

| Feature | Part A | Part B | Kept | Removed | Why |
|---|---|---|---|---|---|
| Edit Order lock (D-6) | Part 1 `orderEditLockOn` (WF-105 / CR-B36) | Part 4 `editLockOn` (A325) | **`editLockOn`** (`editLockHolder`, `editLockRefusal`) | `orderEditLockOn`, `editLockedBy` | Part 4's also shows the Locked notice on Edit Order and has its own test file; Part 1's lock test now runs against it |
| Buffer days before the event and per order | Part 2 `orderBuffersOn` + `rentalBufferBeforeDays` + `setOrderBuffers` (CR-B41), a second usage step | Part 4 `b:` and `*` entries in `rentalBufferDays` (`rentalBuffersOn`) + `orderBufferDaysOn` + `setOrderBufferDays` (A256-A258) | **Part 4's design** | `orderBuffersOn`, `rentalBufferBeforeDays`, `src/lib/order-buffer-set.ts`, `addOrderBuffers`, `parseBeforeBufferDays` | One list and one usage step (the larger of the item's and the order's days), an order-page box, no second setting; Part 2's optional reason is kept in the Activity log (`who.reason`); `services/orders` now re-exports `setOrderBufferDays` |
| Coupon conditions (same key, different code) | Part 2 `couponRulesOn` (CR-B60: from, min, uses, items by number, only phones, per unit) | Part 3 `couponRulesOn` (A170-A174: from, min, uses, per customer, items by name, weekdays) | **One module** in `src/lib/coupons.ts`, one switch | the two parsers | The union: from, min, uses, per customer, items (names or numbers), days, only, per unit; written with spaces or after semicolons. Off: a coupon without conditions works as today; one with conditions is refused (Part 2's rule: never give a discount the Owner limited without checking it). Checked inside Add Discount's transaction |
| Item price rules and customer type | Part 1 weekday runs (`durationPricingOn`) and "Type School:" lines (`customerPriceListsOn`) | Part 3 `rateRulesOn` (hourly, weekly, monthly, templates, fixed, minimum hours, overnight, time of day, ZIP/town, customer type, category, package) | **One price step** (`lineRuleTargets` in `src/lib/rule-types/line-prices.ts`): 1. a customer's own price, 2. a day and season price (with Part 1's weekday runs), 3. a rate rule (item, category, template, general); the first that applies, once a line, never stacked; then hand price, the one offer or discount, delivery, tax as today | Part 1's customer-type lines | Customer type is written one way only, as a rate rule ("Castle Bounce House: type School = 90%"); the saved order and the live quote both read the customer's type |
| Packing list | Part 1 `packingListAccessoriesOn` (WF-119) | Part 3 `packingListPartsOn` (accessories and package contents, A208/A247); Part 2 `pullSheetItemsOn` (free extras, CR-B51) | **`packingListPartsOn`** and **`pullSheetItemsOn`** (different things) | `packingListAccessoriesOn`, `withRequiredAccessories` | Parts 1 and 3 both added each item's accessories; Part 3's also lists package contents in the Owner's order. Free extras are a different list. Deliveries builds one list from both in one `packingTotals` call; every line is listed once (test with all On) |
| Photo types | Part 2 `photoTypesOn` + 0192 | Admin's 0179 `delivery_photo_type` (Admin's branch, not live) | **Part 2's**, nothing renamed | none | Note in `docs/proof/main-proof-2.md`: Admin's 0179 must be reconciled with 0192 at the next merge |
| Customer pickup and delivery methods | Part 3 A148/A149, Part 4 A336 marked FUTURE PHASE | Part 2 built `deliveryMethodsOn` (CR-B59) | **Part 2's**; the rows now point at it | none | Status only |
| Repeat orders | Part 4 A295 marked FUTURE PHASE | Part 2 built `recurringOrdersOn` (CR-B51) | **Part 2's** for now; Admin's version of `src/lib/recurring-orders.ts` wins at the next merge (see below) | none | Status only |

Checked and kept separate (different purposes, no shared switch): `itemSearchOn` conflicts (one search) and
`stockConflictListOn` (the Dashboard card); `taxPerLineOn` (shows each line's share of the tax) and `lineTaxSnapshotOn`
(stores each line's tax rule); `deliveryMilesOn` (straight-line miles) and the locked `deliveryDistanceBandsOn` (road
distance, a cost); `stopUndoOn` and `orderStatusRulesOn`.

## `src/lib/sms.ts` Review (Part 3, `textSecondNumberOn`)

Verdict: **kept**. `sendOneMessage` is the earlier `sendMessage` body line for line; the only changed line is its MMS
retry, which now calls itself instead of the wrapper (so a retry is never copied; with the switch Off the same code
runs either way). With the switch Off, `sendMessage` returns `sendOneMessage`'s own result and sends nothing more; the
one extra step is a settings read after a sent order text with a customer, now inside a try/catch so it can never
change the result or throw after a text went out. `tests/sms-second-number-off.test.ts` proves, with the switch Off,
exactly one send with the same arguments, the same result and the same message row as the one-send path (order text,
text without a customer, promotion, refused number), and with it On, one copy to the saved other phone. Every
sms*, notify*, text*, promo*, consent*, stop* and reminder* test passes.

## Admin Overlaps (Coordinator's Note, 21:30 UTC)

The coordinator asked that Admin's versions win in three places: `src/lib/recurring-orders.ts` (Admin's
claude/sharp-ptolemy-0g42pp 39b9b93c, live at 22:46 UTC), the photo type migration (Admin's 0179), and the optional
quote lines and pull sheet (Admin's A302 and pull sheet). At the time of this consolidation, commit 39b9b93c, Admin's
0179 and Admin's optional-lines and pull-sheet code were not on GitHub yet (the Admin branch on origin is at
b503e521), so they could not be merged or compared here. They are done when the live branch has them: merge live into
this branch, take Admin's `recurring-orders.ts` (keep the `services/orders` re-export; run
`tests/proof2-cr-b46-b47-b51-b53-orders.test.ts`), drop 0192's photo type column if 0179 has it (0192 keeps
`client_upload_id` and the `api_idempotency` table, all `IF NOT EXISTS`), and replace `optionalQuoteLinesOn` /
`pullSheetItemsOn` with Admin's switches where they do the same thing.

## Questions for Abraham (Merged, Duplicates Removed)

1. **Edit Order (D-6; Q-P1-1 and Q4-2 were the same question):** warn (`editPresenceOn`, `orderEditConflictCheckOn`) or
   lock (`editLockOn`)? All built, all Off.
2. **Hourly, overnight, time-of-day, weekly and monthly prices (Q-P1-2, A117):** built as rate rules (`rateRulesOn`,
   Off). Are they wanted? "Overnight" is built as "the pickup day is after the event day"; should it mean something
   else?
3. **Delivery by distance (WF-123; Part 3 Q1; Q4-1):** straight-line miles are built free (`deliveryMilesOn`); driving
   distance needs a paid map service after the free allowance: yes or no? Where exactly is the warehouse
   (`warehouseLatLng`)? A warning for two deliveries too close in time also needs drive times.
4. **Blocked customer (CR-B25):** refused on the phone, the website and New Booking, or a note for staff (built: a
   note)?
5. **Pickup Day Counts as Booked (CR-B03):** the Owner's alone forever?
6. **Drizzle or Prisma (Q-1, WF-21):** keep Drizzle (recommended)?
7. **Quote holds (D-1, CR-B47):** never (today), any staff member on one quote, or only the Owner?
8. **Outside systems (D-2, Q-2; Q4-7):** staff keys only (built, Off), a read-only availability or calendar feed with a
   key in the link, or a full API that also writes?
9. **Driver app (Q-5, D-5; Q4-8):** the phone web app (built, Off) or a store app later? Clock in and out, waivers,
   notifications and calling through the business number wait for this.
10. **Delivery methods (CR-B59):** the fees for customer pickup and staffed service, which items each allows, and
    whether a pickup order with no address is still priced.
11. **Coupons:** which conditions are wanted, including weekday-only (A174)? All built in one module, Off.
12. **Buffer days for one order:** may an order's own days shorten an item's cleaning days (built: no, they only add)?
    Should a reason be required (built: optional, logged)?
13. **Repeat orders (A295, CR-B51):** each repeat is a staff hold staff confirm; confirm right away instead?
14. **Lifecycle words:** "Needs Staff Attention" shows as Held, a spam inquiry as Declined. Right?
15. **Decision 26:** the final town and ZIP list and the $10 / $15 delivery table.
16. **Preview database (CR-B145):** may Hark create a free second Neon database for previews ($0)?
17. **Special local tax (A189):** is a separate percent line wanted, and on which items? (Ask the accountant.)
18. **Price by hand on one item (A129, A133):** wanted, beside today's whole-rentals price by hand?
19. **Category pricing (A193):** a separate listing that shares stock, or a category price rule with extra categories?
20. **Texts to a second number (A43):** should payment links go to the other phones too, or only reminders?
21. **Several-day bookings (A307):** move all their days together in one step?
22. **Venues (A311):** venue notes and files too (Cloudflare R2, free up to 10 GB)?
23. **Schedule rules (A356 to A366, CR-27):** later, or which first (minimum notice in hours, time slots, setup
    minutes)?
24. **Booking beyond stock (A259, Q-3):** never (today), Owner only, or Owner and Secretary?
25. **Past orders (A333):** save the paper total as the order total (no payment recorded)?

Screens still for the Admin section (not questions): the order-page buttons for A108, A181 and A245/A246, and versions
(A199) in New Booking's options box; their server functions are built and tested.

## Costs

Nothing was bought, signed up for, upgraded or turned on. Named only, if Abraham chooses them later: a map service for
driving distance (Google Distance Matrix or Routes, about $5 per 1,000 requests after the free monthly allowance and a
billing account); Apple Developer $99 a year and Google Play $25 once (store apps only; the phone web app is $0); call
minutes on Twilio for calling customers through the business number; venue files within Cloudflare R2's free 10 GB; a
free second Neon project for previews ($0); Vercel Pro about $20 a member a month and a paid Neon plan only if the free
limits are reached (not planned).

## Drafts

Customer-facing words wait for Abraham's OK and are not used until then: D1 the fee line names in `feeRules` (saved as
a draft); D2 showing prices with the tax included to customers (`priceTaxDisplay`, staff only until approved); the
damage waiver line name stays the existing draft; delivery method fees start empty. Every other new word is on Admin
screens for staff. No phone prompt, text, email or website wording was added, and no customer message was sent; no
charge, refund, void or delete was made.
