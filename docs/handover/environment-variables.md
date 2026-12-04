# Environment Variables

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). Names only; the values live in Vercel (Settings > Environment Variables) and are never in the code.

| Name | Read in |
| --- | --- |
| ADMIN_EMAIL | app/api, lib/cancel-text-alert.ts, lib/catalog-send.ts, lib/config.ts, lib/email-auto-replies.ts, lib/inbound-quiet.ts, lib/inbox.ts, lib/refunds.ts, lib/running-late.ts, lib/stripe-ops.ts, lib/vm-privacy.ts, lib/voicemail.ts |
| ADMIN_PHONE | lib/config.ts, lib/ivr, lib/owner-alert-routes.ts, lib/payment-result.ts, lib/settings.ts, lib/vm-privacy.ts |
| ALLOW_PREVIEW_DB_WRITES | app/text-alerts |
| AUTH_SECRET | lib/auth.ts, lib/rental-terms.ts, lib/two-step.ts |
| BACKUP_PASSWORD | app/admin, app/api |
| CRON_SECRET | app/api, lib/cron-auth.ts |
| DATABASE_URL | app/admin, lib/db |
| DB_IDLE_MS | lib/db |
| DB_POOL_MAX | lib/db |
| EMAIL_FROM | lib/email-dns.ts |
| FORWARD_PHONE | lib/config.ts |
| GOOGLE_CALENDAR_SA_JSON | app/admin, lib/google-calendar.ts |
| GOOGLE_MAPS_API_KEY | app/admin, lib/delivery-areas.ts |
| GOOGLE_MAPS_EMBED_KEY | app/admin |
| GOOGLE_STT_API_KEY | lib/speech-engine.ts |
| GOOGLE_TTS_API_KEY | app/admin, app/api, lib/config-versions.ts, lib/ivr, lib/phone-health.ts, lib/prompt-recordings.ts, lib/slot-voices.ts, lib/studio |
| HUP_CALENDAR_NOW | lib/clock.ts |
| HUP_SITE_ENV | components/site |
| IP_LIST_OFF | lib/ip-allow.ts |
| IVR_OPTION_PAUSES | lib/ivr |
| IVR_VOICE | lib/config.ts |
| NEXT_PUBLIC_HOTLINE_DISPLAY | lib/config.ts |
| NEXT_PUBLIC_HOTLINE_E164 | lib/config.ts |
| NODE_ENV | lib/config.ts, middleware.ts |
| PREVIEW_WRITE_GUARD | lib/preview-write-guard.ts |
| PUBLIC_BASE_URL | lib/config.ts |
| PUBLIC_SITE_URL | lib/config.ts |
| RESEND_API_KEY | app/api, lib/config.ts, lib/notify.ts |
| RESEND_WEBHOOK_SECRET | app/admin, app/api |
| RUN_WHILE_AWAKE_TEST | lib/cron-schedule.ts |
| SOLA_API_KEY | app/admin, lib/card-hold.ts, lib/refunds.ts, lib/saved-card.ts |
| SOLA_LISTEN_KEY | lib/feature-switches.ts |
| SOLA_PAYMENTSITE_NAME | app/admin, lib/card-hold.ts, lib/config.ts, lib/sola.ts |
| SOLA_PHONEPAY_PIN | app/admin, lib/ivr, lib/stripe-pay-voice.ts |
| SOLA_WEBHOOK_PIN | app/admin, app/api |
| STRIPE_DISPUTES_KEY | app/admin |
| STRIPE_READ_KEY | app/admin |
| STRIPE_REFUNDS_KEY | app/admin |
| STRIPE_WEBHOOK_SECRET | app/api |
| STT_STREAM_URL | lib/ivr |
| TWILIO_ACCOUNT_SID | lib/config.ts, lib/softphone.ts, lib/speech-to-text.ts, lib/studio, lib/twilio-client.ts, lib/vm-audio.ts, lib/voicemail.ts |
| TWILIO_API_KEY_SECRET | lib/softphone.ts |
| TWILIO_API_KEY_SID | lib/softphone.ts |
| TWILIO_AUTH_TOKEN | lib/config.ts, lib/http, lib/speech-engine.ts, lib/speech-to-text.ts, lib/studio, lib/twilio-client.ts, lib/vm-audio.ts, lib/voicemail.ts |
| TWILIO_MESSAGING_SERVICE_SID | app/admin, lib/catalog-send.ts, lib/sms.ts |
| TWILIO_PAY_ACCOUNT_SID | lib/stripe-pay-voice.ts |
| TWILIO_PAY_AUTH_TOKEN | app/api |
| TWILIO_PAY_SIP_PASSWORD | lib/ivr |
| TWILIO_PAY_SIP_USERNAME | lib/ivr |
| TWILIO_PHONE_NUMBER | app/admin, lib/click-to-call.ts, lib/ivr, lib/screen-keys.ts, lib/settings.ts, lib/sms-auto-replies.ts, lib/sms-inbound.ts, lib/sms.ts, lib/sola-phonepay.ts |
| TWILIO_TWIML_APP_SID | lib/softphone.ts |
| TWO_STEP_OFF | lib/auth.ts, lib/two-step.ts |
| VERCEL | lib/http |
| VERCEL_ENV | app/admin, app/api, app/catalog-actions.ts, app/page.tsx, app/text-alerts, lib/config.ts, lib/ivr, lib/preview-write-guard.ts, lib/sms.ts |
| VITEST | lib/cron-schedule.ts, lib/delivery-areas.ts, lib/ivr, lib/phonepay-watch.ts, lib/saved-card.ts, lib/settings.ts, lib/voicemail.ts |
