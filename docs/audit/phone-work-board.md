# PHONE WORK BOARD (one board for all four sessions)

Started Sun Nov 29, 2026, 1:20 AM ET by the main phone session (`claude/nifty-mendel-7hlzdb`, the only merger to live).
Abraham, 1:11 AM: "give them now all bugs to make sure the phone system is ready to use as soon as possible" and "Make
sure the work is evenly divided, so no session will stop work."

**How to use it**
- Take the top item of your own column, mark it `in progress by <branch>` here (one-line commit), fix it with a test that
  fails before and passes after, push your own branch, post `ready to merge: <branch>, <items>`.
- Stay inside your column's files. A file owned by another column: post the change you need here instead.
- An empty column takes the bottom item of the longest column (mark it moved).
- Every fix: `npm run typecheck`, `npm test`, `npm run build` on your branch merged with live first.
- "PHONE READY" is posted by the main phone session only when this board is empty and every path passed a full
  simulated call.

Live now: `75388d7` (deploy dpl_6juZwgRtRCUR34zy8VGVPG27KZTq READY). Already live, so **verify only** (deep-check
column): M10/Pay1 (aab70a0), M12 second half (f9890e6), M19 (d8fa854), M27 catalog half (a4692c0, P11), M48 (5492a2b).

## Done by the main phone session, waiting for the next merge (on `claude/nifty-mendel-7hlzdb-website`)

| Item | Commit |
|---|---|
| Card payment not confirmed: slot `card_not_confirmed` ("Card payment not confirmed"), second Sola look with hold music, staff alert held over Shabbes, key 1 link with a Sola re-check (no double charge), no key 5 s ends | bb0af00 (live in 75388d7) |
| Shabbes cut-off slots `shabbes_cutoff_part1` / `part2`, `clear_cart_confirm`, `voicemail_off`, M66 (same-day re-check), M64 phone side | live |
| Delivery charges slot `delivery_charges` + flat delivery pricing | live |
| Ocean balls second day at 50% off (price, hold both days, phone total, dated per-item lines on receipt, pay page, invoice, order page) | 1cf686d |
| Payment link page: heading, Shabbes words with times, one-hour reopen after Shabbes, Owner text `payShabbesNotice` | next commit |

## Main phone session (owns `src/lib/ivr/*`, `src/lib/sola-phonepay.ts`, `src/lib/offers.ts`, `src/lib/holiday-rentals.ts`, `src/lib/second-day.ts`, `src/lib/delivery-flat.ts`, `src/app/pay/**`, `src/lib/payments-closed.ts`)

