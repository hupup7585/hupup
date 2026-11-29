# Settings: the plan for Abraham's check

Abraham, Nov 28, 2026, 11:43 to 11:52 PM: "The second dashboard would not be a plain dashboard. It will be settings.
It will be the title settings. Everything what is now on the original dashboard will be on the second dashboard.
Fully editable. With, like, switches for everything. ... I can change every word, I can put in my own words." "a
second one as an entry by the end, on top of My account and Sign out, titled Settings." "and also the subentries."
"with a reset to the original and to last."

Nothing below is built yet except where marked **(today)**. Please check the list, then it gets built in the order at
the end.

## Where it is

- One new menu entry, **Settings**, at the end of the Admin menu, right above **My account** and **Sign out**. Owner
  only (Secretary and Delivery never see it, and the pages refuse them).
- The menu group that is called "Settings" today (Hours, Business hours & holidays, General settings, All settings,
  System status, API keys, Staff screens preview) moves inside it as tiles. The old links keep working and open the
  new place.
- The Settings page looks like the main dashboard (same cards, same menu). A search box at the top finds any word,
  number or switch by name.

## What every field has (all sections)

- A plain-English explanation and an example.
- **Reset to original** (the system's first text or value) and **Undo last change** (the version saved just before;
  press again to step back further). Both ask "Are you sure?" first.
- History: who changed it, when (Eastern time), old and new. Everything goes in the audit log. **(today: All settings
  already keeps every version with Undo; this is extended to words and to Reset to original.)**
- Words with blanks such as {date}, {item}, {amount}: the page shows which blanks the text needs, and refuses to save
  text that leaves a needed one out.
- A switch that turns a feature off shows a warning naming what it affects before it saves, and never stops a booking
  or payment that is already in progress (it applies to new ones).
- Saved changes show on the matching normal screen right away.

## Sections and sub-entries (one Settings page each)

Each line: the words that become editable, the numbers, and the on/off switches.

1. **Dashboard**: card titles and help lines; which cards show (switch per card: tasks, inbox, what callers ask for,
   money summary, deliveries today); the period buttons (This week, This month, This year).
2. **Search**: the hint text; which kinds of results show (switch per kind: orders, customers, calls, voicemail,
   texts, emails).
3. **Inbox**
   - Email: labels, snooze choices (Later today, Tomorrow, This weekend, Next week), signature **(today)**.
   - SMS: quick replies, the opt-out footer words.
4. **Orders & bookings**
   - Calendar: headings, legend words, the help line; weeks shown (1, 2, 4, 5); switch for the "5 weeks" view.
   - Orders: column names, status names (Pending payment, Confirmed, On hold...), the CSV columns (switch per column).
   - New booking: every label and button, the hold lengths offered, the payment choices (switch each: cash, check,
     card, payment link, put on hold, pay on delivery), the item picker (photos on or off, the available count size).
   - Customers and Directory list: column names, switch for the directory suggestions.
   - Catalog, Catalog email & text: item and category words **(today)**, the catalog intro line.
   - Offers **(today: every offer switch and number, the Mutze Shabbes price)** and Discounts.
   - Equipment units: unit status names.
5. **Deliveries**: driver screen words (Delivered, Picked up, stage names), photo required (switch), Delivery
   settings **(today: zones and prices)**.
6. **Phone system**
   - Call log: the menu names (see docs/phone-menu-names.md), the outcome names.
   - Voicemail, Campaigns, Compliance, Card blocks: their words and limits.
   - Hotline prompts, Phone screens, Recording library, Menu order, Phone timing, Music, Sola PhonePay, Phone
     settings: **(today: already editable)**; they get both resets and the search.
7. **Bookkeeping** (every tab under it): tab names, invoice and receipt words (title, "Bill to", line labels such as
   Delivery, Sales tax, Customer discount, Mutze Shabbes price, Second day (50% off), the thank-you line, the terms
   line, the footer), the receipt email and payment-link text, numbers (payment terms days, fee percent **(today)**),
   switches (email invoices **(today)**, live refunds **(today)**).
8. **Staff**: Staff, Tasks, Activity: role names, task status names, switch per staff screen card.
9. **Customer words everywhere**: website text (except the lines you dictated exactly, which stay locked unless you
   unlock them), texts, emails, receipts, the phone's fallback text. Every place that is not editable yet is listed
   in the Settings page "Not editable yet" box until it is.
10. **Hours, holidays, General settings, All settings, System status, API keys, Staff screens preview**: as today,
    moved inside Settings, with both resets.

## Order of building (each part goes live on its own once tested)

1. The Settings entry and page (tiles, search, Owner only), the existing settings moved in, both resets on every
   setting.
2. Customer words: invoice, receipt page, receipt email, payment link, order texts and emails, with the live invoice
   preview and the blank-guard.
3. The phone menu names (after your OK on docs/phone-menu-names.md), editable, used everywhere.
4. Staff screen words and switches, section by section in the order above (Orders & bookings first).

## Questions for Abraham

1. The lines you dictated exactly (the hero subtitle, slogan and section copy on the website, and the approved phone
   recordings): should Settings let you change them too (they are locked today so nobody changes them by mistake)?
2. A word changed on a phone line that has a recording: the recording no longer matches. Should the phone then play
   the new words in the computer voice until you record it again (today's rule), or keep the old recording?
