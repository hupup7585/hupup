# Outage Runbook: When the System Is Down

Plan item CR-17. For staff. What to do when the website, Admin or the phone menu stops working, and how to enter the
orders you took on paper once it is back. Nothing here costs money. For the technical checks (Vercel, Neon, Twilio),
see `docs/handover/outage-guide.md` and `docs/handover/incident-plan.md`.

## 1. How to Tell the System Is Down

- Admin or the website does not open, or shows an error page.
- Open the website address followed by `/api/health` (for example `https://hupupattractions.com/api/health`).
  `"ok":true` means the website and the database are up. `"database":"down"` or no answer at all means the system is
  down.
- If the Owner turned on "Email me when the website stops answering (and when it is back)" in All Settings, an email
  comes when it stops and another when it is back.
- Callers say the phone menu gave an error or hung up on them (see section 3).

Tell Abraham right away. Do not try to fix anything in Vercel, Neon or Twilio yourself.

## 2. Taking Bookings on Paper

Keep taking orders by phone and in person, on paper. **Do not promise an item for a day** while the system is down:
the stock can't be checked, so tell the customer the booking is confirmed only once you call or text them back after
the system is up. Never take card numbers on paper.

Write one order per line or per sheet, with:

1. The customer's full name.
2. Their phone number.
3. The event date (month/day/year).
4. Each item with how many, using the names exactly as in the Catalog (for example "2 x Royal Castle").
5. The delivery address, with the town and ZIP.
6. Anything else in a short note (delivery time wanted, setup, how they will pay, tax exempt, who took the call).

Also write the time you took the order. Orders are entered in the order they were taken, so if two people want the
last unit of an item, the one written first gets it.

## 3. The Phone While the System Is Down

What callers hear depends on how much is down. This is what the code does today:

- **The whole website is down** (Twilio can't reach it): the phone menu can't run at all, because every step of it is
  served by the website. If a "Primary handler fails" address is set on the hotline number in Twilio, Twilio uses
  that instead; if not, callers hear Twilio's own "application error" message. Turn on "Twilio Fallback Check on
  System Status" in All Settings to see on System Status which one applies.
- **The website answers but a step fails** (for example the database is down): the caller hears the line chosen in
  Phone Settings, Errors ("Line on a system error"; to start, "Oops, something went wrong on our end. Please call back
  in a few minutes. Sorry about that!"), then "Thank you for calling Hup Up Attractions" and "Bye for now!", and the
  call ends. The Owner can choose instead to ring the operator, go to voicemail or go to the main menu ("After a
  system error"). If the error happens again on the same call, the call ends.
- **A step is very slow**: Twilio waits about 15 seconds, then plays its own error and hangs up. With "Phone step
  time limit" set (0, off, to start), a slow step tries itself once more instead.
- Ringing staff phones and voicemail also run through the website, so they don't work while it is down.

So during an outage callers can't reach staff through the hotline, (845) 777-7585. Take orders from customers who
reach you another way, on paper, and ask Abraham whether a fallback is set at Twilio.

## 4. Once It Is Back Up: Paper Order Import, Step by Step

The Owner turns on "Paper Order Import After an Outage" in All Settings (Off to start). Then:

1. Open Admin, then go to `/admin/owner-settings/outage-import` (Settings, Paper Order Import). Owner only.
2. Type or paste the paper orders, **one order per line, in the order they were taken**, with the parts separated by
   `|` (or paste rows from a spreadsheet, one column per part):

   `name | phone | event date | items | address | note`

   Example: `Sara Klein | 845-555-0177 | 12/24/2026 | 2 x Royal Castle, Cotton Candy Machine | 12 Forest Road, Monroe NY 10950 | Wants it by 10 AM`

   The note is optional. Items are separated by commas; "2 x Royal Castle", "2 Royal Castle" and "Royal Castle x 2"
   all work, and an item with no number counts as 1.
3. Press **Check Lines (Nothing Is Saved)**. Each line shows one of:
   - **Would Book**: it can be booked.
   - **Taken**: an item is not free that day (the line says which item and which day). Earlier lines count against
     later ones, exactly as if they were booked one after the other.
   - **Bad Line**: it can't be read (the line says why: a missing part, a phone or date that doesn't look right, an
     item name not in the Catalog, an address outside the delivery zones, a closed day, a date in the past).
4. Fix the bad lines in the box and press Check Lines again until you are happy. Leave taken lines in or take them
   out; they are never booked.
5. Press **Book the Lines Marked Would Book** and confirm. Each order is booked through the same stock check as New
   Booking, so nothing is ever booked twice: if a unit was taken since the check, that line shows Taken instead.
   Orders are booked confirmed and unpaid, like New Booking's pay later. **No payment is taken and no text or email
   goes to the customer.**
6. Pressing the button again with the same lines books nothing twice: lines already entered show "Already entered
   from paper as order #...".

## 5. Checking the Result

- Each booked line links to its order. Open them: the note and Status History say "Entered from paper (outage
  import) by" the staff member, with the date and time, followed by the paper note. The Activity log has a row for
  each order and one for the whole import.
- Call or text each customer to confirm (send the payment link or take the card from the order page, as usual), and
  add anything from the paper note that needs its own field (delivery time, setup, tax exempt).
- For each **Taken** line, call the customer and offer another item or day, then book it in New Booking.
- Check Calendar and Bookings by Date for the days involved.
- Keep the paper until every order is checked, then the Owner turns "Paper Order Import After an Outage" off again.