1. Friday to Sunday on regular weeks (1.5x, Abraham approved 1:02 AM) + Owner switch "Phone offers Friday to Sunday on regular weeks" (default on). **Waiting for Abraham: decision 33 (what the 1.5x includes on a regular week, since a Friday booking is already picked up Sunday today)**
2. Merge queue: **merged locally 1:35 AM, full suite 3,713 pass, build OK, goes live at ~2:57 AM ET**: `charming-curie-lcdclj` fb05186, `zealous-darwin-jit5l1` 7c57b80 (stripe-ops: S25 + P10 kept together). **Need to merge live first (conflicts), then post ready again**: `bold-ride-b340xq` (Sidebar, ServiceAreaC, config-registry, payments-closed, admin-nav test), `happy-dirac-vac084` (flow.ts, sola-phonepay.ts, phonepay-watch.ts, api-keys.ts). `focused-galileo-duk0va`: not needed, P10 fixed by zealous-darwin.
3. M19 follow-up: the recording pause targets the wrong call leg (note from another session).
4. Stripe keypad: star retry gets around MAX_TRIES (latent, Stripe off). **Moved to the website column (src/lib/stripe*.ts is the website's; its column was empty): FIXED on claude/bold-ride-b340xq**: the card tries of one hotline call are counted across hand-offs (on the call record, one database step), so at most 3 per call (before: 3 per hand-off, up to 9); stripe-pay-voice.ts only; test board-main-4-stripe-tries-per-call (simulated keypad call; fails before, passes after).
5. M18 race (ring all: late press 2 after another staff member took the call). **Moved to the website column (its column was empty, 1:17 AM): FIXED on claude/bold-ride-b340xq 978523d** (whisper-accept and operator-done only, 9 lines; test b4-staff-press-race, simulated call, fails before and passes after). Drop that one commit if you prefer to keep flow.ts to yourself.
6. Phone words waiting for Abraham (nothing ships before his OK): ocean balls menu prices on a two-day booking (decision 29); Yom Tov one-hour reopen (32).

## Website session (owns `src/app/(site)/**`, `src/components/site/**`, `src/lib/site-copy.ts` layout only, `src/lib/same-day-notice.ts`, `src/lib/stripe*.ts`, `src/app/paid/**`)

1. `src/lib/same-day-notice.ts:15` treats all of Saturday as Shabbes: a Motzei Shabbes booking link shows the wrong notice. Test Saturday 10 AM vs 8 PM. **FIXED on claude/bold-ride-b340xq b3fb86e** (hopeful-turing's 7e144f3 taken as it is, one version; tests website-same-day-live-text and board-website-1-same-day-saturday fail before, pass after)
2. ~~P10~~ fixed by zealous-darwin 07dedb1 (merged); bold-ride's own P10 reverted (781b170), one version. Instead: bold-ride: merge live (after 2:57 AM), resolve your conflicts (keep `payments-closed.ts` as on live), post ready.
3. `/paid` (the page after Sola): check it shows the paid order, the dated second-day lines (pay-breakdown) and never a second pay button after a late Sola approval (card not confirmed + link). **CHECKED by claude/bold-ride-b340xq**: no pay button, pay link or form in any state (approved, late approval, declined, error, old test link, no invoice); test board-website-3-paid-page. It shows no order lines: Sola returns only the plain (unsigned) invoice number, and its notice may not be in yet when the customer lands, so a breakdown could show a Total due that looks like a second charge. Showing the paid order needs a signed return link and words for "being confirmed": DECISION for Abraham.
4. Website service area: the delivery charges list matches Admin > Delivery settings exactly (prices change in Admin → the site changes); screenshot for Abraham. **FIXED on claude/bold-ride-b340xq**: the list is built from the Delivery settings amounts with Abraham's approved sentences (word for word with today's prices; the extra-boat part only while that charge is on); both service area layouts; test board-website-4-delivery-charges.

## Admin session (owns `src/app/admin/**`, `src/lib/config-registry.ts` and `src/lib/config-explanations.ts` entries other than the main session's keys)

1. Settings > Payment link: show `payShabbesNotice` (new, Abraham's Shabbes words with {start}/{end}) and `payClosedNotice` (Yom Tov) together, with a live preview of this week's times. **DONE on claude/optimistic-lovelace-ss2ioj**: Settings > Payment link (Owner only): both keys with Save, Undo last change, Reset to original, history, the {start}/{end} guard, and a preview of this Shabbes with its times from paymentsClosed(); test settings-payment-link.
2. Settings: the switch "Phone offers Friday to Sunday on regular weeks" (key `offerFriSunRegularOn`, the main session adds it to `settings.ts` once decision 33 is answered): Owner only, plain-English explanation; Chanukah and Chol Hamoed not affected. Until then: item 3.
3. Recordings / Hotline prompts: the new slots show, play and upload: card_not_confirmed, delivery_charges, shabbes_cutoff_part1, shabbes_cutoff_part2, clear_cart_confirm, voicemail_off, same_day_closed. **DONE on claude/optimistic-lovelace-ss2ioj**: all 7 are on the Recording text list, confirm, upload (in pieces), go on the line and play; docs/recording-slots.md regenerated (1158 slots); test board-admin-3-new-slots.
4. Call log: a card-not-confirmed call shows "Card payment not confirmed" and the staff alert in its Journey; the order page shows the per-item second-day rows (check the layout at phone width). **DONE on claude/optimistic-lovelace-ss2ioj**: Journey shows "Card payment try 1 started", "Second Sola check: unclear", "Card payment not confirmed", "Card not confirmed: 1", "Staff alerted to call back", "Payment link sent" (6 words at most); order page per-item second-day rows checked at 390 px (no sideways scroll), named "Category - Item" like the first-day rows; tests journey-labels, board-admin-4-order-rows.

5. S22 (17:56 list): a balloon added in Admin under a new name can be booked by phone: only `src/lib/ivr/balloon-menu.ts` and Admin Catalog (main session said yes, 1:34 AM), with a simulated-call test. **in progress by claude/optimistic-lovelace-ss2ioj**

## Deep-check session (owns new files under `tests/` and the audit docs; fixes only in files no column owns, else post here)

1. Verify on live `75388d7` with a test each: M10/Pay1, M12 second half, M19, M27 catalog half (P11), M48. Mark VERIFIED or NOT FIXED here.
2. Full simulated calls (call driver from zealous-darwin) for: card not confirmed (no answer; unclear then approved / declined / nothing; key 1; no key), ocean balls on a two-day booking through checkout, Friday Shabbes cut-off then the pay link after Shabbes (open at the end, expired at 61 minutes).
3. S list (2026-11-28-1756 deep check): every phone or payment item still open after your merge.
4. Recording slots audit (read only): every slot in `src/lib/ivr/prompts.ts` has approved text and a Google voice fallback; list any that play nothing.
