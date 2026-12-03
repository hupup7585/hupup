# Open decisions for Abraham

Things built and live with a placeholder or the current behavior kept, waiting for Abraham's decision. Nothing here
changes until he decides.

## Payment links on Shabbes and Yom Tov (Nov 27, 2026, item 2)

Built: from the Erev Shabbes / Erev Yom Tov cut-off (Admin "phoneCutoffMinutes", 15 minutes before candle lighting,
same as the phone) until the phone reopens after Shabbes / Yom Tov, every payment link shows a closed notice with no
card form, and the server rejects any payment attempt. Right after Shabbes / Yom Tov ends the links work again.

1. **Closed-page wording (not approved).** Placeholder shown now: "Payments are closed at this time."
   (`PAYMENTS_CLOSED_PLACEHOLDER` in `src/lib/payments-closed.ts`). Please send the exact wording, or publish it
   yourself: Admin > All settings > Texts and emails > "Payment link: notice on Shabbes and Yom Tov" (tick "I approve
   these exact words").
2. **Item hold on a link that would expire during Shabbes / Yom Tov.** Kept or released? Not decided: today's hold
   rules are unchanged (the hold ends at its normal time).
3. **ANSWERED (Nov 28, 2026, 11:05 PM; `docs/website-open-decisions.md` W2, built in `src/lib/website-checkout-window.ts`;
   deep check Nov 30 17:58 D24).** Was: Should website checkout also close from the cut-off until Shabbes / Yom Tov
   ends?

## Seasonal offers confirmation and first texts (Nov 27, 2026, items 3 and 5): built as asked, please confirm

- **Website sign-up box. ANSWERED: decision 17 (Abraham, Nov 29, 2026, 10:53 PM ET): a website sign-up is enrolled
  right away, with no YES (`src/app/text-alerts/actions.ts`; deep check Nov 30 17:58 D24).** Was: The website box still uses the YES double opt-in (SMS v3): the box sends the "reply YES"
  request, and the approved sign-up confirmation goes out when the customer replies YES (that is when the number
  joins). Say if the box should sign up straight away instead.
- **First text a number ever gets.** It now ends with exactly " Reply STOP to stop, or HELP for help." (catalog,
  order, payment link). For a brand-new number this replaces the longer first-text footer ("Msg frequency varies. Msg
  and data rates may apply. Reply STOP to opt out, HELP for help. Terms: link"), which still goes on the first order
  text after consent for a number we texted before.
- **Receipt "Total due".** The receipt email's grouped lines end with "Total due", which equals the amount just paid.
  Say if the receipt should use other words there (for example "Total paid").

## Admin and Bookkeeping (Admin session, Nov 27, 2026)

1. **Possible duplicate customers: consent and terms records on a merge.** Hark's item 2 said a merge moves the
   consent records to the kept record. The texting-consent and Terms records are locked by the database as legal
   records (they can never be edited), so a merge leaves them exactly as written on the merged record. They are still
   found by phone number as before, and the kept customer's page links to every record merged into it. Is that OK?
   (Orders, payments, texts, invoices, emails and notes do move; nothing is deleted; a STOP on any record wins.)
2. **Overpayments in Bookkeeping.** A second charge on an order already paid in full is now booked as
   "Overpayment (refund due)" (not a tip, not a taxable sale), and refunding it gives back no sales tax. Say if your
   accountant wants it shown another way.
3. **"Close-by areas" for the same-day notice.** Since the Nov 27 same-day notice (two versions by customer service
   hours) this list is not read; it is kept and labelled "Not used now". Remove it, or use areas again? (The two
   same-day hours settings still matter: changing one marks the same-day notice recordings for a new recording.)
4. **Item types (Catalog > Item types).** New booking and the laser gun stock follow the types you set there. The
   phone line, the prices and the offers still work them out from the names until they are connected (phone/payments
   session). Until then, if you set a type that differs from an item's name, New booking and the phone can disagree, so
   please leave the list as it is until that is done.

5. **Driver screen: how early a stop can be marked done (deep check 06:00 M55).** Delivered or Picked up can be
   pressed from the day before the stop (so an evening-before delivery works), not earlier. Is one day early right?

## Phone, payments, texts and delivery (phone/payments session, Nov 27, 2026)

1. ~~**4th Sunday + extra items.** Delivery on the 4th Sunday is 2x the zone price. Is the $5 for each additional item
   doubled too? Today: not doubled.~~ **ANSWERED (Abraham, Nov 27, 2026, 10:22 AM ET: "Should not be double")**: the 4th
   Sunday delivery is the normal flat delivery price (`src/lib/order-pricing.ts`); nothing is doubled (deep check Nov 30
   06:00 A34).
2. **Pack counting and the delivery promo with the $5 extra item.** Does a laser pack count as one item for the $5, and
   does the free-delivery promo also waive the $5? Today: each line counts; the promo does not waive the $5. **Note (deep check Nov 30 11:58 B32): the $5 extra-item charge is off since the Nov 27, 10:13-10:30 AM flat delivery
   prices (`src/lib/delivery-flat.ts` deliveryExtraItemOn: false), so this matters only if it is turned back on.**
3. **Website catalog STOP message (preview only until approved):** "This number replied STOP to our texts, so we
   cannot text it. To get our texts again, text START to (845) 415-7585." The live site shows the existing
   "could not send" line meanwhile.
4. **Website "tick the box" message (preview only):** "Please tick the box to get the catalog by text." (The button is
   off until the box is ticked, so this only shows if the browser skips that.)
5. **JOIN from a number that never got the catalog text:** still the older confirm-with-YES text, or sign up at once
   like the catalog JOIN?
6. **Catalog by text: one text or the photo series?** Today the approved first text, then each catalog photo as its
   own text.
7. **Address check: Google Maps key.** No Google Maps key is set, so the free US Census Bureau answers first, then
   OpenStreetMap. A Google key needs a Google Cloud card (free credit, but a card), so it is off unless you want it.
8. **Hold music for staff transfers: caller ID.** With hold music on, staff phones show the hotline number, not the
   customer's (Twilio limit). The switch stays off until you decide.
9. **Technical error after a payment:** today the caller hears the error line and then the before-payment goodbye.
   Keep, or a different goodbye when the payment already went through?
10. **(Decided and built: the `clear_cart_confirm` slot is live; deep check Nov 29 T38.)** **Clear cart confirm step:** should "clear cart" ask "press 1 to confirm" first? Today it clears at once.
11. **(`same_day_closed` decided and built with the approved words, S15 / M66; the Yom Tov cut-off words still wait; deep check Nov 29 T38.)** **Same-day closed line** (`same_day_closed`) and the **Yom Tov cut-off words**: wording waits for you.
12. **Voicemail access PIN (deep check 19):** default 1234, 4 digits. A longer PIN, or no phone access until a PIN is
    set, changes what callers hear.
13. **Separate preview database (deep check 22):** needs Hark to create the free Neon project `hupup-preview` and set
    the Preview-only database settings in Vercel (steps were sent).

## Storage clean-up that would delete data (deep check B6 and C1, Nov 27, 2026)

The rule is never to delete live data, so these were not built. Both only free storage space.

1. **Old catalog photos.** When a photo is replaced in Admin, the old file stays in Cloudflare storage. Should it be
   removed?
2. **The raw copy of each incoming info@ email.** Each email is kept twice: once filed in the Admin inbox (text and
   attachments) and once as the original raw email. The raw copy is used to find the Reply-To address when replying.
   Should the raw copy be removed after some time (for example 90 days)?

## Cloudflare Workers to update (deep check C7, Nov 27, 2026)

The info@ email Worker (`cloudflare/info-inbox-worker.js`) was fixed: a Gmail forward error no longer stops the Admin
inbox copy, and a missing piece is logged. The new code takes effect once it is put on Cloudflare (free).

## Opt-out words with a space (extra check J5, Nov 27, 2026)

When someone texts "Opt out" or "Stop all" (with a space), the app records the opt-out but sends no confirmation,
expecting Twilio to send it (as Twilio does for STOP). If Twilio does not answer these with a space, the customer gets
no confirmation. One test text of "Opt out" from a test phone will show which it is; then the app can send the one
confirmation itself when Twilio doesn't. Nothing was changed, so a customer never gets two confirmations.

14. **Catalog email read-back (`catalog_got`, phone audit 2):** still "We got {letters}. To continue, press pound. To
    start over, press 1. To add more, press 2." The pound rule (Nov 23) says confirm lines end with the shared confirm
    ending (1 = correct, 2 = again). New words needed, including how "add more" fits.
15. **"Something went wrong" line (`went_wrong`, phone audit 3):** it still says "Let us head back to the main menu", but
    the phone now goes back one step instead. New words needed.
16. **Sola PhonePay "Only test calls" (phone audit 5):** the box is unticked in Admin. Is card-by-phone meant to be live
    for every caller now? (Nothing was changed.)
17. **Terms notice (`terms_notice`, phone audit 15):** still says "press #". It is not active on the live line; new words
    are needed before it is turned on.
18. **Two after-hours voicemail greetings (phone audit 17):** `vm_after_hours` (approved Nov 13) and `vm_closed`. Pick
    one; the other is retired.
19. **"(pickup {date})" in delivery texts (phone audit 26):** keep, or a different word?
20. **Slot file check (phone audit 16, Hark):** the "Address step 1 - house number" slot holds a file named "22 Address
    step 2 - house number.mp3". Please listen in Admin and re-upload if it is the wrong recording.
21. ~~Laser packs and the $5 extra-item charge (deep check M15)~~ **Settled (aa680d9)**: 3 sets of one kind count as 3
    everywhere, the same as the New booking screen. Say if it should be 1 instead.
22. **(Decided and built: live 4de3d06; deep check Nov 29 T38.)** **Same-day cut-off during checkout (deep check M66):** the cut-off is checked at the date step only. Re-checking at
    checkout needs the `same_day_closed` words (still waiting) so the caller hears why.
23. **Old laser lines (deep check M44):** a laser tag set whose catalog name has no gun count (for example "Laser Tag
    Set" instead of "6 Laser Guns") still gets the retired lines "second laser" / "second set" / "third set". Easiest:
    keep the gun count (6 or 4) in every laser set's name (Catalog), then the approved lines play. Or say which line it should
    hear. (The other retired lines in that check, the phone number and directions questions, are on steps no caller
    reaches today.)
24. **Yom Tov cut-off line (Abraham, 10:33 AM: "Same for Yom Tov with its own end time"):** the items are saved until one
    hour after Yom Tov, as for Shabbes. The approved words say "Shabbes" and "Saturday night", so on Yom Tov the caller
    still hears the Yom Tov closed greeting for now. Proposed words, for your OK: "Yom Tov is starting soon, so we cannot
    finish your booking right now. We will save your items until one hour after Yom Tov, [day] night, at [time]. Please
    call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov."

## Invoice page description (deep check 06:00, Nov 27, 2026)

The customer's invoice page (opened from the invoice link) now has its heading. It still has no page description
(the short text a phone may show under a shared link). The page is hidden from Google, so this only matters for link
previews. Suggested wording, not used until approved: "Your invoice from Hup Up Attractions. View or print it here."

## Welcome back with an item that is no longer free (extra check P4, Nov 27, 2026)

Welcome back adds the old cart's items one at a time. When the caller presses a key after the first one (0 the cart, 1
keep shopping, 2 another day), the other free items are added too (Hark's bug 4), but an old item that was taken in the
meantime is skipped without a word: the caller never hears the "item taken" screen for it. Which should it be?
1. Before going where the caller pressed, play the item-taken screen for each taken item (existing lines), then go on.
2. Go where the caller pressed (as today), and mention nothing.
Nothing was changed until you decide.


## Phone booking and payments (deep check 09:00 list, Nov 27, 2026, claude/ecstatic-clarke-x12we8)

27. **Ocean balls only, the line after the address (new delivery pricing):** the delivery charge is $0, so the line says
    "Your delivery address has been saved, delivery to {town} is 0 dollars." Proposed words, for your OK: "Your delivery
    address has been saved, delivery to {town} is free." (Nothing else changed; it plays as above until you decide.)
28. **"Other" items in the catalog (new delivery pricing):** an item whose category is not bounce houses, laser tag,
    paddle boats or ocean balls (Catalog > Item types: Other) is charged the bounce house price. Say if it should be
    different.
25. **Text updates question (Box 49) after many wrong keys (P15):** today a wrong key plays "Sorry, that is not a valid
    selection." and Box 49 again, with no limit (your Nov 16 rule for every menu). Should it stop after some number of
    wrong keys, and then what: no texts and on with checkout (as with no key), or something else? Nothing was changed.
26. **Payment link already sent when the Shabbes cut-off comes (P22):** the cut-off saves the cart and turns the order
    back into a held cart, so after Shabbes "welcome back" can offer it on the phone, but the payment link the caller
    already got says "This order is not waiting for payment". Which do you want after Shabbes (until one hour after the
    phone reopens)? (a) As today: the phone's welcome back, the link no longer works; or (b) the link works again, and
    the phone has no welcome back for that order (both at once would hold the items twice). Nothing was changed.

## Vercel free plan (Vercel check, Nov 27, 2026)

21. **Preview builds on every merge.** Each merge to the live branch also builds the preview branch, even when both
    hold the same code, so every merge uses 2 of the 100 free deployments a day (128 used in the 24 hours to
    06:55 ET; many merges were refused as "rate limited"). Suggestion: update the preview branch only when it holds
    something the live site doesn't (website wording waiting for your OK), instead of on every merge. That halves the
    count but changes your "keep preview in sync" rule, so it waits for you.
22. **Database changes before the build check.** Every build updates the database first and checks the code second, so
    a build that fails can already have changed the live database (preview builds too, while previews share the live
    database: item 13). Safe as long as changes only add things, which the rules ask. Moving the database step after
    the code check is possible but needs care (some pages read the database while building). Look into it?


## Ocean balls on the second day (Abraham, Nov 29, 2026, 12:51 AM ET; main phone session)

29. **ANSWERED (Abraham, Nov 29, 2026, 3:48 PM; built: `src/lib/second-day.ts` OCEAN_SECOND_DAY_LIVE = true, the second day is charged and said; deep check Nov 30 11:58 B32).** ~~The ocean balls menu on the phone says the one-day price.~~ The approved lines are "To add 200 balls for $10, press
    1." (and $15 for 500, $20 for 700). On a booking with the second day at 50% off, the caller now pays one and a half
    times that ($15, $22.50, $30), and the total read back at checkout already includes it. Proposed, for your OK (the
    same words, the one-and-a-half-day amount, only on such a booking): "To add 200 balls for $15, press 1." "To add 500
    balls for $22.50, press 2." "To add 700 balls for $30, press 3." Nothing is spoken differently until you approve.
    **ANSWERED (Dec 3, 2026 check): the ocean balls second day is live** (it was held on every channel until the words were approved) (they are charged one day, as
    before and as the menu says; one switch turns it on with the words). The rest of the rule is ready and tested.
30. **Thursday to Sunday: which date the second-day lines show.** Each item's "Second day (50% off)" line needs a date.
    Today it shows the Sunday (Thursday is the first day; Friday and Shabbes are not rental days). Is that right?
    Also: a Friday plus Mutze Shabbes booking's second day is the Shabbes, and a closed-day booking's is the Yom Tov.
    Until you decide, those lines show no date at all, only "Second day (50% off)" (a Shabbes or Yom Tov date is never
    printed on a receipt, pay page, invoice or order page).
31. **Two full days on Chanukah and Chol Hamoed (a closed day booked as 2 days):** the ocean balls are still charged one
    day there (the rule you gave is for the second day at 50% off). Should they be charged the second day in full too?
32. **Yom Tov and the payment link (Nov 29, 2026, 12:09 AM):** a link refused for Shabbes reopens at Shabbes end for one
    hour. On Yom Tov the link keeps today's rule (closed until the phone reopens). Do you want the same one-hour reopen
    after Yom Tov?
33. **Friday to Sunday on regular weeks (approved Nov 29, 1:02 AM): what exactly is included?** Today on a regular week a
    Friday booking is already picked up on Sunday (the next open day) for the one-day price. On Chanukah and Chol Hamoed
    a Friday booking is picked up Saturday night, and the 1.5x choice keeps it for Mutze Shabbes with pickup Sunday at
    9:00 AM (box 150 / box 149). For regular weeks, which one do you mean?
    (a) 1.5x = the caller also uses it on Sunday, and it is picked up Monday; a plain Friday booking stays as today
        (picked up Sunday, one-day price).
    (b) The same as Chanukah: a plain Friday booking is picked up Saturday night (one day), and 1.5x keeps it for Mutze
        Shabbes with pickup Sunday at 9:00 AM.
    Box 150 and box 149 would be used as they are (their words fit both weeks for (b); for (a) box 149 says "Friday and
    Mutze Shabbes", so new words would be needed and posted first). Nothing is built until you answer.
34. **A 13th jumping balloon on the phone (S22):** each balloon key plays three fixed recordings (its name, its number,
    its key), so a balloon added in Catalog beyond the 12 on the phone menu needs new menu lines (your words, then
    recordings) before callers can pick it. Until then staff and the website can book it, and Catalog says "Not on the
    phone" with the reason. Do you want such balloons on the phone menu, and with which words?
35. **Delivery prices changed in Admin and the phone's key 7 line.** The website's delivery charges list now follows
    Admin > Delivery settings (same words, the new numbers). The phone's "Delivery charges" line (key 7) is a recording
    with today's prices in it, so after a price change it says the old prices until it is re-recorded (or switched to
    the computer voice, which can say the new numbers). Which do you want after a price change?
36. **Two sets of laser guns read out as "2 6 Laser Guns" (P36).** When a caller books two of the "6 Laser Guns" item,
    the cart and the readback say the count and then the item name, so it sounds like "2 6 Laser Guns". Proposed, for
    your OK: "2 sets of 6 laser guns" (and "1 set of 6 laser guns" for one). Nothing is spoken differently until you
    approve.
37. **Line 7 wording (disconnect goodbye):** the approved line reads "We look forward serving you again." It may be
    missing "to" ("We look forward to serving you again."). Change it? (The recording would need to change too.)
38. **A Shabbes in Chanukah booked from the Friday (e.g. Shabbes Dec 25, 2027):** today the phone offers Friday to Sunday
    at one and a half days (the Friday plus Mutze Shabbes rule, $247.50 for a $165 item), not two full Chanukah days. Is
    that right, or should a Shabbes in Chanukah be two full days like the other Chanukah closed days?

## From the Nov 29 deep checks (main phone session, 2:45 PM ET): phone and payment questions only you can answer

39. **ANSWERED (Abraham, Nov 29, 2026, 10:25 PM ET: pay_link_sent's new exact words with the hold's minutes, and the 10:17 PM recording rule; built, phone work board item 22; deep check Nov 30 11:58 B32).** ~~The payment link line says "within the next ten minutes" (U38).~~ The spoken line after the link is sent always says
    ten minutes, but Admin lets you set the phone link hold anywhere from 1 to 240 minutes (the text message uses the
    real minutes). Keep "ten minutes" (and keep the hold at 10), or say the real minutes (new words, needs your OK and a
    new recording)?
40. **ANSWERED (decision 29, Nov 29, 2026, 3:48 PM, f4bf868a, and the "for" / "for only" price pieces, Nov 29, 10:19 / 10:24 PM ET; built, phone work board item 21; deep check Nov 30 11:58 B32).** ~~The laser tag "second set / third set for $X" offer on a two-day booking (U39).~~ The phone says the one-day price
    for the extra set, but on a booking of more than one day the set is charged for every day, so the caller pays more
    than the price spoken (same kind of question as decision 29 for the ocean balls). Offer it with the full price for
    the days (new words), charge the spoken one-day price, or don't offer it on longer bookings?
41. **ANSWERED (Abraham, Nov 29, 2026, 10:26 PM ET: reopen on the next working day; built, phone work board item 23; the notice words still wait; deep check Nov 30 11:58 B32).** ~~Yom Tov that runs straight into Shabbes (U24).~~ A payment link opened on the Yom Tov days (Thursday or Friday)
    shows the Yom Tov notice (no reopen hour, the items are not held); opened on Shabbes itself it shows your Shabbes
    words and reopens for one hour after Shabbes. Should the whole Yom Tov + Shabbes stretch use the Shabbes rule (reopen
    one hour after it ends), or the Yom Tov rule? Ties to decision 32.
42. **Owner and staff emails on Shabbes and Yom Tov (U25 / T28).** Texts to staff already wait until after Shabbes. These
    emails still go out on Shabbes: missed-call and incoming-text emails, the daily failed-texts report, job-failure
    emails. The "card payment not confirmed" email is dropped on Shabbes (the staff text waits instead). Which of these
    should wait until after Shabbes / Yom Tov, and should the "card payment not confirmed" email wait instead of being
    dropped?
43. **ANSWERED (Abraham, Nov 29, 2026, 10:29 PM ET: staff screens use the same rule, Rabbeinu Tam + 150 rounded to 5; built, phone work board items 24 and 28; deep check Nov 30 11:58 B32).** ~~Staff Mutze Shabbes delivery time (U23).~~ The staff screen's Motzei Shabbes delivery time counts from nightfall
    (tzeis, e.g. 7:42 PM on Dec 5, 2026), but the phone, the payment link and Motzei Shabbes pickups use Rabbeinu Tam
    (8:09 PM that night). Should the staff delivery time also use Rabbeinu Tam?
44. **ANSWERED (Abraham, Nov 30, 2026, 10:44 PM ET, decision 13): it counts as a message, no missed-call alert. Built by claude/jolly-newton-nrwhrb (V23 undone; test deep-check-1129-v6-missed-line).** ~~A delivery-instructions recording counts as a kept message (V23).~~ When a caller records delivery directions
    (Box 34) and the call later ends unanswered, no missed-call alert goes out, because the recording counts as a
    message. Should a recorded delivery note still count as a message (no alert), or should the missed-call alert go out
    as well?
45. **ANSWERED (Abraham, Nov 29, 2026, 10:14 PM): YES, built by the main session (shared "Bye for now!" after "Thank you for calling Hup Up Attractions"; test decision-45-tech-error-bye).** ~~The technical-error goodbye (V39-9).~~ The line played after a technical error ends without the shared "Bye for
    now!" recording. Should it end with the shared "Bye for now!" like every other goodbye (new words for that line), or
    stay as it is?
46. **Check by hand: Chanukah 2026 bookings already saved for Friday to Sunday (Dec 4 or Dec 11).** Bookings made before
    decision 38 keep their one-and-a-half-day price (V39-5). Please look in Admin for any such booking and confirm its
    price is what you want.
47. **ANSWERED (Abraham, Nov 29, 2026, 10:21 PM): "Everything should be calculated as a second full day (2 full day prices)." Built by the main session (offers.ts; test decision-47-two-full-days).** ~~Ocean balls on a two-full-day closed-day booking (V40-1).~~ On a Chanukah or Chol Hamoed closed-day booking priced
    as two full days, the second day counts the rentals only, so ocean balls are charged for one day. On a one-and-a-half
    day booking (for example Friday plus Mutze Shabbes) the ocean balls now charge their second day too. The price the
    phone says always matches the cart. Should ocean balls also be charged a second day on two-full-day bookings?
48. **The safety check for sensitive switches can itself be switched off (V35).** The check that stops a device left
    signed in from changing sensitive settings can be turned off from All settings, with no code change. Keep it
    switchable, or lock it so only a code change can turn it off?
49. **More dates for decision 41 (V36).** A payment link follows the rule of the day it is opened. When Yom Tov's last
    day is Shabbes, or Yom Kippur falls on Shabbes, the link shows the Yom Tov notice and gives no hour after Shabbes.
    Next cases: Shavuos June 11-12, 2027 and Yom Kippur September 30, 2028. The times are right in every case; this
    only asks whether those dates should also get the one hour after Shabbes.
50. **ANSWERED (decision 14, Abraham, Nov 29, 2026, 10:47 PM ET: flagged to the Owner, the hold stays; built, phone work board item 29; deep check Nov 30 11:58 B32).** ~~A Sola card page opened before Shabbes can still be paid after the cut-off (V37, same as U31).~~ Sola's own card
    page has no expiry time, and Sola's payment notice carries no Shabbes check, so a customer who opened it before
    candle lighting can still pay during Shabbes. Accept this, or should such a payment be recorded but flagged for
    the Owner?
51. **JOIN after STOP, and the text policy (V3, V38).** After a customer replies STOP, Twilio blocks every text to that
    number until they reply START. So a later JOIN can't get its confirmation text, and the system then turns the JOIN
    sign-up back off. Also, the text policy page never describes JOIN, and the sign-up confirmation goes out at most once
    per number (a rejoin after STOP gets none). How should JOIN after STOP work (the Twilio Console JOIN keyword choice
    is still open), and should the policy page describe JOIN?

52. **Words for the billing address on the payment page (/pay).** You approved one box: "Billing address is the same
    as the delivery address". When it is unchecked, the customer types the billing address, but there are no approved
    words yet for those fields or for the line shown when the address is incomplete. Please give the words, or choose
    option b: (a) our page asks, with your words for the labels (for example "Billing street", "City", "State", "ZIP")
    and for the error line; (b) when the box is unchecked, nothing is sent and Sola's own card page asks for the billing
    address, so no new words are needed on our page.
53. **The billing box on the live payment link (05:58 check of the /pay box).** The box "Billing address is the same as
    the delivery address" is on the review-and-pay page, but that page shows only once the Terms and Conditions are
    live (they are still marked draft). Until then a customer's link goes straight to Sola's card page, with the
    delivery address already filled in as the billing address (they can change it there). Choose: (a) leave it like that
    until the Terms go live; (b) show your box before Sola's page now (your words only, no new text); or (c) send no
    billing address on that straight path, so Sola's page asks for it.

## From the Nov 30, 12:00 AM deep check (docs/audit/2026-11-30-0000-deep-check.md)

54. **Website text sign-up when no YES text goes out (W8).** When someone who is already on the promo list (for
    example after texting JOIN) signs up again on the website, or a "reply YES" question for order texts is still
    waiting, no text is sent, but the page still says "Almost done! Check your phone and reply YES to our text to
    confirm." Please give the words for these two cases (for example "You're already signed up for our text alerts."
    and "Please answer the text we already sent you first."), or say to keep the page as it is.
55. **Laser tag third set at half price on Chanukah and Chol Hamoed (W22).** The third set of laser guns is still half
    price in those weeks, also on bookings priced as two full days (a Chanukah Friday to Sunday with three sets of 6
    guns costs $550, not $660). That goes against "no promos, discounts or offers those weeks" and decision 47 ("never
    the 50% rate"). Should the half price be off in Chanukah and Chol Hamoed weeks? The price the phone says always
    matches the price charged.
56. **0.3 second pause before the shared "Bye for now!" (W23).** In the technical-error goodbye and the hold-release
    goodbye (Box 30), "Thank you for calling Hup Up Attractions" is followed straight away by the shared "Bye for now!"
    recording, with no 0.3 second pause. Every line whose own words end in "Bye for now!" has the pause. Add the pause
    in these two goodbyes too?
57. **Friday plus Mutze Shabbes set to 2 days on the Offers page (W14).** The price now follows decision 47 (every item
    two full prices). But the booking's note still says "one and a half days", the pay page calls the extra day
    "Second day (50% off)", and Box 149 says "one and a half days". The setting is 1.5 today, so nothing shows now.
    If you ever set it to 2, which words should these use?
58. **Check by hand, with decision 46 (W24):** Chanukah two-day bookings saved between decision 38 and decision 47
    (Nov 29, about 3:18 PM to 10:35 PM ET) were priced with ocean balls for one day. When their total is next
    refreshed, the ocean balls add a second day, so a paid booking would show a balance due. Please check the Dec 4 and
    Dec 11 bookings that have ocean balls.

## From the Nov 30, 3:00 AM deep check (docs/audit/2026-11-30-0300-deep-check.md)

54 is now answered for the homepage with your own approved lines (Z4): after signing up, the homepage shows "Thank you,
you are now signed up." and "A confirmation text is on its way. You may reply STOP at any time to unsubscribe.", or
"This phone number is already signed up for our text offers." when the number is already on the list.

59. **Website promo box, JOIN line and SMS Terms still say "signed up only when you reply YES" (Z3).** Since decision
    17 (website), your Nov 29 12:13 AM rule (JOIN) and U26 (START), a number is signed up at once. But the promo box
    the customer ticks still says "Text me a confirmation to join ... I am signed up only when I reply YES to that
    confirmation text within 24 hours." (and that sentence is saved as the customer's consent record), the line under
    the /text-alerts form says "You are signed up only when you reply YES to that text within 24 hours.", and /sms-terms
    says the website box and START sign up "when you reply YES". Please give the new words for the box, the JOIN line
    and the SMS Terms paragraph (then the consent version is updated). Until then the saved consent text does not
    match what happens.
60. **Payment link "restarts with 5 minutes" (Z9).** Today every press of "Continue to Secure Payment" (and, while the
    Terms are draft, every time the link is opened) restarts the hold at 5 minutes, so reloading every 4 minutes keeps
    the items held without end. Should the 5-minute restart happen once per link (then only "add 3 minutes", up to
    2 times, and a decline's 5 minutes extend it), or every time?
61. **Offers page "Mutze Shabbes alone, days charged" (Z17).** The setting is saved but no price uses it (the Mutze
    Shabbes price setting, percent or minus, sets the price). Remove it from the Offers page, or make it change the
    price?
62. **A customer discount on an unpaid booking (Z34).** When an unpaid booking is repriced after the discount's last
    day (for example staff change the address), the discount drops and the next link charges more than the phone said.
    Should the discount count by the day the booking was made?
63. **Text auto-replies while "Customer texts to test numbers only" is on.** Auto-replies are blocked then (the catalog
    a customer asks for is not). Should auto-replies go out like the catalog?
64. **Mutze Shabbes price over 100% (Chanukah).** Today it applies to the rentals only (a balloon twice, ocean balls
    once). Decision 47 says every item twice on a two-full-day booking. Should the Mutze Shabbes price apply to every
    item?
65. **Free-delivery promo on Chanukah and Chol Hamoed days.** The promo switch (off today) would give free delivery on
    those days too. Is free delivery a "promo" under "no promos, discounts or offers those weeks"?

## From the Admin session, Nov 30 (capitals style guide, rule 7)

74. **Invoice badges "PAID" / "UNPAID".** Your invoice design (Nov 29, 12:23-12:56 AM)
  asked for a green PAID and a red UNPAID badge next to the title. The capitals style guide (Nov 30, 12:51 AM) says never
  ALL-CAPS on an invoice, and the title itself now shows "Invoice" (the uppercase styling was removed). Should the badges
  read "Paid" / "Unpaid" (only the capitals change), or stay "PAID" / "UNPAID"? Kept as they are until you say. You can
  also change them yourself on Settings > Wording, Invoices and quotes ("Badge: paid", "Badge: not paid").

## Decisions 66-98, from the Nov 30 deep checks (added Dec 1, 2026 by the 9:00 PM deep check, E19)

These were only in the audit files; each line says where it is explained in full. Number 72 was never used. Some
repeat an earlier question (noted), so one answer can close both.

From `docs/audit/2026-11-30-0600-deep-check.md`:
66. (A2) Words for the Mutze Shabbos delivery time in the customer receipt or text.
67. (A13) Should a "payment received" text or email that a background check finds wait until after Shabbos / Yom Tov?
    (same question as 94)
68. (A11) Should the order-texts confirmation go only the first time a number ever signs up?
69. (A19) Which price recording plays at full price ("for" or "for only")?
70. (A29) Customer service hours on Tisha B'Av and Purim nights (those days start the evening before).
71. (A15) Should the address re-check still email the Owner a "zone problem" that changes no charge?
73. (A27, again D14) The Cloudflare scheduler file says every 3 hours (your Nov 26 choice); each build sets every
    5 minutes. Keep every 3 hours in the file, or change the file to every 5 minutes?

From `docs/audit/2026-11-30-1158-deep-check.md`:
75. (B8) Words for the sign-up page when no text is actually sent (overlaps 54).
76. (B9) Should bank interest and owner money count as tax-exempt sales (accountant rule)?
77. (B16) Words for the catalog email step ("start pressing keys" while only 9 works).
78. (B19) Invoice tagline "The Rental For All Your Occasions": change only the capitals?
79. (B24) Does the seasonal-confirm Off switch also stop the website confirmation text?
80. (B25) Lock the chart of accounts and opening cash after the accountant approves them?
81. (B33 notes) CLAUDE.md fixes (key 8 wording, the preview branch no longer builds). CLAUDE.md is your file.
82. (B11) Which goodbye line plays on unpaid payment exits (today they hang up in silence)?
83. (B23) A customer error line for database errors in the sign-up and catalog forms.
84. (B34) Can a Mutze Shabbos cart saved at Friday's cut-off be finished after Shabbos?
85. (B36 / B37) Does a two-day booking keep the 4th-Sunday offer or the customer discount?
86. (B38) A closed-day booking charged 1.5 days when the pickup matches the day-before booking.
87. (B39) Is a dollar customer discount per booking or per day?
88. (B44, and D17) Does a refund reopen Admin's balance due, and should /paid show the amount paid less refunds?

From `docs/audit/2026-11-30-1500-deep-check.md`:
89. (C25) Words for the catalog final choice when the link went by email.
90. (C26) Should staff-typed messages and emails wait during Shabbos?
91. (C27) Invoice total labels in Title Case?
92. (C8) Keep trusting SRS return addresses for the info@ catalog sender check?

From `docs/audit/2026-11-30-1758-deep-check.md`:
93. (D5) Does the pay link's 5-minute hold restart once per link or every time it is opened? (same question as 60)
94. (D6) Should payment receipts wait until after Shabbos / Yom Tov? (same question as 67)
95. (D25) CLAUDE.md still says switching the public email to info@ waits for your OK, but it was switched on Nov 10
    ("Change it every place"). Update CLAUDE.md (your file)?
96. (D15) The second / third laser set lines for guns-only sets: keep them (and show them as used in Admin), or give
    guns-only sets the key 9 offer too?

From `docs/audit/2026-11-30-2100-deep-check.md`:
97. (E13) When a caller picks an ocean balls set that someone took a moment ago, which line plays? Today "Sorry,
    something went wrong. Let us head back to the main menu." plays and the caller goes back to the cart. The approved
    `just_booked` line ("someone just grabbed the last {item}") is used for gun packs.
98. (E18) Google's business hours leave out Friday (it closes at Chatzos, which changes every week). Show Friday with a
    fixed closing time (for example the earliest Chatzos of the year), or keep Friday out?
