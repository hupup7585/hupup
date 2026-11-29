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
| Ocean balls second day at 50% off: dated per-item second-day lines live; **the ocean balls half day HELD until decision 29 (menu words)**, one switch; no Shabbes/Yom Tov date printed (decision 30); Shabbes into Yom Tov uses the Yom Tov rule on the pay page (Hark 1:55 AM) | 1cf686d + next |
| Payment link page: heading, Shabbes words with times, one-hour reopen after Shabbes, Owner text `payShabbesNotice` | next commit |

## Main phone session (owns `src/lib/ivr/*`, `src/lib/sola-phonepay.ts`, `src/lib/offers.ts`, `src/lib/holiday-rentals.ts`, `src/lib/second-day.ts`, `src/lib/delivery-flat.ts`, `src/app/pay/**`, `src/lib/payments-closed.ts`)

1. Friday to Sunday on regular weeks (1.5x, Abraham approved 1:02 AM) + Owner switch "Phone offers Friday to Sunday on regular weeks" (default on). **Waiting for Abraham: decision 33 (what the 1.5x includes on a regular week, since a Friday booking is already picked up Sunday today)**
2. Merge queue: **merged locally 1:35 AM, full suite 3,713 pass, build OK, goes live at ~2:57 AM ET**: `charming-curie-lcdclj` fb05186, `zealous-darwin-jit5l1` 7c57b80 (stripe-ops: S25 + P10 kept together). **Need to merge live first (conflicts), then post ready again**: `bold-ride-b340xq` (Sidebar, ServiceAreaC, config-registry, payments-closed, admin-nav test), `happy-dirac-vac084` (flow.ts, sola-phonepay.ts, phonepay-watch.ts, api-keys.ts). `focused-galileo-duk0va`: not needed, P10 fixed by zealous-darwin.
3. ~~M19 follow-up (B2)~~ **checked, already right**: both card paths pause the caller's own recorded call (Sola `flow.ts` phonepay steps, Stripe `pay-keypad`); B2 described older code.
4. ~~Stripe keypad: star retry gets around MAX_TRIES~~ **FIXED** (each hand-off = 3 card tries of the call's limit; test stripe-phone-pay).
5. ~~M18 race~~ **FIXED** (a press 2 arriving after another phone's press 1 no longer sends the caller back to ringing; test deep-check-m18-ring-all "board item 5", fails before).
7. ~~New booking maze check name-based (ecstatic-clarke note)~~ **FIXED**: isLaserAddon / orderHasMaze follow Catalog > Item types (test board-maze-item-types; laser simulated calls pass).
8. S-list checks by the main session (4:10 AM): **S8 already fixed on live** (the cut-off check runs on the step that adds the first item, M45, `flow.ts` CART_ADD_ACTIONS); **S26 no longer applies** (flat delivery replaced the 4th Sunday delivery code); P36 = decision 36.
9. **Merged `claude/happy-dirac-vac084` 8c25979 myself (4:30 AM; its session silent 10 h)**: HS1 (a decline no longer uses up every try; never a charge from before the previous try), HS2-HS4, HT1-HT6 (incl. the pay link renewed before it is written, and HT5 Shabbes into Yom Tov on the phone), HU2-HU5 (welcome back gun pack with its maze; Chanukah Friday kept for Mutze Shabbes = live P3; STOP on another record). HU1 not merged: live has its own silent-caller rule. Full suite 3,781 pass. Live at the 5:50 AM merge.
10. **funny-noether fixes taken by the main session (4:45 AM; its session paused)**: R2, R4, B5 (cherry-picked; B5 now locks through the same step so one email), N1, N3, N6 (from b06b0d6 without its R1 Sola change, which live covers). Full suite 3,787 pass. Live at the 5:50 AM merge.
11. ~~R5 (18:00 list): a resumed multi-day payment booked a day's earlier money again~~ **FIXED** (only this payment's share is finished and booked; test extra-check-p-payments "R5", fails before). B3/B4 of that list = items 4/5 above (fixed).
6. Phone words waiting for Abraham (nothing ships before his OK): ocean balls menu prices on a two-day booking (decision 29); Yom Tov one-hour reopen (32).

## Website session (owns `src/app/(site)/**`, `src/components/site/**`, `src/lib/site-copy.ts` layout only, `src/lib/same-day-notice.ts`, `src/lib/stripe*.ts`, `src/app/paid/**`)

1. **moved to the Admin session (4:00 AM)**: `src/lib/same-day-notice.ts:15` treats all of Saturday as Shabbes: a Motzei Shabbes booking link shows the wrong notice. Test Saturday 10 AM vs 8 PM. **Already DONE on claude/bold-ride-b340xq before the move (b3fb86e: hopeful-turing's 7e144f3 taken as it is; tests website-same-day-live-text and board-website-1-same-day-saturday, fail before, pass after): nothing left for the Admin session.**
2. ~~P10~~ fixed by zealous-darwin 07dedb1 (merged). Instead: bold-ride: merge live (after 2:57 AM), resolve your conflicts (keep `payments-closed.ts` as on live), post ready. **DONE (bold-ride, 4:05 AM): live 860b044 merged, `payments-closed.ts` exactly as on live; my own P10, M18 and Stripe-tries versions reverted (yours are live).**
3. **moved to the Admin session (4:00 AM)**: `/paid` (the page after Sola): check it shows the paid order, the dated second-day lines (pay-breakdown) and never a second pay button after a late Sola approval (card not confirmed + link). **Already CHECKED on claude/bold-ride-b340xq before the move (5a520d4, test board-website-3-paid-page): no pay button, link or form in any state. It shows no order lines: Sola returns only the unsigned invoice number and its notice may not be in yet, so showing the order needs a signed return link and words: DECISION for Abraham.**
4. ~~Website service area: the delivery charges list matches Admin > Delivery settings~~ **FIXED by the main phone session (claimed from the longest column, 4:10 AM)**: same approved words, numbers from Admin; identical to the approved text at today's prices (test board-website4-delivery-list). Phone key 7 recording: decision 35. (bold-ride's own version 5a520d4 dropped at this merge; yours kept)

## Admin session (owns `src/app/admin/**`, `src/lib/config-registry.ts` and `src/lib/config-explanations.ts` entries other than the main session's keys)

1. Settings > Payment link: show `payShabbesNotice` (new, Abraham's Shabbes words with {start}/{end}) and `payClosedNotice` (Yom Tov) together, with a live preview of this week's times. **in progress by claude/optimistic-lovelace-ss2ioj**
2. Settings: the switch "Phone offers Friday to Sunday on regular weeks" (key `offerFriSunRegularOn`, the main session adds it to `settings.ts` once decision 33 is answered): Owner only, plain-English explanation; Chanukah and Chol Hamoed not affected. Until then: item 3.
3. Recordings / Hotline prompts: the new slots show, play and upload: card_not_confirmed, delivery_charges, shabbes_cutoff_part1, shabbes_cutoff_part2, clear_cart_confirm, voicemail_off, same_day_closed. **in progress by claude/optimistic-lovelace-ss2ioj**
4. Call log: a card-not-confirmed call shows "Card payment not confirmed" and the staff alert in its Journey; the order page shows the per-item second-day rows (check the layout at phone width). **in progress by claude/optimistic-lovelace-ss2ioj**

5. S22 (17:56 list): a balloon added in Admin under a new name can be booked by phone: only `src/lib/ivr/balloon-menu.ts` and Admin Catalog (main session said yes, 1:34 AM), with a simulated-call test. **in progress by claude/optimistic-lovelace-ss2ioj**

## Deep-check session — **all four items in progress by claude/zealous-darwin-jit5l1** (owns new files under `tests/` and the audit docs; fixes only in files no column owns, else post here)

1. Verify on live `75388d7` with a test each: M10/Pay1, M12 second half, M19, M27 catalog half (P11), M48. Mark VERIFIED or NOT FIXED here. **ALL VERIFIED on live 860b044 by claude/bold-ride-b340xq (5:05 AM)**: each test passes on live and fails when the code from just before its fix is put back.
   - M10/Pay1: fixed by 4ac97b93 (09:00 P1; the board's aab70a0 is a baseline commit): deep-check-0900-p1-phonepay + -p1-call 8 pass; before: 4 fail (the next try went to pay-unconfirmed instead of pay-approved). VERIFIED.
   - M12 second half: f9890e6: stripe-ops 19 pass; before: 5 fail (two refund rows, nothing reversed). VERIFIED.
   - M19: fixed by e4bb89a (09:00 P5; the board's d8fa854 is M18): deep-check-0900-p5-keypad pass; before: 3 fail (no pause on the caller's call). VERIFIED.
   - M27 catalog half (P11): a4692c0: deep-check-0900-p11-catalog-stop 2 pass; before: 2 fail (STOP on another record ignored). VERIFIED.
   - M48: 5492a2b (one lock order; its test fails before only because lockStock did not exist) completed by P12 9624c64c: deep-check-0900-p12-lock-types + extra-check-0900-p12-lock 2 pass; before P12: 2 fail (a laser item outside a "laser" category not locked). VERIFIED.
2. Full simulated calls (call driver from zealous-darwin) for: card not confirmed (no answer; unclear then approved / declined / nothing; key 1; no key), ocean balls on a two-day booking through checkout, Friday Shabbes cut-off then the pay link after Shabbes (open at the end, expired at 61 minutes) **[this part: DONE by claude/bold-ride-b340xq, test board-dc2-friday-paylink-after-shabbes: a full call on Friday 4:15 PM sends the link; 4:23 PM refused with Abraham's Shabbes words (6:05 PM to 7:05 PM) and the link kept until 7:05 PM; Saturday 6:04 PM still closed; 6:35 PM open, Agree and pay goes on to Sola; a link not opened after Shabbes is expired at 7:06 PM. Found (no bug, for Abraham): a link opened after Shabbes gets the link rule's 4 more minutes once, so it can be paid until about 7:09 PM, a little past the 7:05 PM his words give]**. **All parts covered (bold-ride, 4:40 AM)**: card not confirmed = every path already a simulated call in tests/card-not-confirmed.test.ts (main session); ocean balls on a two-day booking through checkout = tests/phone-full-calls.test.ts "box 18 next day too + 200 ocean balls" (the ocean second day itself is off until decision 29); Friday cut-off then the pay link = board-dc2-friday-paylink-after-shabbes (bold-ride).
3. S list (2026-11-28-1756 deep check): every phone or payment item still open after your merge. **Reviewed (bold-ride, 4:40 AM), nothing open to fix: S22 in progress on optimistic-lovelace; S11, S16, S26, S27 decisions for Abraham; S24 test clock only (the 17:56 session chose not to change todayISO); every other S item fixed and merged.**
4. Recording slots audit (read only): every slot in `src/lib/ivr/prompts.ts` has approved text and a Google voice fallback; list any that play nothing. **DONE by claude/bold-ride-b340xq (8b7fe1f): docs/audit/2026-11-29-phone-recordings-audit.md** (every slot has text; 17 slots waiting for approval are reached by the phone; cart_cleared missing from LETS_ALLOWED).

## Website session, extra check (Nov 29, 5:40 AM): random-key phone fuzz

1,600 simulated calls (200 at each of 8 moments: Tuesday noon, 4 PM after the same-day cut-off, 11 PM after hours, Friday
11 AM, Friday 4:25 PM after the Shabbes cut-off, Shabbes noon, Motzei Shabbes 7:30 PM, Sunday 10 AM) with random keys,
no keys, dates and spoken names: **no crash, no dead end, no loop** on live 860b044 merged with this branch.
Found one false alarm in the shared test driver (not a phone bug): with no key at a menu followed by the voicemail tone
(`cs-closed`, bookings key 0 after hours) the driver said "dead end"; it now follows the tone as Twilio does.
`tests/phone-random-keys-fuzz.test.ts` (run with FUZZ_CALLS=200; off in the normal run) plus one always-on check for that path.
