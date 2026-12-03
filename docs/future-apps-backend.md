# Future apps: is the backend ready?

For Abraham. Written Dec 3, 2026. Design only: nothing in this document is built, switched on or signed up for.

Sources: the Future Customer App and Future Employee/Driver App specifications (7 pages each, Dec 2026), your rules
of Dec 2, 2026 (Part 0 and Part 4), and `docs/spec-plan-main.md` (section 8, rows CA-1 to CA-4 and ED-1 to ED-6).

## The short version

- Neither app is being built. You said so in Part 0, and this document keeps to it.
- No customer logins, no customer access to internal records and no online self-service booking are planned in any
  form. Where the customer app asks for one, it is marked **needs Abraham's decision; not built**.
- The good news: the hard parts the apps would need already live in one place on the server, the same code the
  phone line, Admin and the Deliveries screen use today. Inventory, availability, double-booking protection, prices,
  order statuses, driver stops, photos and staff sign-in would all be reused, not rebuilt.
- What is missing is mostly "plumbing": a staff API that a phone app can call, a way for a driver's phone to send a
  change twice without it counting twice (for bad signal), and a few small database fields.
- Hark's suggestion fits well: start the driver app as a phone web app saved to the home screen. No app store, no fee.

## 1. What exists today that the apps would reuse

### Data (one database, Postgres, all in `src/lib/db/schema.ts`)

| What | Table (line) | Used for |
|---|---|---|
| Categories and items | `categories` (20), `products` (35) | The catalog: names, photos, sizes, prices, stock count |
| Customers | `customers` (65) | One phone, email and address per customer; consents and discounts sit beside it |
| Orders | `orders` (112), `order_items` (217), `order_services` (238) | Every booking, from any channel, with its status, dates, drivers and money |
| Equipment units | `equipment_units` (1826), `unit_status_history` (1879) | Each physical bounce house or boat; the database refuses the same unit twice on one day |
| Status history | `order_status_history` (1906) | Every status change of an order, filled by a database trigger |
| Delivery stops | no separate table: an order's delivery and pickup, with `deliveryDriverId` / `pickupDriverId` on `orders` | Read by `src/lib/delivery-stops.ts` and `src/lib/drivers.ts` |
| Stop progress | `delivery_events` (1806) | Out for delivery, Delivered, Picked Up, Problem, plus Accepted, Loaded, Arrived, Returned, Inspected |
| Delivery photos | `delivery_photos` (1992) | Photo of a stop, stored privately in Cloudflare R2, with who took it |
| Staff and roles | `admin_users` (538), `staff_roles` (570), `user_permission_overrides` (579) | Each person's account, their role's ticks and their personal changes |
| Sign-in records | `admin_sessions` (521), `sign_ins` (1561), `known_devices` (1590) | Who is signed in, on which device, and the sign-in report |
| Activity log | `audit_log` (601) | Append-only record of who did what; also holds order field changes and unit care notes |
| Website inquiries | `website_inquiries` (2209) | Leads from the website forms (never an order) |

### Shared services (the rules every channel already goes through)

- **Availability:** `getUsage` (`src/lib/availability.ts:57`) and `checkBookable` (`:290`). One answer for the phone,
  Admin and the online booking preview, including buffers and units out of service.
- **Booking without double booking:** `reserveItem` (`src/lib/orders.ts:504`), `createOrderWithItems` (`:513`) and
  `editOrderItems` (`:601`) re-check stock inside one locked database step (`src/lib/stock-lock.ts`), so two people
  racing for the last unit cannot both win.
- **Status changes:** `setOrderStatus` (`src/lib/orders.ts:713`). With your switch `orderStatusRulesOn` on, a change
  not on the allowed list (`src/lib/order-status-rules.ts`) is refused and logged (Held cannot jump to Picked Up).
- **Prices:** `quoteBooking` and `ensurePriced` (`src/lib/order-pricing.ts:225`, `:86`) and `src/lib/pricing.ts`.
- **Order field history:** `src/lib/order-field-history.ts` (switch `orderFieldHistoryOn`): who changed which field, old
  and new.
- **Driver work:** `src/app/admin/deliveries/actions.ts` (Delivered / Picked Up, photos, stages, signature), with
  `src/lib/delivery-photos.ts`, `src/lib/delivery-signature.ts` (switch `signatureAtDelivery`, off),
  `src/lib/delivery-stages.ts`, `src/lib/unit-care.ts` (inspection and cleaning notes) and free navigation links in
  `src/lib/delivery-route.ts` (Google Maps and Waze links, no paid map service).

