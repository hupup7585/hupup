# API Routes

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). Every address under /api, the methods it answers, and how it checks who is calling, read from each route file. There is no public API for customers (Abraham's rule): these serve the website, Admin, the phone line, payment and email providers, and the scheduler.

| Address | Methods | Caller check |
| --- | --- | --- |
| /api/admin/activity/export | GET | staff sign-in |
| /api/admin/backup/excel | GET | staff sign-in |
| /api/admin/backup | GET | staff sign-in |
| /api/admin/backup/stored | GET | staff sign-in |
| /api/admin/bookings-by-date/export | GET | staff sign-in |
| /api/admin/books/disaster-export | GET | staff sign-in |
| /api/admin/books/export | GET | staff sign-in |
| /api/admin/books/files-backup | GET | staff sign-in |
| /api/admin/books/month-end | GET | staff sign-in |
| /api/admin/books/year-end | GET | staff sign-in |
| /api/admin/catalog-export | GET | staff sign-in |
| /api/admin/catalog-pdf/[id] | GET | staff sign-in |
| /api/admin/catalog-photo/[id] | GET | staff sign-in |
| /api/admin/chart-data | GET | staff sign-in |
| /api/admin/consent-evidence | GET | staff sign-in |
| /api/admin/customers/[id]/export | GET | staff sign-in |
| /api/admin/directory/export | GET | staff sign-in |
| /api/admin/export/[report] | GET | staff sign-in |
| /api/admin/inbox/file/[id] | GET | staff sign-in |
| /api/admin/inquiry-photo | GET | staff sign-in |
| /api/admin/mailchimp-export | GET | staff sign-in |
| /api/admin/message-files/[id] | GET | staff sign-in |
| /api/admin/music/[id] | GET | staff sign-in |
| /api/admin/new-alerts | GET | staff sign-in |
| /api/admin/order-changes/[id] | GET | staff sign-in |
| /api/admin/order-docs/[orderId] | GET | staff sign-in |
| /api/admin/orders.csv | GET | staff sign-in |
| /api/admin/photos/[id] | GET | staff sign-in |
| /api/admin/promo-pictures/[id]/original | GET | staff sign-in |
| /api/admin/pull-sheet | GET | staff sign-in |
| /api/admin/record-files/[id] | GET | staff sign-in |
| /api/admin/softphone-token | POST | staff sign-in |
| /api/admin/sola/transactions | GET | API key header |
| /api/admin/sola/void | POST | API key header |
| /api/admin/spoken/[id] | GET | staff sign-in |
| /api/admin/statement | GET | staff sign-in |
| /api/admin/studio/approve | GET | staff sign-in |
| /api/admin/studio/file/[id] | GET | staff sign-in |
| /api/admin/studio/list.csv | GET | staff sign-in |
| /api/admin/studio/music/[id] | GET | staff sign-in |
| /api/admin/studio/recording/[id] | GET | staff sign-in |
| /api/admin/tasks/export | GET | staff sign-in |
| /api/admin/terms-copy/[id] | GET | staff sign-in |
| /api/admin/voicemail/[id]/audio | GET | staff sign-in |
| /api/auth/google/callback | GET | Google sign-in (state check) |
| /api/auth/google | GET | Google sign-in (state check) |
| /api/catalog-photo/[...key] | GET | open (public) |
| /api/cron/frequent | GET | scheduler secret |
| /api/cron/release-holds | GET | scheduler secret |
| /api/cron/send-held-promotions | GET | scheduler secret |
| /api/email/events | POST | Resend signature |
| /api/email/inbound-raw | POST | inbound email secret |
| /api/email/inbound | POST | inbound email secret |
| /api/files/[id] | GET | signed link |
| /api/health | GET | open (public) |
| /api/media/delivery-photo/[id] | GET | signed link |
| /api/media/message-file/[id] | GET | signed link |
| /api/media/promo/[token] | GET | unguessable token |
| /api/music/[...key] | GET | open (public) |
| /api/pay-voice/[action] | POST | Twilio signature |
| /api/preview/email-sender-check | GET | staff sign-in |
| /api/sms/incoming | POST | Twilio signature |
| /api/sms/status | POST | Twilio signature |
| /api/sola/webhook | POST | Sola check |
| /api/stripe/backup-return | GET | signed link |
| /api/stripe/webhook | POST | Stripe signature |
| /api/studio-phone/[step] | POST | Twilio signature |
| /api/unsubscribe | POST | signed link |
| /api/v1/availability | GET | open (public) |
| /api/v1/catalog | GET | open (public) |
| /api/v1/staff/availability | GET | open (public) |
| /api/v1/staff/customers/[id] | GET | open (public) |
| /api/v1/staff/deliveries/[orderId]/[stop] | PATCH | open (public) |
| /api/v1/staff/deliveries | GET | open (public) |
| /api/v1/staff/events | GET | open (public) |
| /api/v1/staff/items | GET | open (public) |
| /api/v1/staff/orders/[id] | GET | open (public) |
| /api/v1/staff/orders | GET | open (public) |
| /api/v1/staff/quotes/[id] | GET | open (public) |
| /api/v1/staff/quotes | GET | open (public) |
| /api/visit | POST | open (public) |
| /api/visitor-city | GET | open (public) |
| /api/voice-audio/live | GET | signed link |
| /api/voice-audio/name | GET | signed link |
| /api/voice-audio/prompt/[id] | GET | signed link |
| /api/voice-audio/silence/[ms] | GET | open (public) |
| /api/voice-softphone | POST | Twilio signature |
| /api/voice-stt-audio | POST | open (public) |
| /api/voice-watch/phonepay | POST | signed link |
| /api/voice-watch/sola-listen | POST | Sola check |
| /api/voice/[action] | POST | Twilio signature |
| /api/voice/status | POST | Twilio signature |
| /api/voicemail/play/[id] | GET | signed link |
| /api/voicemail/r2 | GET | signed link |
