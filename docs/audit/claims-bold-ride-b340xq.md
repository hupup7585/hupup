# Items claimed by claude/bold-ride-b340xq

| Item | List | Status |
|---|---|---|
| P8 (M12 half): a pending Stripe refund that later fails stays counted as refunded | 09:00 deep check | withdrawn: already fixed on claude/optimistic-lovelace-ss2ioj (f9890e6) |
| M59 (0075 column) | 06:00 deep check | withdrawn: my 0105 reverted (ff5afd4); keep focused-galileo's or funny-noether's 0105 (17:56 list S4) |
| N1 / S3 (same-day test clock) | 11:58 / 17:56 lists | withdrawn: my fix reverted (069754c); fixed on happy-dirac (49013b5) and happy-heisenberg (9eee70d) |
| M36 (website footer year only) | 06:00 deep check | fixed here (4dd7cc5); no other branch changes the footer |
| S12: invoice from a Thursday-to-Sunday, Mutze Shabbes or closed-day booking fails ("Discount and tax can't be negative") | 17:56 deep check | FIXED on claude/bold-ride-b340xq: the extra charge is its own invoice line named by the order's offer note; test s12-invoice-extra-charge (fails before, passes after). Decision for Abraham: that line's label |
| S25: Stripe refund race (refund.created before Admin saves the refund id) | 17:56 deep check | FIXED on claude/bold-ride-b340xq: the notice finishes Admin's waiting row (no second row, none left "sending"), and a waiting row is finished once only; test s25-stripe-refund-race (fails before, passes after) |
