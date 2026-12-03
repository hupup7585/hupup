# Payments: Routes, Webhooks and Rules (Handover)

Website-First Master Developer Specification, sections 2, 7 and 17: payment and webhook documentation for the
developer handover and for the future customer and employee apps, so they use the same backend and never their own
payment logic. `tests/wf-payments-api-doc.test.ts` checks that every route below exists in the code.

## Rules every client follows

- **Sola Payments is the provider.** Card details are typed only on Sola's own pages (hosted, tokenized). No card
  number, CVV or raw card data is stored in the database, logs or analytics.
- **The server decides every amount.** A client never sends a price, total, tax, deposit or payment status that the
  server trusts. The pay page and every payment action work the amount out again on the server.
- **Paid only after the provider confirms it.** A browser returning from the card page proves nothing. An order is
  paid only when a signed Sola notice (or a signed Stripe event for the backup) arrives, or staff record an offline
  payment in Admin.
- **The same notice is counted once.** A payment reference already recorded on an order is ignored. A Stripe event is
  claimed once, and a second copy that arrives while the first is still being handled gets 409, so Stripe sends it
  again later.
- **No automatic movement of money.** Refunds, saved-card charges and live-refund keys are Off and Owner-only by
  default. The automatic voids that exist today are listed under "Voids" below.
- **The Money Guard (Books Options, Off to start).** When on, every refund (`refundOrder`) and saved-card charge
  (`chargeSavedCard`) calls `requireMoneyApproval` right before the card company is asked: only an active Owner passes,
  and an approved refund request must match its order and amount. A stopped refund's reserved row is marked failed.
- **The 10-minute payment hold.** A payment link holds the items while the customer is on the card page. An expired
  hold releases the stock, and a late payment never double-books: it confirms only if the items are still free,
  otherwise it goes to Needs Attention and the Owner is emailed.

## Webhooks (from the providers)

| Route | Method | Who calls it | How it is checked |
|---|---|---|---|
| `/api/sola/webhook` | POST | Sola, after a card sale | The `ck-signature` header must match `SOLA_WEBHOOK_PIN`. Without the PIN set: 503, and the Owner is emailed once. Every hit is logged. |
| `/api/stripe/webhook` | POST | Stripe (phone and backup payments, refunds, disputes) | The `stripe-signature` header is checked against the webhook secret. Each event is claimed once (`claimStripeEventState`): a duplicate gets 200 and is skipped; one being handled gets 409. |
| `/api/pay-voice/[action]` | POST | Twilio (card payment by phone) | The Twilio signature must match `TWILIO_PAY_AUTH_TOKEN`, else 403. |
| `/api/voice-watch/phonepay` | POST | The server itself (Sola PhonePay watcher) | A signed watch token, else 404. |
| `/api/stripe/backup-return` | GET | The customer's browser after the Stripe backup page | A signed pay token for the order. It only shows the result; it never marks anything paid. |

## Customer pages

| Route | What it does |
|---|---|
| `/pay/[orderId]` | The payment link page for one order (and its other days). The amount comes from the server. With deposits active (Settings > Deposit, approved words only) it asks for the deposit. A preview site with "Preview Site Never Moves Money" On offers no card page. |
| `/paid` | The page after Sola's card page. It shows the payment as pending until the signed notice arrives. |

## Staff tools (checked on the server)

| Route | Method | What it does |
|---|---|---|
| `/api/admin/sola/transactions` | GET | Lists Sola sales for up to 31 days. Needs the `x-admin-api-key` header to match `SOLA_BRIDGE_API_KEY`. Read only. |
| `/api/admin/sola/void` | POST | Voids one Sola sale by its reference. Needs the same `x-admin-api-key` header. It is recorded on the order and in Books, and goes in the audit log. |

| `/api/admin/export/[report]` | GET | Downloads as Excel, or CSV with `?format=csv`. The payment ones, Owner only and read only: `balances` (outstanding balances) and `payment-exceptions` (the Payment Exceptions List). While Payment Exceptions List is Off each holds only a note that it is off. |

Admin's own payment actions are server actions, which check the staff role and permissions on the server:
- Record a Payment (cash, check, Zelle, other);
- Charge Card Now;
- the refund question after Edit Order;
- Refund Anytime;
- Correct a Payment.

A refund that takes the order's refunds above "Refunds Above This Amount: Owner Only" (empty = no limit; counted per order) is refused for anyone but the Owner, by card, cash or check. The order page can show the payment link as a QR code (Payment Link QR Code, Off); it opens the same `/pay/[orderId]` page as the texted link and sends nothing.

Hiding a button is never the only protection.

## Scheduled jobs

| Route | What it does with payments |
|---|---|
| `/api/cron/frequent` | The Sola sweep (finds sales whose notice never arrived, looking back `solaSweepLookbackDays`), phone payment checks, held payment texts. |
| `/api/cron/release-holds` | Releases expired holds. The daily "Balance due after a deposit" job emails the Owner only, and does nothing while deposits are off. The daily "Payment reminders" job emails customers only while its switch is on and its words are approved; messages only, never a charge. |

## Deposits (Books request B-20, all Off to start)

- Deposits are active only with the Owner's switch and Abraham's approved deposit words. The payment link and Admin
  then ask for the deposit still missing; markPaid confirms each day at its own deposit.
- A set-dollar deposit over several days is split by each day's total; the leftover cent goes on the first day
  (`depositSplitRule`, Books' recommendation; the closest-day split is the other choice).
- `depositBalanceByLink` (Off): after a deposit, the balance can be paid on the same payment link (no hold).
- `phoneDepositOn` (Off): the phone card payment takes the deposit, only once the spoken deposit line is approved.
- `paymentPlanOn` (Off, Owner only): an order's total split into dated parts; payments pay them in date order.

## Voids made by the system today (earlier decisions, kept as they are)

- A wrong-amount phone charge that is clearly the caller's (one charge, the caller's number or order number in Sola's
  Invoice field, no other caller paying at the same moment). Anything less certain is never voided: the Owner is emailed.
- An unconfirmed phone charge after the customer paid by link: only with the Owner's switch on.
- A late Sola sale on an order already paid through the Stripe backup, so the customer is not charged twice.
- After a phone hang-up: only with the Owner's switch `hangupAutoVoid` on (Off by default).

## Preview and test environments

- Preview deployments must never charge a real card. The Admin switch "Preview Site Never Moves Money" (Off until
  Abraham turns it on) blocks the card page, phone card payment, refunds, voids, saved-card charges and Stripe writes
  when `VERCEL_ENV` is `preview`.
- Today the preview site shares the live database and has Sola keys (reported to Main and Abraham). A separate
  preview database and test-only keys are open items.

## For the future apps (not built now)

- A customer app gets payment status only from these server rules, never from its own success screen.
- A customer's cancellation or refund request creates a staff task; it never refunds by itself.
- A driver app gets no price, balance, payment method or billing fields from any route.
