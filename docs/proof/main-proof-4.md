# Main Proof, Part 4 of 4 (A253 to A842, 89 Rows)

For Abraham. Checked Dec 3, 2026 on branch `claude/main-proof-4`, started from `e31f7731` (everything Main built today
plus all sections' work merged up to 3:46 PM ET). Rows: Hark's coverage register for Main, part 4 (89 rows of the
849-item checklist, Complete Rental Specification Appendix A). Hark's first-pass status was not taken as proof: every row
below was checked against the code and a test that proves it.

Status words:

- **BUILT:** works today, no switch. A file and a test prove it.
- **BUILT-OFF-SWITCH:** built behind the named Admin switch, Off (today's behavior) to start. A file and a test prove it.
- **CONFLICT-SWITCH:** today's decided or live behavior stays the default; the document's version is behind the named
  switch, Off, and the test proves both sides.
- **FUTURE PHASE:** a later phase in Main's plan (`docs/spec-plan-main.md`: CR-23 locations, sub-rentals and vendors;
  CR-24 recurring orders; CR-25 customer pickup; CR-26 webhooks; CR-27 schedule rules; ED-1 to ED-6 the driver app).
  Where the item names a backend piece the app would use, that piece's file and test are given.
- **PLANNED:** in the plan, waiting for Abraham's decision; nothing built.
- **MISSING:** no file and test prove it (none left; see "What was missing").

The commit is `git log -1 --format=%h -- <test file>` (the plan file for rows with no test).

## Rows

> **Consolidated Dec 3, 2026 (`claude/main-proof-all`, see `docs/proof/main-proof-summary.md`).** Rows marked "(consolidated)" now point at the one implementation kept when two proof branches built the same feature; the commit column names the consolidation commit.

| ID | Status | File | Test | Commit | Notes |
|---|---|---|---|---|---|
| A253 | BUILT-OFF-SWITCH (`stockConflictListOn`) | `src/lib/stock-conflicts.ts` | `tests/main-proof-4-conflicts.test.ts` "A253: a close turnaround (picked up the morning it goes out again) names both orders; not an overbooked day" | 29643e02 | Built now: close turnarounds on the Dashboard's Stock Conflicts card (question Q4-1) |
| A254 | BUILT-OFF-SWITCH (`stockConflictListOn`) | `src/lib/stock-conflicts.ts` | `tests/main-proof-4-conflicts.test.ts` "A254 / A255: one list of every upcoming overbooked day, naming each order that holds the item (a cancelled one is not listed)" | 29643e02 | Built now: one list for the next 60 days (the opt-in Inventory Problems card already listed 14 days without orders) |
| A255 | BUILT-OFF-SWITCH (`stockConflictListOn`) | `src/lib/stock-conflicts.ts` | `tests/main-proof-4-conflicts.test.ts` "A254 / A255: one list of every upcoming overbooked day, naming each order that holds the item (a cancelled one is not listed)" | 29643e02 | Built now: each conflict links to the orders that cause it |
| A256 | BUILT-OFF-SWITCH (`rentalBuffersOn`) (consolidated) | `src/lib/rental-buffers.ts` | `tests/main-proof-4-buffers.test.ts` "A256 On with b: = 1: a booking holds the day before its delivery, and a new booking needs its own day before free"; `tests/proof2-cr-b41-order-buffers.test.ts` (Main proof 2 CR-B41, now against this design) | 1b211260 | After pickup existed (CR-7); days before delivery built now ("b:" entries in rentalBufferDays). Kept over Main proof 2's `orderBuffersOn` / `rentalBufferBeforeDays` (same features, removed). |
| A257 | BUILT-OFF-SWITCH (`orderBufferDaysOn`) (consolidated) | `src/lib/order-buffers.ts` | `tests/main-proof-4-buffers.test.ts` "On: one order's days before and after count on every check; the activity log has it; Off again: not counted"; `tests/proof2-cr-b41-order-buffers.test.ts` (Main proof 2 CR-B41, now against this design) | 1b211260 | Built now: Buffer Days box on the order page; refused when it would double-book. Kept over Main proof 2's `orderBuffersOn` / `rentalBufferBeforeDays` (same features, removed). |
| A258 | BUILT-OFF-SWITCH (`rentalBuffersOn`) (consolidated) | `src/lib/rental-buffer-days.ts` | `tests/main-proof-4-buffers.test.ts` "A258 On with * = 1: every item holds its pickup day too; Off: today (the pickup day is free)"; `tests/proof2-cr-b41-order-buffers.test.ts` (Main proof 2 CR-B41, now against this design) | 1b211260 | Built now: "*" = every item in rentalBufferDays. Kept over Main proof 2's `orderBuffersOn` / `rentalBufferBeforeDays` (same features, removed). |
| A259 | CONFLICT-SWITCH (`overbookingMode`) | `src/lib/overbooking.ts` | `tests/main-proof-4-overbooking.test.ts` "owner: the Owner on New Booking may book a listed item beyond stock up to its extra units; logged with the units short" | 47a1f3bf | Built now, every option of Q-3 / D-3: never (default, today) / owner / staff; also test "never (today): no booking goes beyond stock, even for the Owner with the item listed" |
| A260 | BUILT | `src/app/admin/(app)/pos/actions.ts` | `tests/pos-item-picker.test.ts` "one day (Thursday, picked up Friday): every castle and the maze is free" | f2b53fdc | New Booking's "N available" (availabilityFor), live |
| A261 | BUILT | `src/lib/alternatives.ts` | `tests/main-proof-4-existing.test.ts` "the booked Castle is not free; the next size up and the next size down are offered" | 1e6c8578 | Live on the phone (key 1) and New Booking (posAlternativesOn); the register's old test did not cover it |
| A262 | BUILT | `src/lib/alternatives.ts` | `tests/main-proof-4-existing.test.ts` "two-way: the Small Castle's next size up is the Big Castle (skipping the booked one), and the Big Castle's next size down is the Small Castle" | 1e6c8578 | Alternates come from size order, so they work both ways |
| A263 | BUILT | `src/lib/availability.ts` | `tests/item41-addons-shared-stock.test.ts` "a stock group chosen in Admin makes items share one unit, and is logged" | e40cb5ec | Stock groups and laser pools (also tests/pos-item-picker.test.ts "laser pools: the maze with 6 guns uses a 6-gun set from the shared pool") |
| A264 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23 (Complete Rental p7 §5.1): sub-rentals are a later phase; A259's sub-rent allowance covers booking beyond stock now |
| A265 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23: sub-rental reports, later phase; the overbooked bookings are in the activity log (order.overbooked) |
| A266 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23: vendor items, later phase |
| A267 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23: sharing inventory with another company, later phase |
| A268 | BUILT-OFF-SWITCH (`stockBlocksOn`) | `src/lib/stock-blocks.ts` | `tests/wf-stock-blocks.test.ts` "On: blocked units can't be booked on any blocked day; outside the range stock is full" | eb22f2c2 | WF-18 + WF-25 |
| A269 | BUILT-OFF-SWITCH (`stockBlocksOn`) | `src/lib/stock-blocks.ts` | `tests/wf-stock-blocks.test.ts` "ending a block gives the units back; the row stays, and both steps are in the Activity log" | eb22f2c2 | Dated maintenance block; a unit put in Maintenance (live) is in tests/units.test.ts |
| A271 | BUILT | `src/lib/units.ts` | `tests/units.test.ts` "out of service: Owner or Secretary with a reason; history kept; bookings move to another unit or are flagged" | f2b53fdc | Statuses maintenance, damaged, missing (stolen = missing), with reason and history |
| A272 | BUILT-OFF-SWITCH (`inspectOnReturnOn`) | `src/lib/unit-care.ts` | `tests/wf-inspect-on-return.test.ts` "On: after a new pickup the unit waits; marking it Inspected (name and time kept) frees it" | 50404ebd | Units not checked in stay set aside until inspected (WF-20) |
| A276 | BUILT-OFF-SWITCH (`stockViewOn`) | `src/lib/stock-view.ts` | `tests/wf-stock-view.test.ts` "shows booked, held, blocked and free; free matches what the booking check allows" | 96f8f489 | Stock by Day grid for a range of days (WF-23) |
| A277 | FUTURE PHASE | `docs/spec-plan-main.md` | `tests/deep-check-a34-storage-places.test.ts` "two places: parsed, the chosen one starts the route (the first when none is chosen)" | f91813c5 | CR-23: multi-location stock is a later phase; the backend piece that exists, storage places, is tested |
| A295 | BUILT-OFF-SWITCH (`recurringOrdersOn`, consolidated) | `src/lib/recurring-orders.ts` | `tests/proof2-cr-b46-b47-b51-b53-orders.test.ts` (CR-B51 repeat orders) | 44d06cb9 | Was FUTURE PHASE (CR-24) here; Main proof 2 built it: each repeat its own staff hold, never charged. Admin's version of this file (claude/sharp-ptolemy-0g42pp 39b9b93c) wins at the next merge. |
| A296 | BUILT | `src/lib/orders.ts` | `tests/cr11-reschedule.test.ts` "a booking over several days is checked on every day it is out (first, middle and last)" | 22f57b81 | One order over several days |
| A297 | BUILT | `src/lib/orders.ts` | `tests/multi-day-booking.test.ts` "checkout: one payment link for all days; the pay page and Sola charge the combined total; one payment confirms every day" | 2fe6f272 | Several days in one booking (payment group) |
| A307 | BUILT | `src/lib/orders.ts` | `tests/cr11-reschedule.test.ts` "a move onto a full day is refused and the order keeps its old day; a move onto a free day works" | 22f57b81 | Edit Order and Weather Day move an order's delivery and pickup together (editOrderItems, moveForWeather; also tests/deep-check-a18-weather-day.test.ts). A booking of several days (one payment) is not moved as a whole: question Q4-3 |
| A311 | BUILT-OFF-SWITCH (`savedVenuesOn`) | `src/lib/saved-venues.ts` | `tests/plan-verify-cr3.test.ts` "builds the school, links an order to it and to one venue; nothing else on the order changes" | ce4a9e4d | Venues reused across orders; venue notes and files are not built: question Q4-4 |
| A312 | BUILT-OFF-SWITCH (`customerContactsOn`) | `src/lib/customer-contacts.ts` | `tests/plan-verify-cr3.test.ts` "builds the school, links an order to it and to one venue; nothing else on the order changes" | ce4a9e4d | The organization is a customer with a type (CR-3) |
| A322 | BUILT | `src/lib/order-status-rules.ts` | `tests/wf17-status-rules.test.ts` "On: booking -> payment -> delivered -> picked up (Admin buttons and Deliveries)" | d8ef7c3d | Today any status change is accepted (also "Off: a skipping jump is accepted as today and nothing is logged"); with orderStatusRulesOn one step back stays allowed |
| A325 | BUILT-OFF-SWITCH (`editLockOn`) (consolidated) | `src/lib/edit-order.ts` | `tests/main-proof-4-edit-lock.test.ts` "Off: a second person's save goes through as today; On: it is refused and the order is unchanged"; `tests/main-proof-1-builds.test.ts` (WF-105 / CR-B36, now against `editLockOn`) | 1b211260 | Built now: the lock side of D-6; the warning side (editPresenceOn, orderEditConflictCheckOn) stays. Question Q4-2. Kept over Main proof 1's `orderEditLockOn` (same feature, removed). |
| A328 | BUILT-OFF-SWITCH (`recalcTotalsOn`) | `src/lib/order-recalc.ts` | `tests/main-proof-4-recalc.test.ts` "On: after a rule change (the sales tax rate), the unpaid order is priced again by today's rules; logged; nothing paid" | 47a1f3bf | Built now: Recalculate Totals (Owner, unpaid open orders only) |
| A329 | CONFLICT-SWITCH (`orderArchiveOn`) | `src/lib/order-archive.ts` | `tests/cr4-order-archive.test.ts` "On: archiving hides the order from All Orders and keeps everything; Unarchive brings it back" | 5582b2bf | Decided: orders are never deleted, they are cancelled (WF-14; ordersNoDeleteOn database lock, Off). The document's remove and restore is archive / unarchive behind orderArchiveOn, Off; both sides tested ("Off: no order can be archived and every order is listed, as today") |
| A332 | BUILT-OFF-SWITCH (`orderArchiveOn`) | `src/lib/order-archive.ts` | `tests/cr4-order-archive.test.ts` "On: archiving hides the order from All Orders and keeps everything; Unarchive brings it back" | 5582b2bf | CR-4 |
| A333 | BUILT-OFF-SWITCH (`pastOrderImportOn`) | `src/lib/outage-import.ts` | `tests/main-proof-4-past-orders.test.ts` "On: the dry run saves nothing; Confirm records a Picked Up order with the mark, no units, no price, no payment, nothing sent; it holds no stock" | 47a1f3bf | Built now: past dates in the Paper Order Import (needs outageImportOn too) |
| A335 | BUILT-OFF-SWITCH (`lateReturnsOn`) | `src/lib/stock-conflicts.ts` | `tests/main-proof-4-conflicts.test.ts` "A335: an order still Delivered after its pickup day is listed with its days late and items; on-time and picked-up ones are not" | 29643e02 | Built now: Late Returns on the Dashboard |
| A336 | BUILT-OFF-SWITCH (`deliveryMethodsOn`, consolidated) | `src/lib/delivery-methods.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B59 delivery methods) | 1df6607c | Was FUTURE PHASE (CR-25) here; Main proof 2 built customer pickup (CR-B59). |
| A343 | BUILT-OFF-SWITCH (`orderFieldHistoryOn`) | `src/lib/order-field-history.ts` | `tests/wf12-order-field-history.test.ts` "On: changing the address shows the old and new address, who and when; only what today's log misses is written" | 08374252 | Status history is always kept (database trigger); field history WF-12 |
| A353 | BUILT-OFF-SWITCH (`booksQuoteExpiry`) | `src/lib/invoices.ts` | `tests/books-spec-p2-11-quote-expiry.test.ts` "on: an expired quote does not become an invoice; a current one does" | ae465e9a | A quote never holds stock (tests/wf-pos-quotes.test.ts "saves version 1 as a Books draft quote, holds no stock, then version 2 voids version 1's quote"); the optional quote hold waits for D-1 |
| A356 | BUILT | `src/lib/jewish-calendar.ts` | `tests/same-day-cutoff.test.ts` "Monday 3:29 PM today is open, 3:31 PM it is not; other days are never affected" | f2b53fdc | Same-day cut-off (live). A minimum in hours is not a setting: question Q4-5 |
| A357 | BUILT | `src/lib/phone-booking-window.ts` | `tests/item43-phone-booking-window.test.ts` "with nothing changed is exactly today's rule" | 22342d18 | Phone books 3 months ahead (live), editable; read by the phone while phoneWindowFromAdmin is on |
| A359 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 schedule rules (plan: FUT). Hup Up rents whole days; question Q4-5 |
| A360 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); question Q4-5 |
| A361 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); whole-day and Thursday to Sunday rentals exist; question Q4-5 |
| A362 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); question Q4-5 |
| A363 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); a checkout answer needs online checkout (Part 0); question Q4-5 |
| A364 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); question Q4-5 |
| A365 | BUILT | `src/lib/rental-days.ts` | `tests/item42-rental-days.test.ts` "with nothing changed uses today's times and same-day reuse" | 8b2f9b9b | Default delivery window and pickup time, editable |
| A366 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-27 (plan: FUT); days around a rental exist (A256 / A257); minutes do not; question Q4-5 |
| A458 | BUILT-OFF-SWITCH (`surfaceAccessoriesOn`) | `src/lib/surface-accessories.ts` | `tests/a458-surface-accessories.test.ts` "On with grass: stakes are added, 4 per bounce house, free (no order line, no price, same subtotal)" | 1197124a | Rules name any Catalog accessory (stakes, sandbags, blowers) |
| A460 | BUILT | `src/app/admin/deliveries/actions.ts` | `tests/wf17-status-rules.test.ts` "On: booking -> payment -> delivered -> picked up (Admin buttons and Deliveries)" | d8ef7c3d | Picked Up marks items returned; inspection after return is inspectOnReturnOn |
| A461 | BUILT | `src/lib/availability.ts` | `tests/main-proof-4-existing.test.ts` "an order still marked Delivered (never marked Picked Up) holds its unit only through the day before pickup" | 1e6c8578 | Stock is counted by days, so a unit comes back after its pickup day by itself |
| A471 | BUILT-OFF-SWITCH (`customerContactsOn`) | `src/lib/customer-contacts.ts` | `tests/plan-verify-cr3.test.ts` "builds the school, links an order to it and to one venue; nothing else on the order changes" | ce4a9e4d | Several saved addresses per customer |
| A488 | BUILT-OFF-SWITCH (`customerContactsOn`) | `src/lib/customer-contacts.ts` | `tests/plan-verify-cr3.test.ts` "builds the school, links an order to it and to one venue; nothing else on the order changes" | ce4a9e4d | Its activity: tests/wf-customer-timeline.test.ts "adds the order, its status change, the quote, the email and the inquiry; amounts only with showMoney" (customerTimelineOn) |
| A526 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | Push notifications come with the future apps (plan section 8; event list CR-26) |
| A581 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-25: customer pickup, later phase |
| A598 | BUILT | `src/lib/staff-perms.ts` | `tests/wf38-delivery-redaction.test.ts` "the Deliveries screen shows the driver's stop (address, item, directions) and no money" | 0bdd7160 | WF-38 |
| A600 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23: locations are a later phase |
| A670 | BUILT-OFF-SWITCH (`previewNoMoney`) | `src/lib/preview-money.ts` | `tests/wf-preview-never-moves-money.test.ts` "On, preview: no Sola card page, no card payment by phone" | 7ddde983 | Test bookings on the preview never charge; New Booking's pay later books without charging (live) |
| A789 | PLANNED | `docs/spec-plan-main.md` | none | 885dd67e | CR-28 / Q-2: who may read the calendar feed and how (a key in the link) is Abraham's decision; nothing built. The customer's own order calendar file exists (src/lib/paid-extras.ts) |
| A792 | BUILT-OFF-SWITCH (`apiV1On`) | `src/lib/api-v1.ts` | `tests/api-v1-staff.test.ts` "an office key works on every read route and gets the money, the same price as New Booking" | c1890a40 | Staff keys read orders, customers, quotes, availability; writes and outside systems wait for Q-2 |
| A793 | BUILT-OFF-SWITCH (`apiV1On`) | `src/app/api/v1/staff/availability/route.ts` | `tests/api-v1-staff.test.ts` "an office key works on every read route and gets the money, the same price as New Booking" | c1890a40 | Availability and the New Booking price for one item and day |
| A794 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-26 (Complete Rental p18 §18): outbound webhooks, later phase |
| A805 | FUTURE PHASE | `src/lib/api-v1.ts` | `tests/api-v1-staff.test.ts` "a delivery key gets no money fields, and a Delivery login only its own stops and orders" | c1890a40 | ED-1 to ED-6 (Employee/Driver App, future). Backend: /api/v1/staff (apiV1On). Store apps cost Apple $99/yr, Google Play $25 (Q-5) |
| A806 | FUTURE PHASE | `src/lib/tasks.ts` | `tests/tasks.test.ts` "labor: Owner sets rates; time by timer or hours; cost = hours x rate (rate kept at the time); project profit" | f2b53fdc | ED-1 to ED-6 (Employee/Driver App, future). Backend: task time by timer or hours; a separate clock in/out with breaks is not built (app phase) |
| A807 | FUTURE PHASE | `src/app/admin/deliveries/page.tsx` | `tests/wf-packing-list.test.ts` "adds up the items going out and coming back, per item name" | 8fb459a7 | ED-1 to ED-6 (Employee/Driver App, future). Backend: packing list (packingListOn) |
| A808 | FUTURE PHASE | `src/lib/delivery-route.ts` | `tests/delivery-route.test.ts` "Google Maps directions: origin, destination, stops in between, driving" | a7b53747 | ED-1 to ED-6 (Employee/Driver App, future). Backend: free Maps and Waze links |
| A809 | FUTURE PHASE | `src/lib/delivery-stops.ts` | `tests/wf-stop-order.test.ts` "moving stop 3 up saves the whole day's order; a reload shows it; Google links follow the list" | e2c7a796 | ED-1 to ED-6 (Employee/Driver App, future). Backend: stop order (stopOrderOn) |
| A810 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Calling through the business number needs paid call minutes (Twilio per-minute); not built |
| A811 | FUTURE PHASE | `src/app/api/v1/staff/orders/[id]/route.ts` | `tests/api-v1-staff.test.ts` "a delivery key gets no money fields, and a Delivery login only its own stops and orders" | c1890a40 | ED-1 to ED-6 (Employee/Driver App, future). Backend: one order without money for drivers |
| A812 | FUTURE PHASE | `src/lib/tasks.ts` | `tests/tasks.test.ts` "Delivery sees and updates only their own tasks, and can't create, reassign or retitle" | f2b53fdc | ED-1 to ED-6 (Employee/Driver App, future). Backend: tasks and subtasks |
| A813 | FUTURE PHASE | `src/lib/delivery-signature.ts` | `tests/deep-check-a19-signature.test.ts` "required with approved words: blocked until signed; the signature is saved with the order" | 438fe1ed | ED-1 to ED-6 (Employee/Driver App, future). Backend: signature at delivery (signatureAtDelivery, off) |
| A814 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Waivers are not built (#397, Other); their words need Abraham's approval |
| A815 | FUTURE PHASE | `src/lib/delivery-photos.ts` | `tests/delivery-photos.test.ts` "a JPEG is stored privately in R2 under the order and stop, with who took it" | f2b53fdc | ED-1 to ED-6 (Employee/Driver App, future). Backend: delivery photos |
| A816 | FUTURE PHASE | `src/lib/units.ts` | `tests/units.test.ts` "out of service: Owner or Secretary with a reason; history kept; bookings move to another unit or are flagged" | f2b53fdc | ED-1 to ED-6 (Employee/Driver App, future). Backend: unit status with reason |
| A817 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Barcodes are checklist items 278-289 (another section); unit codes exist (src/lib/units.ts) |
| A818 | FUTURE PHASE | `src/app/api/v1/staff/deliveries/route.ts` | `tests/api-v1-staff.test.ts` "a delivery key gets no money fields, and a Delivery login only its own stops and orders" | c1890a40 | ED-1 to ED-6 (Employee/Driver App, future). Backend: the day's stops |
| A819 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Backend event list for notifications is CR-26 (future) |
| A820 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Not built; no backend named |
| A821 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Staff list exists (Staff page); app address book later |
| A822 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Not built; no backend named |
| A823 | FUTURE PHASE | `src/lib/settings.ts` | `tests/blocked-callers-admin.test.ts` "a word added counts as withheld; a word removed reaches the hotline" | a7b53747 | ED-1 to ED-6 (Employee/Driver App, future). Backend: blocked callers (phone) |
| A824 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). App screen option only |
| A825 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | ED-1 to ED-6 (Employee/Driver App, future). Phone web app saved to the home screen is Hark's option for Q-5; not built |
| A826 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23 (Complete Rental p7 §5.1): multiple locations, later phase |
| A827 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23 (Complete Rental p7 §5.1): price per location, later phase |
| A828 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23 (Complete Rental p7 §5.1): items shared between locations, later phase |
| A834 | FUTURE PHASE | `docs/spec-plan-main.md` | none | 885dd67e | CR-23 (Complete Rental p7 §5.1): vendor items, later phase |
| A836 | BUILT-OFF-SWITCH (`dataImportOn`) | `src/lib/data-import.ts` | `tests/main-proof-4-data-import.test.ts` "On, customers: the dry run saves nothing; Confirm adds the new ones, skips a known phone without changing it, reports bad lines; nothing sent" | cf88d60c | Built now: customers and items (Data Import); orders: tests/cr17-outage-import.test.ts (outageImportOn) |
| A841 | BUILT | `src/lib/dates.ts` | `tests/b28-one-time-zone.test.ts` "dates and the Jewish calendar use the same zone, even when BUSINESS_TIMEZONE is set" | 9ada0839 | One fixed zone, Monroe NY (decided B28); not editable on purpose |
| A842 | BUILT | `src/lib/money.ts` | `tests/main-proof-4-existing.test.ts` "US dollars with a comma for thousands; cents shown when there are any; the books' base currency is USD" | 1e6c8578 | USD |

## What Was Missing, and What Was Built

Every switch below is Off to start (today's behavior), in All Settings with a Title Case label and a plain-English
explanation, and listed in `tests/wf-new-plan-switches-off.test.ts`. No migration was needed.

| Row | Was | Built | Switch |
|---|---|---|---|
| A253 | No warning for bookings too close to deliver | Close turnarounds: the units picked up in the morning must go out again that day (`src/lib/stock-conflicts.ts`), on a new Dashboard card, Stock Conflicts | `stockConflictListOn` |
| A254 | Overbooked days only on the opt-in Inventory Problems card, 14 days | One list of every overbooked day in the next 60 days | `stockConflictListOn` |
| A255 | The card linked to the day, not the orders | Each conflict names and links the orders that hold the item that day | `stockConflictListOn` |
| A335 | No late-return flag | Late Returns: orders still Delivered after their pickup day, with days late and items | `lateReturnsOn` |
| A256 | Days after pickup only (CR-7) | Days before delivery: `b:` entries in the same list (`b:12`, `b:c:3`, `b:*`), counted on every channel and in the new booking's own check | `rentalBuffersOn` |
| A258 | Per item or category only | `*` = every item (an item's or category's own entry wins) | `rentalBuffersOn` |
| A257 | No per-order buffer | Buffer Days box on the order page (Owner, Secretary): days before delivery and after pickup for one order, kept in its event details, counted on every channel, refused when it would double-book, in the activity log (`src/lib/order-buffers.ts`) | `orderBufferDaysOn` |
| A259 | Never beyond stock (decided; D-3 open) | Every option: never (default), owner, staff; the Owner's item list with extra units; New Booking only, under the same locks; New Booking's number includes them with a note; each one logged as `order.overbooked` (`src/lib/overbooking.ts`) | `overbookingMode`, `overbookItems` |
| A325 | Warning only (D-6 open) | The lock: the first person who opens Edit Order holds it for 15 minutes or until they save; others see who holds it and their save is refused | `editLockOn` |
| A328 | No recalculation button | Recalculate Totals (Owner, unpaid open orders): the same pricing step every channel uses; hand prices and frozen prices kept; old totals kept when it can't be priced (`src/lib/order-recalc.ts`) | `recalcTotalsOn` |
| A333 | Paper import refused past dates | Past orders recorded as Picked Up (no stock, units, price, payment or message) | `pastOrderImportOn` (with `outageImportOn`) |
| A836 | Orders only (paper import) | Data Import page for customers and Catalog items: dry run first; existing records never changed; new items saved turned off (`src/lib/data-import.ts`) | `dataImportOn` |
| A261, A262 | Code live, no test proved it (the register named an unrelated test) | Test: alternates up and down, both ways | none (live) |
| A461 | Code live, no test | Test: a unit is free after its pickup day even when the order was never marked Picked Up | none (live) |
| A842 | Code live, no test | Test: US dollar format and the USD base currency | none (live) |

Other changes: `ACTIVE_ORDER_SQL` re-exported through `src/lib/services/availability.ts` (the new code imports the
services, not the internals); the stock rules editor keeps `*` and `b:` entries; the Event Details box keeps an order's
buffer days; `tests/wf-edit-presence.test.ts` reads the new page line.

## Questions for Abraham

- **Q4-1 (A253):** "Bookings too close together to deliver" is built as a same-day turnaround of the same unit. Do you
  also want a warning for two deliveries too close in time for one driver? That needs drive times (Google Maps is paid
  after its free allowance); not built.
- **Q4-2 (A325, D-6):** lock (`editLockOn`) or warn (`editPresenceOn`, `orderEditConflictCheckOn`)? All are built and
  Off.
- **Q4-3 (A307):** an order moves as a whole today (Edit Order, Weather Day). A booking of several days with one payment
  can't be shifted as a whole. Build that (all its days moved by the same number of days, in one step)?
- **Q4-4 (A311):** venues are reused across orders (`savedVenuesOn`). Do you want venue notes and venue files too?
  Files would use the existing Cloudflare R2 storage (free up to 10 GB).
- **Q4-5 (A356 to A366):** Main's plan marks the schedule rules (CR-27) as a later phase, but the documents list them only
  in Appendix A. Confirm later, or pick which to build: a minimum notice in hours (today: the same-day cut-off), time
  slots, time steps, fixed durations, schedule profiles, setup minutes. Hup Up rents whole days today.
- **Q4-6 (A259, Q-3):** booking beyond stock: never (today), Owner only, or Owner and Secretary?
- **Q4-7 (A789, A792, A793, Q-2):** for outside systems: (a) staff keys only (built, Off), (b) a read-only availability
  or calendar feed with a key inside the link (calendar apps can't send a key any other way), (c) a full API that also
  writes. The calendar feed (A789) waits for this answer.
- **Q4-8 (A805 to A825):** the driver app stays a later phase (Q-5). Clock in and out with breaks, waivers, notifications
  and calling through the business number wait for it; task time and the staff API exist now.
- **Q4-9 (A333):** past orders are saved with no price (the paper price goes in the note). Should the paper total be
  saved as the order total instead (still with no payment recorded)?

## Costs

Nothing was bought, signed up for or turned on. Costs named by these rows, all only if Abraham chooses them later:
Apple Developer $99 a year and Google Play $25 once (store apps, A805; the phone web app costs nothing); call minutes on
Twilio for calling customers through the business number (A810); Google Maps distance requests after the free monthly
allowance (Q4-1); venue files within the free 10 GB of Cloudflare R2 (Q4-4).

## Drafts

None. Every new word is on Admin screens for staff (Stock Conflicts, Late Returns, Buffer Days, Recalculate Totals, the
lock notice, Data Import, the sub-rent note on New Booking). Nothing new reaches a customer, the website, a text, an
email or the phone.

## Totals

| Checked | BUILT | BUILT-OFF-SWITCH | PLANNED | FUTURE PHASE | CONFLICT-SWITCH | Still MISSING | New tests | Costs | Drafts | Questions |
|---|---|---|---|---|---|---|---|---|---|---|
| 89 | 17 | 28 | 1 | 41 | 2 | 0 | 36 in 8 new files (plus 7 switch checks and 1 default check in `tests/wf-new-plan-switches-off.test.ts`) | 0 new (4 named, none bought) | 0 | 9 |

After the consolidation (Dec 3, 2026): A295 and A336 moved from FUTURE PHASE to BUILT-OFF-SWITCH (built by Main proof 2 as CR-B51 and CR-B59).

Before this check, 16 rows had no file and test that proved them: 12 were built (above) and 4 got their first test.
