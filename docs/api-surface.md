# API Surface

Plan item CR-19. Written by hand from every `route.ts` under `src/app/api` as it is on Dec 3, 2026: **62 routes**,
each answering one method, plus the 8 staff contract routes of section 7a (WF-8, added the same day). The "Who Can Call It" column comes from each route's own checks. The generated short
list is `docs/handover/api-routes.md` (run `npx tsx scripts/handover-docs.ts`).

## Before You Read

- **There is no public API for customers.** These routes serve the website, Admin, the phone line, the payment and
  email providers, the scheduler, and (switch off by default) future staff apps.
- **Most Admin work does not go through `/api` at all.** Admin screens save through Next.js server actions
  (`actions.ts` files under `src/app/admin`), which check the signed-in staff member themselves. The `/api/admin`
  routes below are mostly downloads (files, audio, exports).
- **The `/api/admin` gate.** `src/middleware.ts` refuses any `/api/admin/...` request without the Admin session
  cookie (401), except `/api/admin/sola/...` with an `x-admin-api-key` header. Each route then checks the real
  session with `currentStaff()` and the role or screen ticks (Staff > Roles).
- **Kinds of caller check used below:**
  - **Public**: no check (only safe, public data).
  - **Signed link**: the URL carries a signature (and usually an end time) made by our server; without it the route
    answers 403 or 404.
  - **Staff sign-in**: an Admin session, plus the role or screen tick named.
  - **Cron secret**: `Authorization: Bearer <CRON_SECRET>`; refused when the secret is not set.
  - **Twilio signature**: the `X-Twilio-Signature` header checked with the account's auth token. On a Vercel server a
    missing token refuses every request.
  - **Provider signature**: Stripe, Sola or Resend signatures, or a shared header secret.

