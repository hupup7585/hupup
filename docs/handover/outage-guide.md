# Outage Guide

Phase 1 item O31 (Website-First p9 §14; Complete Rental System p16). What to check when the website, the phone line,
texts or emails stop working. Read only steps first; nothing here costs money.

| What stops | Check first | Then |
| --- | --- | --- |
| Website not answering | `/api/health` (says database ok or not). Uptime emails, if on (All Settings, "Email me when the website stops answering"). | Vercel deployment list: is the newest one READY? Neon: is the database awake and under its limit (System Status, Database Size, if on)? |
| Phone line silent | Twilio console: the number's webhook errors. | `/api/health`; the phone menu needs the website. Calls still reach Twilio's fallback if one is set. |
| Texts not sending | System Status blockers (A2P, Messaging Service ID). Emergency pause off? Test window (texts to test numbers only) off? | Twilio console: message log errors. |
| Emails not sending | Emergency pause off? Email test address blank? Email Delivery Problems section. | Resend dashboard: domain verified; Email Domain Check (SPF, DKIM, DMARC), if on. |
| Timed jobs not running | System Status > Timed Jobs: last run times. | The free Cloudflare scheduler (`docs/cloudflare-scheduler.md`) and the daily Vercel cron. |
| Card payments failing | System Status blockers; the payment page's own message. | Sola (and Stripe backup, if on) dashboards. Never retry a charge by hand. |

During an outage, customers can still call (845) 777-7585; staff take the order by hand and enter it once the system
is back (Paper Order Import, CR-17: the staff runbook is `docs/outage-runbook.md`).
