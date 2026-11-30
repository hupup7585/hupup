# Capitals style guide (Abraham, Nov 30, 2026, 12:50 and 12:51 AM ET, final)

Follow this on every website page, the pay page and /paid, every Admin screen, every email, text message and invoice,
now and in the future. The goal: look like the most professional websites possible.

## 1. Title Case for headings and labels

Headings, page titles, browser-tab titles, buttons, menu and nav labels, card titles, table column headers and form
field labels use **Title Case**: capitalize every word except these short words, which stay lowercase unless they are
the first or last word:

a, an, the, and, but, or, nor, for, so, yet, as, at, by, in, of, off, on, per, to, up, via, with

Examples: "Fun with Hup Up", "Review and Pay", "Back to Homepage", "Bringing Something Special to Every Occasion".

## 2. Sentence case for sentences

Full sentences, paragraphs, help text, error messages, notices, confirmation lines and Admin explanations use
**sentence case** (the first word and proper names only). Example: "Thank you, your payment was received and your
order is confirmed."

## 3. Never ALL-CAPS

Never store or show ALL-CAPS text. If a design wants an all-caps look, store Title Case text and do not use CSS
`text-transform: uppercase` (or the `uppercase` class) either; existing uppercase styling has been removed.

## 4. Exceptions that keep their exact spelling

- The brand: "Hup Up Attractions" and "Hup Up Attractions Inc."
- SMS keywords stay ALL CAPS: STOP, HELP, START, UNSTOP, JOIN, NO PROMO (and the carrier opt-out keywords in the SMS
  Terms: UNSUBSCRIBE, CANCEL, END, QUIT, OPT OUT, WRONG NUMBER).
- Abbreviations stay as written: SMS, FAQ, NY, AM, PM, ID, PDF, URL, ZIP, USA (also JPG, PNG, GIF, HTTP, PIN, CSV).
- Email and web addresses in lowercase: info@hupupattractions.com, hupupattractions.com.
- Phone numbers as written.
- Product names exactly as in the Admin catalog.
- Jewish terms in written text: "Shabbos", "Yom Tov", "Mutze Shabbos", "Chol Hamoed", "Chanukah", "Erev Yom Tov"
  (capital first letters). "Shabbes" is used only in phone recordings and spoken prompt text, never on screen
  (`writtenShabbos()` in `src/lib/written-shabbos.ts` writes out shared words the phone also speaks).

## 5. Change ONLY capitals

Never change a word, a comma, a period or an exclamation mark. Abraham-approved wording stays word for word.

## 6. Colons and hyphens

A word after a colon in a heading is capitalized ("Step 1: Read to the Customer"). Hyphenated words in headings
capitalize both parts ("Two-Day Rental"), except the short words of rule 1 ("Staff Sign-in").

## 7. Unclear cases

If a case is unclear, do not guess: add it to the decision list for Abraham and keep the current text.

## 8. Automated check

`tests/style-guide-capitals.test.ts` fails the build if new ALL-CAPS text or uppercase styling appears in a page, an
Admin screen, a shared component or the website copy, outside the exceptions of rule 4. `titleCase()` in
`src/lib/title-case.ts` applies rules 1, 3, 4 and 6 to labels whose words come from Admin or are shared with texts.

## Kept for now (rule 7, on the decision list)

- The words staff type to confirm a sensitive switch ("TURN ON CALL RECORDING", "TURN ON GOOGLE VOICE", "TURN ON
  PHONEPAY", "USE STRIPE", "TURN ON LIVE REFUNDS"): typed exactly as a safety check, so they stay as they are until
  Abraham decides.
- The Terms and Conditions headings ("TERMS AND CONDITIONS", "HUP UP ATTRACTIONS INC.", "A. ACCEPTANCE OF TERMS" to
  "E. MODIFICATIONS TO TERMS"): they are stored word for word with every accepted Terms version (a legal record that
  must match the page), so changing them needs a new Terms version: Abraham decides.
- Street names in the phone's street list (`src/lib/streets.ts`): map data, not shown as headings.
