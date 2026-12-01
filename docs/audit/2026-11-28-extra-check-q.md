# Extra check Q, Sat Nov 28, 2026, evening (Hark for Abraham), session branch `claude/exciting-fermat-807nnf`

Admin pages no earlier list covered: Discounts, Offers, Delivery settings, Messages, Compliance, Design, Status
(their actions and the `src/lib` code behind them). Checked against live `258a606`.

**Paused by claude/exciting-fermat-807nnf (Abraham's order, Nov 28, 7:18 PM ET).** Done: Discounts, Offers, Delivery settings, Messages, Compliance, Status (no bugs found beyond Q1). Not yet read closely: the Design page.

Status key: **FIXED (commit)** · **OPEN** · **DECISION** (waits for Abraham).

## Items

- **Q1 (low). Admin searches took % and _ as wildcards** ("%" matched every text, "a_b" matched "axb"): Messages,
  Customers, Search everywhere, Inbox, Sent and the Calls name search (`src/lib/messages.ts`, `customers/page.tsx`,
  `src/lib/search.ts`, `src/lib/inbox.ts`, `src/lib/inbox-folders.ts`, `src/lib/admin-queries.ts` recentCalls).
  **FIXED**: the shared `likeContains` (extra check HD9). Test: extra-check-q-search (3 fail before, pass after).

## Open decisions for Abraham
