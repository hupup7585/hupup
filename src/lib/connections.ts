/**
 * O21 (Phase 1; Website-First p9 "integrations panel"): which outside services are connected, from the names of the
 * keys in Vercel only (set or not set; a value is never read out or shown). For System Status, setting
 * "connectionsPanelOn" (off = today).
 */
export type Connection = { service: string; use: string; keys: string[]; set: number };

const SERVICES: { service: string; use: string; keys: string[] }[] = [
  { service: "Database (Neon)", use: "Everything", keys: ["DATABASE_URL"] },
  { service: "Twilio", use: "Phone line and texts", keys: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID"] },
  { service: "Resend", use: "Emails out, delivery notices", keys: ["RESEND_API_KEY", "EMAIL_FROM", "RESEND_WEBHOOK_SECRET"] },
  { service: "Inbound email", use: "info@ emails into Admin", keys: ["INBOUND_EMAIL_SECRET"] },
  { service: "Sola", use: "Card payments", keys: ["SOLA_API_KEY", "SOLA_PAYMENTSITE_NAME"] },
  { service: "Stripe (backup)", use: "Backup card payments", keys: ["STRIPE_READ_KEY", "STRIPE_WEBHOOK_SECRET"] },
  { service: "Google sign-in", use: "Staff sign-in with Google", keys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] },
  { service: "Google Maps", use: "Address look-ups (if on)", keys: ["GOOGLE_MAPS_API_KEY"] },
  { service: "Google Text-to-Speech", use: "Phone prompts", keys: ["GOOGLE_TTS_API_KEY"] },
  { service: "Cloudflare R2", use: "Stored files and backups", keys: ["R2_BUCKET", "R2_KEY"] },
  { service: "Scheduler", use: "Timed jobs", keys: ["CRON_SECRET"] },
  { service: "Sign-in signing key", use: "Sign-in, signed links", keys: ["AUTH_SECRET"] },
];

export function connections(env: Record<string, string | undefined> = process.env): Connection[] {
  return SERVICES.map((s) => ({ ...s, set: s.keys.filter((k) => Boolean(env[k]?.trim())).length }));
}
