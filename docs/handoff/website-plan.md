# Admin handoff: the website part (website session, Nov 27, 2026)

The Admin-editable handoff (Phases 1-4 on Nov 26: phone baseline, All settings with drafts and publish, phone timing,
screens and recordings, offers) did not have a written website part in the repo. This is the website part, worked
out from the phases already built so it uses the same tools (All settings, drafts, "I approve these exact words",
history, undo). **Abraham or Hark: if the handoff document has its own website section, it replaces this plan.**

Rules for every phase: nothing on the website changes until the Owner changes it in Admin; the defaults are exactly
today's words and settings; every Admin item has a plain-English explanation; customer words publish only with
"I approve these exact words"; free options only; Shabbes/Yom Tov rules and approved texts stay as written.

| Phase | What | Status |
|---|---|---|
| W1 | Baseline: what every public page shows today (rendered pages in `website-baseline.json` by `scripts/website-baseline.mjs`; every website text and page title/description in `tests/baseline/website-baseline.test.ts`). Every page has one H1. | Done |
| W2 | Website words in Admin: 15 home page texts (slogan, line under it, Why Choose list, the three steps, delivery lines, yellow call band, hours box) in All settings, group "Website: home page", as customer words: draft, publish only with "I approve these exact words", history, undo. Defaults = today's words; the rendered pages match the W1 baseline. The catalog line (it holds the email link) stays in code for now. | Done |
| W3 | Search listing in Admin: the title and description of 5 public pages (home, privacy, terms, text message terms, text updates) in All settings, group "Website: search listing", as customer words; checks: business name in every title, each title unique, 10-75 / 50-300 characters, plain one-line words. Starting values are today's; the rendered pages match the W1 baseline. | Done |
| W4 | Website switches in Admin (group "Website: switches"): the home page catalog card on/off (on) and the most catalog sends from one internet address in 24 hours (10), with explanations; the feature switch list links the card's switch. Off: the card goes and the approved email line stays; neither box sends. | Done |
| W5 | Website preview in Admin (Settings > Website preview, Owner only): the home page words section by section, each page's Google listing and the website switches, live beside how they will be once the open drafts are published, with every website setting and a Change link to All settings. Read only: nothing saved, published or public. | Done |
| W6 | More website words in Admin (Nov 30, 2026): the text updates page heading and intro (group "Website: text updates page", beside the two lines after signing up) and the home page Stay Informed label, title and intro (group "Website: home page"), customer words with explanations; starting values are today's words exactly. The opt-in (consent) words and the "up to 5 promo texts a year" line stay in code (the A2P opt-in record). | Done |
| W7 | Home page section titles in Admin (Nov 30, 2026): the six section titles (Our Rentals, Why Choose Hup Up Attractions, How It Works, Service Area, Our Hours, Contact Us), the five small labels above them and the hero sticker "Reservations by Phone" (group "Website: home page"), customer words with explanations, starting as today's words; always shown in Title Case; the top menu keeps its own words. | Done |
| W8 | Catalog card words in Admin (Nov 30, 2026): the two buttons, the two light grey box hints and the seven messages a visitor can see (sent, already sent today, not valid, could not send) in group "Website: catalog card", customer words with explanations, starting as today's words; the consent line and the fine print stay in code (the opt-in record). | Done |
| W9 | Labels and footer headings in Admin (Nov 30, 2026): "Call to Book" in the hero card, "Customer Service" in Our Hours, the five Contact Us labels (group "Website: home page") and the three footer headings (group "Website: footer"), customer words with explanations, starting as today's words, always in Title Case; the error page's footer (no database) shows the starting words. | Done |

Not planned without Abraham's OK: the legal pages (Terms, Privacy, SMS Terms) stay in code because their words are
carrier and legal records; the rental categories already come from Admin Catalog.