### The read-only catalog for apps

`GET /api/v1/catalog` (`src/app/api/v1/catalog/route.ts`, documented in `docs/catalog-api-v1.md`). Off unless you turn
on `siteCatalogApiOn`. It returns active categories and items through the public-column guard
(`src/lib/public-catalog.ts`): never stock counts, costs, notes or other customers' bookings. It saves nothing.

### How staff sign in today (`src/lib/auth.ts`)

- Each person has their own account; no shared driver login. Ways: password, texted code, emailed code or Google
  (`passwordLogin`, `verifyLoginCode`, `googleLogin`). Which roles may use which way is yours (`src/lib/sign-in-rules.ts`);
  drivers start with texted code only.
- A sign-in creates a session cookie (`hup_admin`) that ends after the hours you set, or stays on a device you chose to
  keep signed in (per role, `src/lib/keep-signed-in.ts`; kept devices can be signed out after N unused days).
- Two-step sign-in with an authenticator app (`src/lib/two-step.ts`, switch `mfaRequiredOn`) for the Owner and any role
  ticked "Must Use Two-Step Sign-in".
- You can sign a person out everywhere (`revokeSessions`), and wrong tries lock the account.
- Permissions: `requireStaff` / `requireOwner` in `auth.ts` and the role ticks in `src/lib/permissions.ts` and
  `src/lib/staff-perms.ts`. A Delivery login sees and acts on only its own stops (`isMyStop`, `src/lib/drivers.ts`).

## 2. Driver and staff app (future, internal)

### What it would ask the server for

| App screen | Server piece it would call | Exists today? |
|---|---|---|
| Today's stops, in route order | The Deliveries screen query (`src/app/admin/deliveries/page.tsx`) | Yes, as a page; not as an API |
| One stop: address, contact, items, notes, checklist | `getOrderWithItems` (`src/lib/orders.ts`) plus `driverNotes` | Yes, but it returns money fields too |
| Mark Delivered / Picked Up | `markDoneAction` with the same checks: own stop, photo if required, signature if required, balance rule, day rule, allowed status | Yes, as a screen action |
| Add photo | `saveDeliveryPhoto` | Yes |
| Customer signature (only if you switched it on and approved the words) | `saveSignature` | Yes |
| Stages (Accepted, Loaded, Arrived, Returned) and Problem reports | `recordStage` | Yes |
| Inspection and cleaning notes for a unit | `recordCare` (`src/lib/unit-care.ts`) | Yes |
| Navigation | Google Maps / Waze links (`src/lib/delivery-route.ts`) | Yes, free |

Pickup never makes equipment bookable again by itself when your switch `requireReturnInspection` is on: a unit waits for
"Inspected". The app would follow the same rule because it would use the same code.

### How it would sign in

The same staff accounts, roles and ticks, the same sign-in ways and the same two-step sign-in. No new kind of account.
For an installed app, the sign-in would give the phone a time-limited access pass (for example a shift's worth of
hours, your number), which you can cancel from Admin with the existing "sign out everywhere".

### What is missing

1. **A staff API**, versioned, under `/api/v1/staff/...` (stops for today, one stop, mark done, photo, stage, care note),
   returning plain JSON and running exactly the same permission checks as the Admin screens. Behind a switch that
   starts off (`apiV1On`, plan item WF-8).
2. **One shared "mark stop done" service.** Today `markDoneAction` does its own status update instead of calling
   `setOrderStatus`. It works, but the app and the screen should call one function so the rules can never drift apart.
3. **Driver view without money.** Drivers must never receive prices, balances or payment details (Driver spec p2, p7;
   plan WF-38). Today the screen hides them; the data itself should be trimmed on the server before any app gets it.
4. **No double counting when offline.** A phone with bad signal may send "Delivered" twice. Each change needs a one-time
   key from the phone (an "idempotency key") so the second copy is ignored, and an order version number (plan WF-13) so
   an old offline change never overwrites a newer office change, such as a cancellation (Driver spec p5 §14).
5. **Photo details:** a photo type (delivery, setup, damage, pickup) and an upload id from the phone, so a retried
   upload is saved once (plan ED-5).
6. Later and smaller: an event list the app can poll or be notified from (plan CR-26), re-confirming identity before
   sensitive actions (ED-2), and job accept/decline (Driver spec p2 §6).

### Hark's option: a phone web app (recommended starting point; your decision, Q-5)

