# Open decisions for Abraham: website

Website session (`claude/bold-ride-b340xq`). Updated Nov 30, 2026. Nothing that needs new customer words shows on the
live site until Abraham approves it word for word.

## Decided (built; live with the next merge)

| # | What | Decision |
|---|---|---|
| W1 | Error page | Abraham, Nov 29, 2026, 4:22 PM ET, word for word: heading "We Apologize, This Page Is Temporarily Unavailable." (Title Case, 4:21 PM rule), line "Please try again in a few minutes. For reservations or any questions, please call us at (845) 777-7585. Our friendly customer service representatives will assist you with all your needs." (the number a tap-to-call link), button "Back to Homepage" (approved exact, Nov 30, 12:52 AM). Same on every error and missing page. |
| W2 | Payment link (/pay) on Shabbos and Yom Tov | Nov 30, 2026, 12:35-12:36 AM ET: the website has no checkout; the payment link closes for Yom Tov the same as Shabbos (from the cut-off before shkiah until zman Rabbeinu Tam, Monroe NY), closed through back-to-back days, reopening by his Yom Tov rule (next working day / first day of Chol Hamoed, the Admin session's item 23). Tests on Pesach 2027. The Yom Tov notice words still wait (decision 32 on the board). |
| W3 | The blessing on the closed pay page | Nov 30, 12:39 and 12:42 AM: "A Good Shabbos!" / "A Good Yom Tov!" as a centered, bold heading under the closed notice. |
| W4 | Written "Shabbos" | Nov 30, 12:42 AM: everything written says "Shabbos"; "Shabbes" only in phone recordings and spoken text. Done for the website, /pay and /paid; the Admin and main sessions' written places are on the board (item 9). |
| W5 | Already signed up (D18) | Nov 29, 2:55 PM: "This phone number is already signed up for our text offers." and no text. |
| W6 | Website sign-up without YES (decision 17) | Nov 29, 10:53 and 10:58 PM: website sign-ups only, enrolled at once with his confirmation text (four parts, blank lines between, no period after the link); 5 promo texts a year. The page after signing up (Nov 30, 12:29 AM): "Thank you, you are now signed up." / "A confirmation text is on its way. You may reply STOP at any time to unsubscribe." (text updates page and the home page Stay Informed box). |
| W7 | /paid shows the order | Nov 30, 12:44 AM: "Thank you, your payment was received and your order is confirmed." over the order, only when the Sola payment is recorded and the return is signed; else the order without it, checking for 1 minute. |
| W8 | Sample pages | Nov 30, 12:46 AM: behind the Owner sign-in at /admin/mockups; not found for anyone else; noindex. |
| W9 | Capitals | Nov 30, 12:50-12:52 AM: `docs/style-guide-capitals.md` and its automated check. |

- **B8 (deep check Nov 30 11:58; it listed it as decision 75)**: built with approved words only, so no new words are
  needed: after signing up, "A confirmation text is on its way. You may reply STOP at any time to unsubscribe." shows
  only when a text really went out (or waits for quiet hours or Shabbos). When none goes out (a repeat sign-up, a
  number signing up for promotions again after STOP, a refused or failed send) the page shows only "Thank you, you are
  now signed up." Abraham may still give a different line for that case (decision 75).

## Open (waiting for Abraham)

| # | What | Where it stands |
|---|---|---|
| O1 | Decision 17: the promotions checkbox on the sign-up page ("... I am signed up only when I reply YES to that confirmation text within 24 hours ...") and the SMS Terms "How to Join Promotional Texts" line still describe the YES step | Unchanged (A2P opt-in words); they need his new words before decision 17 goes live. |
| O2 | Terms headings in ALL CAPS ("TERMS AND CONDITIONS", "HUP UP ATTRACTIONS INC.", "A. ACCEPTANCE OF TERMS" ... "E. MODIFICATIONS TO TERMS") | Kept (capitals guide rule 7): stored word for word with every accepted Terms version; changing them needs a new Terms version. |
| O3 | Section break (logo mock-up item 4) | Previews at /admin/mockups/section-break (every spot, numbered 1-9) and /admin/mockups/section-break-pick (recommended: Break 2, between Our Rentals and Why Choose Hup Up Attractions). |
| O4 | ALL-CAPS switch codes staff type to confirm ("TURN ON CALL RECORDING" ...) | Kept (capitals guide rule 7). |

### O1 in detail: every place the website still says "reply YES" (checked Nov 30, 2026, 2:50 PM ET)

Since decision 17 a website sign-up is enrolled at once, and since Nov 27 texting JOIN is too (`src/lib/catalog-join.ts`).
The phone key, staff sign-ups and START still use the YES step, so those lines stay. Three website texts are now
wrong, and only Abraham's words can replace them:

| # | Where | Words today | Why it is wrong now |
|---|-------|-------------|---------------------|
| 1 | Promotions checkbox (home page Stay Informed and /text-alerts), `src/lib/sms-terms-v2.ts:27` | "... I am signed up only when I reply YES to that confirmation text within 24 hours. ..." | The box signs up at once (decision 17). |
| 2 | Line under the boxes on /text-alerts, `src/app/text-alerts/SignUpForm.tsx:103` | "You can also text JOIN to (845) 415-7585 to request a confirmation text. You are signed up only when you reply YES to that text within 24 hours." | JOIN signs up at once, and the SMS Terms already say so (new finding: the two pages disagree). |
| 3 | SMS Terms, How to Join, `src/app/sms-terms/SmsTermsV3.tsx:19` | "... You may also request our confirmation text by checking the promotional box on our website, pressing a key on our phone line, asking our team, or texting START ... You are then enrolled when you reply YES ..." | Still right for the phone key, staff and START; not for the website box. |

Nothing was changed: these are customer words. Line 1 is also the stored consent wording, so each sign-up after the
change records the new version (as with the Terms).