## 1. Phone Line (Twilio Webhooks)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/voice/[action]` | POST | Twilio signature | Every step of the hotline call (menus, booking, payment, voicemail); answers with TwiML. |
| `/api/voice/status` | POST | Twilio signature | Call status changes (ringing, completed, no answer) for the hotline number. |
| `/api/pay-voice/[action]` | POST | Twilio signature (payment subaccount's own token) | The keypad card payment leg on the payment subaccount (Stripe through Twilio Pay). |
| `/api/voice-watch/phonepay` | POST | Signed link (made by our server) | Watches a Sola PhonePay call in about 45-second pieces and records the result. |
| `/api/voice-watch/sola-listen` | POST | Signed link (made by our server) | The Sola hang-up helper reports "hang up" or "silence" for a phone payment try. |

## 2. Texts (Twilio Webhooks)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/sms/incoming` | POST | Twilio signature | A text to the hotline number: keywords (STOP, START, HELP), auto-replies, and saving the message. |
| `/api/sms/status` | POST | Twilio signature | Delivery status of a text we sent (sent, delivered, failed). |

## 3. Audio and Files Fetched by Twilio or Opened From a Link

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/voice-audio/prompt/[id]` | GET | Signed link | Plays an uploaded phone line recording. |
| `/api/voice-audio/live` | GET | Signed link (and the Owner's switch and a Google key) | Makes a changing phone line in the Google voice once, then keeps it. |
| `/api/voice-audio/name` | GET | Signed link (and a Google key) | A household name in the hotline voice, made once and kept. |
| `/api/voice-audio/silence/[ms]` | GET | Public | A silent clip of the given length, for pauses. |
| `/api/music/[...key]` | GET | Public (only keys under `music/`) | Hold music pieces from R2. |
| `/api/voicemail/play/[id]` | GET | Signed link (ends) | Plays a voicemail from an alert text or email. |
| `/api/voicemail/r2` | GET | Signed link (ends) | A voicemail piece, greeting, name or note from R2. |
| `/api/media/delivery-photo/[id]` | GET | Signed link (30 minutes) | A delivery photo for a picture text. |
| `/api/media/message-file/[id]` | GET | Signed link (24 hours) | A file staff sent with a text. |
| `/api/media/promo/[token]` | GET | Unguessable token | The phone-ready promotional picture for a picture text. |
| `/api/files/[id]` | GET | Signed link (30 days) | Downloads an email attachment too big to attach, from R2. |

## 4. Payments (Card Processors)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/sola/webhook` | POST | Sola signature (`ck-signature` with the webhook PIN) | Sola card payment notices: marks orders paid; every notice is logged. |
| `/api/stripe/webhook` | POST | Stripe signature | Stripe notices: disputes, refunds made in Stripe, finished backup checkout pages. |
| `/api/stripe/backup-return` | GET | Signed pay-link token | Where the customer lands after paying on the Stripe backup page; charges or releases, then goes to /paid. |
| `/api/admin/sola/transactions` | GET | API key header (`x-admin-api-key`) | Lists approved and declined Sola charges for up to 31 days. Read only. |
| `/api/admin/sola/void` | POST | API key header (`x-admin-api-key`) | Voids one Sola charge and takes it off its order; logged. Never charges. |

## 5. Email (Resend and the info@ Inbox)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/email/events` | POST | Resend signature | Delivery notices for our emails (delivered, bounced, complained). |
| `/api/email/inbound-raw` | POST | Shared secret header (`x-inbound-secret`) | Full emails to info@ from the Cloudflare email worker, in pieces, into the Admin Inbox. |
| `/api/email/inbound` | POST | Shared secret header (`x-inbound-secret`) | Catalog requests to info@ (sender and subject); not active yet. |
| `/api/unsubscribe` | POST | Signed link | One-click unsubscribe from promotional emails (the email app's own button). |

## 6. Scheduler

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/cron/frequent` | GET | Cron secret | Called every 5 minutes by the Cloudflare scheduler; every 3 hours runs holds release, address re-checks, payment and Sola checks, voicemail alerts, held texts and scheduled emails. |
| `/api/cron/release-holds` | GET | Cron secret | The daily Vercel job: the same safety net, plus the weekly backup email on Sundays. |
| `/api/cron/send-held-promotions` | GET | Cron secret | Sends promotional texts held for quiet hours, checking consent again. Not on a schedule. |

## 7. Website (Public)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/catalog-photo/[...key]` | GET | Public (only keys under `catalog/`) | Catalog photos from R2 for the website. |
| `/api/visit` | POST | Public | Adds one to the daily visit count (view, call or text). No personal data. |
| `/api/health` | GET | Public | Says whether the site and database are up. Shows no data. |
| `/api/v1/catalog` | GET | Public (only while the Owner's switch `siteCatalogApiOn` is on; 404 otherwise) | Read-only catalog for future apps: active categories and items, public columns only. See `docs/catalog-api-v1.md`. |

## 7a. Staff Contract for Future Apps (`/api/v1/staff`)

Plan items WF-8, CA-1 and ED-1 (Abraham's rules, Dec 3, 2026, 1:39 PM ET). Full contract: `docs/api-v1-openapi.yaml`.
Code: `src/lib/api-v1.ts` (switch, keys, rate limit, scopes, audit) and `src/lib/api-v1-views.ts` (the fields sent).

- **Off by default.** While the Owner's switch `apiV1On` is off, every route below answers 404, key or not.
- **Staff only.** A key belongs to one active staff member; there are no customer logins. Keys are made and revoked
  by the Owner himself on Settings > Staff App Keys (`/admin/owner-settings/staff-app-keys`), kept only as a hash
  (table `staff_api_keys`, migration 0173), shown once, and never deleted (revoked keys stay listed).
- **Scopes and ticks.** Each key has a kind (office or delivery) and scopes; each scope also needs the same Admin
  screen tick in Staff > Roles. A Delivery login sees only its own stops and orders.
- **No money for drivers.** A delivery key, or any key of a Delivery login, gets no prices, balances or payment
  fields (as WF-38). Card numbers and payment references are never sent.
- **Read only, plus stop steps.** The only change is a stop's step, through the Deliveries screen's own logic
  (`src/lib/delivery-stop-steps.ts`) and checks. Nothing charges, refunds, voids or deletes.
- **Limits and log.** 60 calls a minute per key (in memory, 429 after). Every PATCH writes `api_v1.delivery_stage`
  to the Activity log, beside the Deliveries screen's own row.

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/v1/staff/orders?date=` | GET | Staff key: `orders:read` + Orders tick | Orders whose delivery day is the date. |
| `/api/v1/staff/orders/[id]` | GET | Staff key: `orders:read` + Orders tick | One order (a Delivery login: only with one of its stops). |
| `/api/v1/staff/availability?itemId=&date=` | GET | Staff key: `availability:read` + Calendar, New Booking, Orders or Equipment Units tick | Free count from the booking check; office keys also get New Booking's price. |
| `/api/v1/staff/deliveries?date=` | GET | Staff key: `deliveries:read` + Deliveries tick | The day's stops, chosen as on Deliveries. |
| `/api/v1/staff/deliveries/[orderId]/[stop]` | PATCH | Staff key: `deliveries:write` + Deliveries tick | One stop step (out, delivered, picked up, problem, WF-8-7 steps); logged. |
| `/api/v1/staff/quotes?date=` | GET | Office staff key: `quotes:read` + New Booking tick | New Booking quotes for an event day. |
| `/api/v1/staff/quotes/[id]` | GET | Office staff key: `quotes:read` + New Booking tick | Every version of one quote. |
| `/api/v1/staff/customers/[id]` | GET | Office staff key: `customers:read` + Customers tick | One customer and their last 50 orders. |

## 8. Staff Sign-In

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/auth/google` | GET | Public (starts the Google sign-in) | Sends the person to Google's sign-in screen with a state cookie. |
| `/api/auth/google/callback` | GET | Google sign-in (state cookie must match) | Signs in only a Google email saved on an active staff member. |

## 9. Admin Downloads (Staff Sign-In)

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/admin/activity/export` | GET | Owner, or the Activity tick | The activity log as Excel or CSV; logged. |
| `/api/admin/backup` | GET | Owner | A full backup of the business data. |
| `/api/admin/backup/stored` | GET | Owner | A backup kept in storage (the weekly email links here). |
| `/api/admin/books/export` | GET | Owner, or the Books and Books export ticks | Books reports as Excel, CSV, QBO or IIF; logged. |
| `/api/admin/books/month-end` | GET | Owner, or the Books and Books export ticks (and its switch) | The accountant's month-end package (zip); logged. |
| `/api/admin/books/year-end` | GET | Owner, or the Books and Books export ticks | The accountant's year-end package (zip); logged. |
| `/api/admin/books/disaster-export` | GET | Owner (and its switch) | Every Books table as CSV with a data dictionary. |
| `/api/admin/books/files-backup` | GET | Owner | A zip of every Books file (receipts, bills, certificates). |
| `/api/admin/orders.csv` | GET | Owner, or the Books tick | The orders list as CSV with the list's filters. |
| `/api/admin/export/[report]` | GET | Any staff with the report screen's tick | One Admin report as Excel or CSV; logged. |
| `/api/admin/tasks/export` | GET | The Tasks tick (projects report: Owner) | Tasks, time or projects as Excel or CSV. |
| `/api/admin/customers/[id]/export` | GET | Owner | Everything about one customer as Excel; logged. |
| `/api/admin/directory/export` | GET | Owner | The whole community directory as Excel or CSV. |
| `/api/admin/consent-evidence` | GET | Owner (and its switch) | Every consent record for one phone number as a text file. |
| `/api/admin/order-changes/[id]` | GET | The Orders tick (and its switch) | PDF of an order's change record; logged. |
| `/api/admin/terms-copy/[id]` | GET | The Orders tick (and its switch) | PDF copy of one terms acceptance; logged. |
| `/api/admin/photos/[id]` | GET | The Orders or Deliveries tick; a Delivery login only for its own stops | A delivery or pickup photo. |
| `/api/admin/message-files/[id]` | GET | Owner or Secretary with a Messages, Orders, Customers or Inbox tick | A file sent or received with a text. |
| `/api/admin/spoken/[id]` | GET | Not Delivery; the Orders tick | Plays a caller's spoken answer. |
| `/api/admin/voicemail/[id]/audio` | GET | Not Delivery; the Voicemail tick and access to that box | Plays or downloads a voicemail. |
| `/api/admin/inbox/file/[id]` | GET | Owner | An Inbox attachment. |
| `/api/admin/catalog-pdf/[id]` | GET | Owner | The catalog PDF. |
| `/api/admin/catalog-photo/[id]` | GET | Owner | A catalog item's photo fetched from its link, for making a promo picture. |
| `/api/admin/promo-pictures/[id]/original` | GET | Owner | The full-size original of a promo picture. |
| `/api/admin/music/[id]` | GET | Owner | The Owner's original song file. |

## 10. Preview Only

| Route | Method | Who Can Call It | What It Does |
| --- | --- | --- | --- |
| `/api/preview/email-sender-check` | GET | Owner, on preview deployments only (404 on live) | Checks the email sender is verified at Resend and sends test emails. |

## For Future Apps: What Is Missing

From `docs/spec-plan-main.md` section 8 and `docs/future-apps-backend.md`. None of this is built.

- **Staff API: contract only.** `/api/v1/staff` (section 7a) is built behind `apiV1On` (Off). Not yet in it: photo
  upload and the other Deliveries buttons (texts, signature), which still work only through server actions (plan
  ED-2, ED-5).
- **No version field on orders.** Two people (or a phone and Admin) can change the same order without knowing the
  other did; there is no `version` column to refuse the older change (plan WF-13).
- **No idempotency keys.** A phone app on poor signal that sends the same change twice would apply it twice. There
  is no "idempotency key" column or check on the API side (plan WF-8, ED-5). Payment notices from Sola and Stripe
  are already safe to repeat, but that is inside those handlers only.
- **No re-authentication for risky steps.** Staff keys with scopes exist for `/api/v1/staff` (section 7a); Admin
  itself still uses the browser sign-in only (plan WF-38, ED-2).
- **No transition guard or event outbox.** Order statuses can move without a central rule of which step may follow
  which, and nothing pushes changes out to apps or webhooks (plan WF-17, ED-3, CR-26).
- **Photos.** `delivery_photos` has no photo type and no duplicate-safe upload id (plan ED-5).