A page of the existing site, opened on the phone and saved to the home screen. It looks like an app, uses the phone's
camera for photos, and needs no Apple or Google account, no store review and no fee. The Deliveries screen already
works on a phone, so this is mostly packaging. Limits: offline use and notifications work but are weaker than a store
app (iPhone notifications need iOS 16.4 or later and the page saved to the home screen). A store app can still come
later on the same staff API.

## 3. Customer app (future)

Your rule: nothing below is built. "Exists" means the backend piece is already there for the website or the phone.

| What the Customer App spec asks for | Status |
|---|---|
| Customer accounts, sign-in, password reset, account recovery (p1-2 §2) | **Needs Abraham's decision; not built** (Q-6) |
| Organization accounts with several contacts (p2 §2) | **Needs Abraham's decision; not built** |
| Home screen: logo, browse rentals, call button, notices (p1 §3) | Exists: catalog API, `src/lib/announcements.ts`, phone number |
| View my inquiries or bookings after login (p1 §3) | **Needs Abraham's decision; not built** (customer access to records) |
| Catalog with photos, sizes, descriptions, no internal data (p1-2 §4) | Exists: `/api/v1/catalog` with the public-column guard |
| Showing prices and availability (p2 §4) | Prices: exists, controlled by your price setting. Live availability shown to customers: **needs Abraham's decision; not built** |
| Option A: catalog and inquiry only (p2 §5) | Exists on the website side: inquiry forms make a lead only (`src/lib/inquiries.ts`, off by default; Website's section) |
| Option B: request-to-book, staff confirm (p2 §5) | **Needs Abraham's decision; not built** (Q-4) |
| Option C: full self-service booking and payment (p2 §5) | **Needs Abraham's decision; not built** (Q-4, Q-7) |
| Inquiry form fields: date, address, items, notes, consents (p2 §6) | Exists as the website inquiry forms (Website's section) |
| Same availability engine, no double booking (p2-3 §7) | Exists (section 1) |
| Quotes, quote status, accept or decline online (p3 §8) | **Needs Abraham's decision; not built** (customer access to records) |
| Status words for customers (p3 §8) | Later, only if an app is approved; the words need your approval (CA-3) |
| Payments in the app (p3 §9) | **Needs Abraham's decision; not built.** Moves money: not planned |
| View and sign documents, invoices, receipts (p3 §10) | **Needs Abraham's decision; not built** (customer access to records) |
| Profile, saved addresses, order history (p4 §11) | **Needs Abraham's decision; not built** (customer access to records) |
| Texts and emails about an order; promo text rules (p4 §12) | Exists for phone and Admin orders (consents, STOP, quiet hours, yearly cap). App push messages: decision later |
| Call button, callback request, FAQ (p4-5 §13) | Exists: phone line, inquiry form, FAQ page |
| Cancel or reschedule request in the app (p5 §14) | **Needs Abraham's decision; not built** (needs a customer login) |
| Admin switches for each app feature (p5-6 §17) | The switch pattern exists (All Settings); app switches only if approved |
| App analytics (p6 §18) | **Needs Abraham's decision; not built** |

## 4. Gaps, in priority order

None of these moves money. Each is backend only, behind a switch that starts off, and none adds anything customers see.

| # | What | Why | Risk | Size | Abraham's decision? |
|---|---|---|---|---|---|
| 1 | One shared "mark stop done" service used by the Deliveries screen and any future app | Today the screen has its own copy of the status update; two copies can drift | Low: same checks, moved not changed | Small (1 day) | No |
| 2 | Driver data trimmed on the server (no prices, balances, payment fields) | Driver spec p2, p7; must hold before any app gets data | Medium: a missed field would leak money data, so a test walks every field | Small to medium (1-2 days) | Yes, which fields a driver sees (Driver spec p7 §22) |
| 3 | Staff API `/api/v1/staff/...` (stops, stop, mark done, photo, stage, care note), JSON, same permission checks, switch off | The one thing an app actually calls | Medium: a new door into the system; off by default and staff-only | Medium (3-5 days) | Covered by your phase plan approval (WF-8) |
| 4 | Order version number and one-time keys for changes sent from a phone | Bad signal must not double-record or undo an office change | Medium: touches every order save (WF-13) | Medium (2-3 days) | No (warn or lock on conflict is D-6) |
| 5 | Photo type and upload id on `delivery_photos` | Retried uploads saved once; photos sorted by kind | Low | Small (half a day) | No |
| 6 | Time-limited app access pass and re-confirm before sensitive actions | Lost phone, shared phone | Low: builds on today's sessions | Small to medium (1-2 days) | Yes, how many hours, and offline data retention |
| 7 | Event list for "new job" and "job changed" | Needed for notifications later | Low | Medium (2 days) | Yes, notification wording |
| 8 | Customer status words mapped from internal statuses | Only if a customer app is ever approved | Low | Small | Yes (customer-facing wording) |

Not planned at all without your yes: customer accounts, customer access to records, request-to-book, self-service
booking, in-app payments.

## 5. Costs

Nothing here is signed up for. Prices below are the publicly listed ones as of my knowledge; check before deciding.

| Item | When needed | Price |
|---|---|---|
| Phone web app (Hark's option) | Driver app, option A | $0. No store account |
| Apple Developer Program | Only for an iPhone store app | $99 per year (check current price) |
| Google Play developer registration | Only for an Android store app | $25 one time (check current price) |
| Push notifications | If notifications are wanted | $0 with standard web push, Apple's push service or Google Firebase Cloud Messaging. Paid push companies are not needed |
| Navigation links | Today | $0: Google Maps and Waze links, no key |
| Automatic route ordering or maps inside the app | Only if wanted | Paid per use above a monthly free amount (Google Maps Platform routes and maps; check current price). Not planned |
| Masked calling from driver to customer | Only if wanted (Driver spec p4 §12) | Twilio per-minute and number fees (check current price). Not planned |
| Extra photo storage | Grows with photos | Cloudflare R2 free tier today (10 GB; check current limits) |
| Hosting | Extra API traffic | Vercel Hobby today; Pro is $20 per member per month (plan CR-31, already your decision) |

## Decisions for you

1. Driver app type: phone web app (Hark's suggestion, free), cross-platform store app, or native apps (Q-5).
2. Which fields a driver may see, and how long an app stays signed in and keeps offline data (gaps 2 and 6).
3. Customer app: whether it is wanted at all, and if so option A, B or C (Q-4), accounts (Q-6), and whether customers
   may see availability, quotes, documents or their history. Until you decide, none of it is built.

## Technical appendix

**Staff API shape (proposal, gap 3).** Base `/api/v1/staff`, JSON only, `Cache-Control: no-store`, refused with 404 while
`apiV1On` is off. Auth: the existing session (cookie for the web app; `Authorization: Bearer <token>` for a store app,
the token stored hashed in `admin_sessions` like today's cookie, with its own shorter expiry). Every handler starts with
`requireStaff([...])` and the same `can()` tick the matching Admin screen uses, and a Delivery role is limited by
`isMyStop`. Two-step state is honored (`twoStepState` pending = 401).

| Method and path | Calls |
|---|---|
| `GET /stops?date=YYYY-MM-DD` | Deliveries screen query, trimmed to the driver view (gap 2) |
| `GET /stops/{orderId}/{delivery\|pickup}` | `getOrderWithItems` through the driver view, `photosFor`, `stageOf` |
| `POST /stops/{orderId}/{stop}/done` | Shared done service (gap 1): `checkStatusChange`, compare-and-set on status, `recordStage`, `assignUnits`, `audit_log` |
| `POST /stops/{orderId}/{stop}/stage` | `recordStage` (accepted, loaded, arrived, returned, problem with note) |
| `POST /stops/{orderId}/{stop}/photos` | `saveDeliveryPhoto` (+ `photo_type`, `client_upload_id`) |
| `POST /stops/{orderId}/signature` | `saveSignature`, only while `signatureAtDelivery` is on and the words are approved |
| `POST /units/{unitId}/care` | `recordCare` (cleaned, inspected, repair) |

**Offline safety (gap 4).** New table `api_idempotency (key text primary key, user_id, route, request_hash, response
jsonb, created_at)`; a repeated key returns the saved response. Writes also carry `If-Match: <orders.version>`; a stale
version returns 409 with who changed it and when, and the app asks the driver or office to review (Driver spec p5 §14).
Device time of the original action is kept in the audit row as `client_at`.

**Schema additions (all nullable or defaulted, no data rewrite):** `orders.version integer default 0`,
`delivery_photos.photo_type text`, `delivery_photos.client_upload_id text unique`, `api_idempotency`, and later an
`events` outbox (`id, kind, entity, payload, created_at`) for polling or push.

**Not in scope, by rule:** any customer-facing auth, customer record endpoints, booking or hold endpoints for
customers, and any endpoint that charges, refunds or moves money. `/api/v1` scopes stay staff-only (CA-2).

**Tests to add with the build:** every staff endpoint with every role (WF-38 walk), driver responses contain no money
keys, a repeated idempotency key records once, a stale version is refused, `apiV1On` off returns 404, pickup with
`requireReturnInspection` on leaves the unit unavailable.
