# Extra check Q, Sat Nov 28, 2026, evening (Hark for Abraham), session branch `claude/exciting-fermat-807nnf`

Admin pages no earlier list covered: Discounts, Offers, Delivery settings, Messages, Compliance, Design, Status
(their actions and the `src/lib` code behind them). Checked against live `258a606`.

**Paused by claude/exciting-fermat-807nnf (Abraham's order, Nov 28, 7:18 PM ET).** Done: Discounts, Offers, Delivery settings, Messages, Compliance, Status (no bugs found beyond Q1). Not yet read closely: the Design page.

Status key: **FIXED (commit)** · **OPEN** · **DECISION** (waits for Abraham).

## Items

- **Q1 (low). Admin searches took % and _ as wildcards** ("%" matched every text, "a_b" matched "axb"): Messages,
  Customers, Search everywhere, Inbox, Sent and the Calls name search (`src/lib/messages.ts`, `customers/page.tsx`,
  `src/lib/search.ts`, `src/lib/inbox.ts`, `src/lib/inbox-folders.ts`, `src/lib/admin-queries.ts` recentCalls).
  Fixed on claude/exciting-fermat-807nnf (93ec94e); the same bug is Admin bug 1 (claude/sharp-ptolemy-0g42pp 993884c), which is the copy merged to live (Dec 1, 2026).

- **Q2 (low). The Design page, read closely (Admin session, claude/sharp-ptolemy-0g42pp, Dec 1, 2026)**: a design
  preview with sample data only; it reads and changes nothing (no database, no server action, every button
  disabled) and is behind the staff sign-in. Found: the browser tab title and the Settings tile link said "Staff
  screens (preview)" while the heading says "Staff Screens (Preview)" (Title Case rule). **FIXED** (tab title and link
  in Title Case, tab never indexed). Test `extra-check-q-design`. Noted, not changed: the sample Phone box's grey hint
  is the business's real texting line, (845) 415-7585 (disabled, staff only).
- **Extra check Q is now complete** (every page on its list read).

## Open decisions for Abraham
