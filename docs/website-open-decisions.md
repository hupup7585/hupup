# Open decisions for Abraham: website

Website session (Nov 27, 2026). Items built and tested but waiting for Abraham's OK on exact customer-facing
wording. Nothing below shows on the live site until he approves it word for word.

| # | What | Draft wording (exact) | Where it shows now |
|---|---|---|---|
| W1 | Error page when a website page breaks while loading | DECIDED by Abraham, Nov 27, 2026 (item 7): "We apologize, this page is temporarily unavailable. Please try again in a few minutes. For immediate assistance, please call us at (845) 777-7585." with one button "Back to homepage", the site header and footer. | Live everywhere (error.tsx, global-error.tsx, not-found.tsx; `src/lib/error-page-copy.ts`) |
| W2 | Website checkout closed from shkiah on Friday until Rabbeinu Tam (DECIDED Nov 28, 2026, 11:05 PM). **To confirm: Yom Tov** gets the same rule (from shkiah on Erev Yom Tov until Rabbeinu Tam on the last day; a Yom Tov next to Shabbes is one window). Built that way. | Proposed closed-checkout words (not shown until approved): "Our website checkout is closed for Shabbes. You can pay after Shabbes ends, from {time} on Saturday night." and for Yom Tov: "Our website checkout is closed for Yom Tov. You can pay after Yom Tov ends, from {time}." | Until approved, the existing notice shows: "Payments are closed at this time." |
| W3 | The website's only checkout is the review-and-pay page that payment links open, and the payment link rule (15 minutes before candle lighting until the phone reopens) already covers the whole shkiah-to-Rabbeinu-Tam window. So today the decision changes nothing customers see; it stays in force if the link rule's minutes are changed in Admin. Say if the payment links should instead open again earlier (for example between candle lighting and shkiah), which would need a change to the link rule. | | |
