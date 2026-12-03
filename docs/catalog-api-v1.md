# Catalog API, version 1 (read only)

New plan P1-19 (Dec 3, 2026). For the future customer and employee apps; nothing uses it yet.

- Address: `GET /api/v1/catalog`
- Switch: Admin > All settings > Website: pages > "Catalog for the future apps" (`siteCatalogApiOn`), off by default.
  Off: `404 {"error":"not available"}`.
- On: `{ version: 1, categories: [...], items: [...] }`
  - category: id, name, description, emoji, imageUrl, sortOrder (active categories only)
  - item: id, categoryId, name, description, dimensions, imageUrl, sortOrder, price (active items in an active
    category, not in Garbage)
  - price is the same words the website shows under the price setting (`sitePriceDisplay`), or null (no price shown, or no price saved: an item at $0 never shows "$0"; in the call words setting it shows the call words).
- Never included: count owned, shared-stock group, cost, internal or phone-only words, bookings, customers.
- Read only: no other method; nothing is saved. Not cached, not indexed.
- A breaking change gets a new version address (`/api/v1/...` stays as it is).

# Partner availability, version 1 (read only, keys)

New plan difference 6 (Dec 3, 2026). Built as a switch, Off (today: no outside system reads our data). Free.

- Address: `GET /api/v1/availability?item=<item number>&date=<YYYY-MM-DD>` with header `X-Api-Key: <partner key>`
- Switches: Admin > All settings > Website: pages > "Partner access" (`siteApiPartnersOn`), the partner list
  (`siteApiPartners`, one `partner name | key` per line, key 24 to 100 letters, digits, - or _) and the hourly limit
  per key (`siteApiPartnerPerHour`, 120).
- Off: `404 {"error":"not available"}`. Wrong or missing key: `401`. Over the limit: `429`. Bad item or date: `400`.
  Item not active or in Garbage: `404`.
- On: `{ version: 1, item, date, status: "free" | "booked" }`, the same guide as the item page's Check a Date box
  (any error answers "booked"). Never a count, price, customer or booking. Dates from today up to a year ahead.
- Deleting a partner's line ends its access at once.
