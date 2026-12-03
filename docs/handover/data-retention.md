# How Long Data Is Kept

Phase 1 item O28 (Complete Rental System p16 "retention"; Website-First p9 §14). Written by hand from the code and
settings; keep it true when either changes. Nothing here deletes anything: it records what the system does today.

| Data | Kept | Set where |
| --- | --- | --- |
| Customers, orders, payments, invoices, books entries | Kept (never removed by the system) | — |
| Text messages (in and out) and texting consent records | Kept (consent proof must stay) | — |
| Voicemails moved to Deleted | Erased 30 days after deleting (audio and words) | System Status > Jobs, "voicemailKeepDays" |
| Error log | 60 days | Code (`src/lib/error-log.ts`) |
| Old catalog photos no longer used | Listed for clean-up after 30 days | All Settings, "storageOldPhotoDays" |
| Raw copies of info@ emails | Listed for clean-up after 90 days (the filed copy stays) | All Settings, "storageRawCopyDays" |
| Backups kept in storage | The last N weeks (blank = by email only, as today) | All Settings, "backupKeepWeeks" |
| Sign-in codes | 10 minutes, used once | Code |
| Staff sign-in log and devices | Kept | — |
| Email delivery notices (bounces, spam) | Kept; "Clear This Address" adds a row, never deletes | System Status |

## Open questions for Abraham
- Should old texts, call records or voicemails that were never deleted be erased after some years? Today: kept.
  To help decide, System Status can show how many are older than N years (All Settings, "retentionReviewYears";
  0 = off, the default). It is a count only.
- Should a customer's data be removed on request? Today there is no self-service and no removal; a request is
  handled by hand (see `incident-plan.md`, privacy requests). A privacy-request log (O29) is built and off by default
  (All Settings, "privacyRequestLogOn"; page /admin/privacy-requests, Owner only): it logs each request, its due date
  ("privacyRequestDueDays", 45 until decided) and when it was done. It deletes nothing; how removal works with orders
  and the books that must be kept is still the open question.
