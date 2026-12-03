# Services and Costs

Phase 1 item O60 (Website-First p10 "services list"; Complete Rental System p18 §23). Every outside service the system
uses, the plan it is on, and what would cost money. Names of keys are in `environment-variables.md`; values live in
Vercel only. Prices change: check the provider's page before any decision. Nothing here is bought or upgraded without
Abraham's OK.

| Service | Used for | Plan today | What costs money |
| --- | --- | --- | --- |
| Vercel | The website, Admin, the phone menu's web side | Hobby (free): 100 deployments a day, daily cron only | Pro (about $20 a month) only if limits are reached; not planned |
| Neon | The database | Free (1 GB as used in the code) | A paid plan for more space or point-in-time restore; not planned |
| Cloudflare Workers | The scheduler that calls the site every 5 minutes, uptime emails | Free | Nothing at today's use |
| Twilio | Phone line, texts, recordings, speech to text | Pay as you go | Every call minute, text and picture text; speech to text after the free minutes. Campaign cost is shown before sending |
| Resend | All emails | Free tier | Pro (about $20 a month) only past the free daily or monthly limit |
| Sola | Card payments | Per-sale fees | Each card sale |
| Stripe (backup, off unless turned on) | Backup card payments | Per-sale fees | Each card sale while on |
| Google Maps (off unless turned on) | Address look-ups | Free monthly credit | Look-ups past the credit |
| Google Text-to-Speech | Phone prompts | Free monthly characters | Past the free characters |
| GitHub | The code | Free | Nothing |

## Switches that could cost money
Each is Owner only and off unless Abraham turned it on: code switches marked "costs" in Settings > Features (calling a
customer back from voicemail, speech to text, Twilio scheduling), Google Maps look-ups, the Stripe backup.

## Budget alerts (plan O60)
With "budgetAlertsOn" (All Settings > System, off by default) the Owner gets one email per service at 50%, 75% and 90%
each month: the database against the free 1 GB, emails against Resend's free 3,000 a month, and texts against the
monthly dollar amount in "textBudgetDollars" (blank = no text alert). Nothing is stopped or bought by these emails.
