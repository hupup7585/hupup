# Items claimed by claude/bold-ride-b340xq

| Item | List | Status |
|---|---|---|
| P8 (M12 half): a pending Stripe refund that later fails stays counted as refunded | 09:00 deep check | withdrawn: already fixed on claude/optimistic-lovelace-ss2ioj (f9890e6) |
| M59 (0075 column) | 06:00 deep check | withdrawn: my 0105 reverted (ff5afd4); keep focused-galileo's or funny-noether's 0105 (17:56 list S4) |
| N1 / S3 (same-day test clock) | 11:58 / 17:56 lists | withdrawn: my fix reverted (069754c); fixed on happy-dirac (49013b5) and happy-heisenberg (9eee70d) |
| M36 (website footer year only) | 06:00 deep check | fixed here (4dd7cc5); no other branch changes the footer |
| S12: invoice from a Thursday-to-Sunday, Mutze Shabbes or closed-day booking fails | 17:56 deep check | withdrawn: my fix reverted; claude/charming-curie-lcdclj fixed it first (e122518, the extra shown as "Rentals" like the pay page) |
| S25: Stripe refund race (refund.created before Admin saves the refund id) | 17:56 deep check | FIXED on two branches, complementary, keep both at merge: claude/charming-curie-lcdclj 8edfac1 (stripe-ops.ts: the notice takes over Admin's waiting row) and this branch 4252161 (refunds.ts: the same takeover inside applyRefund, plus a waiting row is finished once only, so Admin's save and the notice at the same moment count it once). Different files: no merge conflict. |
| S22: balloon under a new name can't be booked by phone | 17:56 deep check | not taken: phone files of the main phone session, parked for the Admin-editable plan |
| S42: noindex pages inherit the home page description (/unsubscribe, /invoice, /pay, mockups) | 17:56 deep check | FIXED on claude/bold-ride-b340xq: /unsubscribe, /invoice, /pay, the mockups and the 404 page carry no description (description: null, no new words); indexed pages unchanged; test s42-noindex-no-description. The mockups being reachable on the live site (and their missing H1) stays a decision |
| M59 / S4 note | 17:56 deep check | correction: the first version of 0075 (7290dc9) already had caller_phone and sola_seen; only unclear_refs was added later (6418e76). So the 0105 now on live (funny-noether, unclear_refs only) covers the whole risk; this branch's 0105 stays reverted. |
| R5: a multi-day resume books a day's whole earlier money again in Bookkeeping | 18:00 re-check | FIXED on claude/bold-ride-b340xq: each day gets only what this payment put there (paid amount less money booked under other payments), so earlier money is never booked again, and the day that never got its share gets it; only markGroupPaid changed (not markPaid); test r5-resume-books-once (fails before: $200 booked, passes after: $150) |
| B4: M18 race, a staff member's press 2 a moment after another's press 1 (and the lost write of the shared call data) | 18:00 re-check | CLAIMED by website session (claude/bold-ride-b340xq), phone-only priority: only flow.ts whisper-accept and the rejected check in operator-done |
