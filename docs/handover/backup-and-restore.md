# Backup and Restore Guide

Phase 1 item O24 (Website-First p2 rule 6 and p9 §14; Complete Rental System p16 and p18 §23). Written by hand; keep it
true when the backup code changes.

## What is backed up
- Every table in the database, as one compressed file (`hupup-backup-<date>.json.gz`). Keys, passwords and sign-in
  codes are never in it.
- How often: weekly on the Owner's backup day (Abraham's decision, item 70), or daily (All Settings, System,
  "Backups: how often"). Never on Shabbos or Yom Tov; it waits for the next open day.
- Where: by email to the Owner (today), or kept in storage for the last N weeks (Backups settings). It can also be
  locked with BACKUP_PASSWORD.
- Check (optional, off by default): "Backups: check each backup right after it is made" reads the file back and
  compares every table's rows. A file that does not match is never sent, and the problem shows in System Status.

## How to restore (free)
1. In Neon, create a new branch with no data, or a new empty database (free plan). Never restore into the live
   database.
2. Point a terminal at it: `DATABASE_URL=<the new database> npm run db:migrate`.
3. Restore: `DATABASE_URL=<the new database> npx tsx scripts/restore-backup.ts hupup-backup-<date>.json.gz`.
   A locked backup also needs `BACKUP_PASSWORD=<the password>`.
4. Read the output: each table says "restored N rows" or "skipped" with the reason.
5. Set the keys again by hand in that copy's settings (they are never in a backup).
6. Check it: open the copy, look up three recent orders and one customer, and compare with the live site.

## Known gap (open question for Abraham)
A new database gets a few starter rows from its migrations, in these tables: app_settings, audit_log,
book_categories, categories, paid_services, products, recording_slots and staff_roles. The restore never overwrites,
so in step 3 those eight tables keep their starter rows instead of the backup's (the restored site would show the starter catalog
and settings). Every other table restores exactly; this is proven by `tests/o24-backup-restore.test.ts`.
Built meanwhile (no answer needed): after step 3, the restore compares each of those tables with the backup and
prints, per table, the rows only in the backup, only in the new copy, and different (read-only). Adding
`--add-missing` to the step 3 command also adds the backup's rows that are not there at all; it never overwrites or
deletes a row (`tests/o24-backup-compare.test.ts`). The rows shown as different are fixed by hand.
Options for Abraham:
- (a) A guarded "fresh" restore that clears those starter rows first, and refuses on any database that has
  customers, orders, payments, texts, books entries or calls.
- (b) A way to create the empty database without the starter rows.
- (c) Keep as is and fix those eight tables by hand after a restore.

## Recovery targets (open question for Abraham)
- (a) Weekly backup: up to a week of work could be lost, back within a day (today).
- (b) Daily backup: up to a day lost, back within a day. Free.
- (c) Shorter, with Neon's point-in-time restore (prices checked Dec 3, 2026 on neon.com; check again before any change):
  - Free plan (today): Neon already keeps up to 6 hours of history (up to 1 GB of changes), at no cost. A mistake
    found within 6 hours can be undone in the Neon console (Branches > Restore). Nothing to buy or turn on.
  - Launch plan (paid, not bought): up to 7 days of history at $0.20 per GB-month (Neon's example: about $1.40 a
    month for 1 GB of changes a day), plus database time at about $0.106 per compute-hour; no monthly minimum.
    Needs Abraham's yes.

## Restore test
Every test run restores a fresh backup into an empty test database and checks the rows
(`tests/o24-backup-restore.test.ts`). A manual drill (steps 1 to 6 above) is suggested once a quarter.
