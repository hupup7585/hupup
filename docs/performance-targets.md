# Performance targets and the load test (CR-B141, Dec 3, 2026)

Measurable speed targets for launch, and how each one is measured. **Every number below is a proposal waiting for
Abraham's OK** (marked "For Abraham"). Nothing here costs money: every measurement uses a free script in this repo or
Vercel's free request logs. Nothing on the website changes because of this document.

p50, p95 and p99 mean: half, 95 out of 100, and 99 out of 100 requests answer at least this fast.

## The targets

| What | Target (proposed) | How it is measured | For Abraham |
|---|---|---|---|
| Home page on a phone-sized screen (full load) | 3 seconds or less | `npx tsx scripts/page-speed.ts <site> 3` (Playwright iPhone 13, free). The Admin setting `pageLoadTargetSeconds` holds the target; blank today | 2 or 3 seconds? |
| Item pages (`/rentals/<item>`) on a phone-sized screen | 3 seconds or less | The same speed check (add item pages with the page list in `src/lib/page-speed.ts` if wanted) | Same as home? |
| Pages under load (server answer, 5 at a time) | p95 1.5 s, p99 3 s | `npx tsx scripts/load-test.ts <site>` (below) | Yes |
| Read-only routes under load (`/api/health`, the public catalog) | p95 0.5 s | The load test | Yes |
| Errors under load | 1% or less | The load test | Yes |
| Availability check (New Booking date and items, website date check) | p95 0.8 s | Vercel request logs for the Admin New Booking page actions and the website availability step (free, last hour kept on Hobby); locally, the same steps in `next start` with the browser's network panel | Yes |
| New Booking save (Book It) | p95 2.5 s | Vercel request logs for the `/admin/pos` save; it includes pricing and the payment link, so it is slower than a read | Yes |
| Phone webhook (`/api/voice/*`, every step of a call) | p95 1.5 s, p99 3 s, never over 5 s | Vercel request logs filtered to `/api/voice`; locally `npx tsx scripts/simulate-call.ts` against `next start` with a local database (test data only). Twilio gives up after about 15 seconds, so 1.5 s leaves a wide margin and callers never hear a gap | Yes |
| Cron jobs | Each run 20 s or less (frequent jobs, every 3 hours through the free Cloudflare scheduler); the daily Vercel job (`/api/cron/release-holds`, with the Sunday backup email) 45 s or less | Each job run's start and finish time (the `job_runs` table: `finished_at - started_at`, shown under System Status > Jobs), and Vercel request logs. The routes allow at most 60 seconds (`maxDuration`); the targets keep a safe margin under that | Yes |

## The load test (free)

```
npx tsx scripts/load-test.ts                                   # a local `next start` on http://localhost:3000
npx tsx scripts/load-test.ts https://<preview>.vercel.app --requests 300 --concurrency 10
npx tsx scripts/load-test.ts https://hupupattractions.com --i-know-this-is-production   # only with Abraham's OK
```

- Uses Node's own `fetch` with a small pool (default 200 requests, 5 at a time; at most 5,000 and 50). No outside
  service, no new dependency, nothing paid.
- **Refuses the live site** (`hupupattractions.com` and its subdomains, plus any host in `LOAD_TEST_PRODUCTION_HOSTS`)
  unless `--i-know-this-is-production` is passed. Previews are not built today (docs/vercel-rules.md), so the usual
  target is a local `npm run build && npm start`.
- **Read only.** It calls only GET routes from `ROUTES` in `src/lib/load-test.ts`: the home page, up to 5 item pages
  linked from it, `/api/health` and the public catalog (`/api/v1/catalog`; it answers "not available" while its
  switch is Off and is then left out, not counted as an error). It never calls booking, payment, phone, text, email,
  cron or Admin routes, never creates an order and never sends a message (`tests/crb141-load-test.test.ts` checks it).
- Prints p50, p95 and p99 and the error rate for pages and for read-only routes, marks each target ok or OVER, and
  exits with 1 when a target is missed.
- Targets: the defaults above, or `--targets "page p95: 1500, page p99: 3000, api p95: 500, errors: 1"`. The Admin
  setting **Load Test: Targets** (`loadTestTargets`, blank = these defaults) keeps the agreed numbers in one place; it
  is passed to the script by hand, the same way `pageLoadTargetSeconds` is passed to the speed check (the scripts run
  outside the site and do not read the database).

## Before launch

1. `npm run build && npm start` with a copy of the data (never the live database for writes; the load test only reads).
2. `npx tsx scripts/page-speed.ts http://localhost:3000 3` and `npx tsx scripts/load-test.ts`.
3. Check the availability, New Booking and phone numbers in the request logs after a normal day.
4. Note the results next to each target and send them to Abraham.

The availability, New Booking and phone targets are not part of the load test on purpose: they write (holds, orders,
call sessions) or need Twilio's signature, so they are measured from real use and from local test runs only.
