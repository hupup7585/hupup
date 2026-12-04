# Questions for Abraham, Dec 4, 2026 (all sections, in one place)

Everything below is already built and live behind a switch that is Off, or with its customer words in draft, so
today's behavior holds until you answer. Nothing here costs money unless it says so. Answer any item in any order;
each line says where to change it yourself in Admin when that is possible.

Earlier lists stay where they are: `docs/open-decisions-for-abraham.md`, `docs/website-open-decisions.md` and
`docs/proof/main-proof-summary.md` (Main's 25 questions).

## 1. Turn on now (you already said yes)

- **Wait for Sola before saying "not approved"** (`solaWaitBeforeDeclineOn`). Admin > All Settings > Payments.
- **Sola listener** (`solaListenOn`, Payments P1). First someone with Cloudflare access runs once:
  `npx wrangler deploy --config cloudflare/wrangler.sola-listen.toml`. Then the switch can go On. Cost: Twilio
  Media Streams, about $0.0044 a minute.

## 2. Words to approve (Settings > New Plan Words, or Books Options > Document Words Approved)

| Words | Section | Where |
| --- | --- | --- |
| Accept a quote online (heading, words, button, after accepting) | Admin | New Plan Words |
| Event planning form | Admin | New Plan Words |
| Customer pickup sheet | Admin | New Plan Words |
| Guest count, event type and sender lines on quotes and invoices | Admin | New Plan Words |
| Satisfaction survey questions | Admin | New Plan Words |
| Spanish and French quote and invoice headings | Admin | New Plan Words |
| After-sale survey, add-on suggestion and referral messages | Admin | New Plan Words |
| Add-on line before checkout | Admin | New Plan Words |
| Changed delivery time message and email subject | Books | New Plan Words |
| Invoice by Text (draft: "Hup Up Attractions: your invoice {number} is ready: {link}"); the Send Invoice by Text button shows only once approved | Books | New Plan Words |
| Statement Email (subject and message); Email Statement shows only once both are approved. Also: build a customer statement page to link to, or send the balance only? | Books | New Plan Words |
| Named payment terms on invoices ("Terms: Net 30", "Due on receipt") | Books | Document Words Approved |
| Cancelled booking invoice words, Rental terms line, phone card payment name | Books | Document Words Approved |
| Event info, "Prepared by", Spanish and French documents | Books | Document Words Approved |
| Payment reminder text, PO number line, statement title, hand payment receipt, gift card box, tip line | Payments | New Plan Words |
| Split payment (two cards): "Amount for this card" and five error lines; tips: "Add a tip for our delivery team (optional)" and two error lines; card hold: "Refundable damage deposit hold (no charge unless there is damage)" | Payments | New Plan Words |
| Privacy Policy line for analytics, and for the pages-seen count (A493) | Website | Website settings |
| Customer signature at pickup: "I confirm that the rental items were picked up today." (signed copy labeled "Signed at pickup"; `signatureAtPickup` Off) | Other | Settings > Wording |
| Phone: coupon on key 7 (four lines), new-extension options 2 and 3 | Phone Line | Phone > Prompts |

## 3. Yes or no

- **After-sale messages** (survey, add-on, referral): should they go to customers automatically?
- **Phone "thank you" said twice**: in the unpaid phone ending the caller hears "Thank you for calling Hup Up
  Attractions" twice (the payment-failed line already ends with it). Change it?
- **Other phone payment endings** (Payments Q-P4b): two endings keep their own approved lines today: (a) card by
  phone blocked for a number after too many tries, and (b) "we could not confirm your payment" (a charge may have gone
  through; the caller is offered the link by text). Should either also end with "Please try again later." and "Bye
  for now!"? Today: no change. For (b), "try again later" could lead to a second charge.
- **Mailchimp** (Admin A540): may customers who agreed to promotions be uploaded to Mailchimp? Built Off
  (`mailchimpExportOn`): an Owner-only CSV download, nothing sent, no Mailchimp key.
- **Phone words that don't match the system** (Phone Line, need new words, no fix without them): (1) key 4 on P8
  (confirm_existing): the recording never says "press 1", so key 4 never clears the cart; (2) key 7 says ocean balls
  have free delivery while the P14 charge applies; (3) key 7 would say "0 dollars for each extra boat" if that charge is
  turned off.
- **Staff time clock**: should every staff member clock themselves in (drivers and helpers too)?
- **Commissions and contractor split** (Books A622, A623): turn on?
- **Security deposits** (Payments CR-B169): are they used?
- **Damage deposit card hold** (Payments idea #4, `cardHoldOn` Off): does your Sola Payment Site allow authorization only (a hold without a charge), and what does Sola charge per hold and release?
- **Season-closed items on the phone** (Admin, `seasonRulesOn` Off): when a season rule closes an item, the phone still says "To book the X for <date>, press 1" before the approved "no longer available" line, the same as a fully booked item today. Should a closed item be skipped earlier? (Phone Line's flow.) Built for your choice: Admin > Phone: bookings, "Box 18: Check the Item Is Free First" (`phoneBox18CheckFirst`, Off). When on, a taken or closed item goes straight to the booked line, with no new words.
- **Paychecks** (Books, `paychecks` Off, Owner only; nothing is filed, paid or sent): (1) answered: the name on checks defaults to "HUP UP ATTRACTIONS INC", editable per account and per check; (2) printing on blank check stock needs the bank line in a MICR font; a free font can be built in, but banks may refuse home-printed MICR without MICR toner, so pre-printed checks stay the default: OK? (3) the stub and screen words are drafts until you approve them.
- **Tax on tips** (Payments idea #8, `payTipOn` Off): ask the accountant whether tips are taxed.
- **Phone says the discount** (Payments question 50): today's behavior kept.
- **Contracts module** (Other): wanted, or is the rental agreement email enough?
- **Translations** (Other A838, Books A444): which language, and for which customers?
- **Gift card selling** (Admin A215): sell gift cards?
- **Hide Staff Only items from the phone menu too** (Admin A238)?
- **Run Check-in as a daily job** (Admin A461)?
- **Photo crop** (Admin A220): is a focus point enough, or a real crop?
- **Look-only sign-ins** (Main A599) and **sales items from supplies** (Main A212): turn on?
- **Accessories the customer chooses** (Main A206): today staff add them; mark it as your decision instead?
- **Gift card sales counted twice** (Books, for the accountant): if staff book a gift card sale as income, the same money
  counts again when the card is used. For the accountant: should a gift card sale count once, from Payments (the card
  payment) or from the entry staff type in? Today both count; Books Options > Gift Cards Sold Counted From (default Both) switches it, and Books lists possible doubles for review.
- Other's list of 16 (backups weekly or daily, who must use two-step sign-in, wind alert mph, monthly text budget,
  read receipts, page speed target, privacy request days, years before erasing records, GPS, newsletter audience,
  damage waiver percent and words, promo texts a year, branch protection, training): see `docs/open-decisions-for-abraham.md`.

## 4. Built twice: keep one, or keep both

Both versions are Off. Each pair does a slightly different job, so both were kept until you choose.

| Feature | Main's version | The other version |
| --- | --- | --- |
| Optional quote lines | New Booking quotes (`optionalQuoteLinesOn`) | Books quotes (Admin `quoteToolsOn`) |
| Mark an order lost | Closes it, frees the stock, can reopen (`orderLostReopenOn`, no screen yet) | A label only (Admin `orderLostOn`) |
| Customer pickup | Pickup as a delivery method (`deliveryMethodsOn`) | Time to be decided (Admin `orderTbdOn`) |
| Second phone | Copies of order texts to it (`textSecondNumberOn`) | Files texts coming from it (Phone Line `secondPhoneTextsOn`) |
| Purchase orders | PO details and bill-to on the customer (`orgBillingDetailsOn`) | PO number on the order, combined or monthly statements (Payments) |
| Late returns | Dashboard list (`lateReturnsOn`) | Auto check-in page (Admin `autoCheckInOn`) |
| Stock conflicts | Dashboard card (`stockConflictListOn`) | Equipment Units list (Admin `unitConflictsOn`) |

## 5. Costs money (all Off, nothing bought)

| Option | Cost if turned on |
| --- | --- |
| Click-to-call, masked calls, phone bar in the browser | About $0.004 to $0.028 a minute (Twilio); the browser bar also needs the free `@twilio/voice-sdk` package |
| Call transcription, Sola word listener | Google speech-to-text, about $0.024 a minute after 60 free minutes a month (word listener: about 5 to 8 cents per card try) |
| Google Speech-to-Text for callers | Adds cost on top of Twilio (Twilio stays the backup); needs a free Cloudflare relay and `STT_STREAM_URL` |
| Text reminders and alerts (payment, on the way, shift, booking, bulk order texts, after-sale by text) | About $0.008 a text |
| Accounting sync | QuickBooks about $38+ a month, Xero about $27+, TaxCloud about $19+, Plaid per account |
| Routes and driving distance | Google Routes about $5 per 1,000 after 10,000 free; route optimization about $10 per 1,000 after 5,000 free |
| Weglot (website translation), remove.bg (photo backgrounds) | Paid plans |
| Label printer, scanner | About $30 to $200, about $25 to $100 |
| Live refunds through Stripe (`liveRefundsOn`) | Card fees; Off until you say yes |

## 6. Needs your access (we can't do it from here)

- The one-time Cloudflare deploy of the Sola helper (above).
- A free second Neon database for previews (Main's question 16), if you want previews to stop sharing the live data.
- **Key 8 live ring-list check after each deploy** (CLAUDE.md key 8 rule). The test passes on every merge, but no
  session here can read the live list. With an Owner login, open Admin > Phone > Settings, heading "Live employee ring
  lists (Extensions 2, 3, 4, 5 and 0, and Bookings menu key 9: Schools)": the Schools row is key 8's ring list, built
  the same way the phone builds it. Fallback, read-only: `DATABASE_URL=<live> npx tsx scripts/key8-ring-list.ts`
  (prints the last four digits of each number only).
