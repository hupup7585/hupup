/**
 * Website-First Master Developer Specification (p2 rule 4, p7, test 15): "Separate test and live credentials" and
 * "Preview deployments must never use ... live payment credentials". The keys live in Vercel, not in the code, so this
 * only reports what this deployment holds. It never shows a key's value, only its name and whether it looks like a live
 * or a test key. Read only; nothing changes.
 */
export type KeyWarning = { key: string; problem: string };

const SOLA_KEYS = ["SOLA_API_KEY", "SOLA_IFIELDS_KEY", "SOLA_PHONEPAY_PIN", "SOLA_PAYMENTSITE_NAME"] as const;
const STRIPE_KEYS = ["STRIPE_SECRET_KEY", "STRIPE_REFUNDS_KEY", "STRIPE_PHONE_KEY", "STRIPE_RESTRICTED_KEY"] as const;

/** "live", "test" or null (not set or not a Stripe-style key). */
export function stripeKeyKind(value: string | undefined): "live" | "test" | null {
  const v = (value ?? "").trim();
  if (/^(sk|rk)_live_/.test(v)) return "live";
  if (/^(sk|rk)_test_/.test(v)) return "test";
  return null;
}

/** The problems with this deployment's payment keys (empty = nothing to report). */
export function paymentKeyWarnings(env: Record<string, string | undefined> = process.env): KeyWarning[] {
  const where = env.VERCEL_ENV ?? "";
  const out: KeyWarning[] = [];
  const stripeNames = Object.keys(env).filter((k) => k.startsWith("STRIPE_") && /KEY$/.test(k));
  const allStripe = [...new Set([...STRIPE_KEYS, ...stripeNames])];
  if (where === "preview") {
    for (const k of SOLA_KEYS) if ((env[k] ?? "").trim()) out.push({ key: k, problem: "The preview site has a Sola setting. Sola has no separate test account here, so a payment on the preview site can charge a real card." });
    for (const k of allStripe) if (stripeKeyKind(env[k]) === "live") out.push({ key: k, problem: "The preview site has a live Stripe key. Use a test key (sk_test_) on the preview site." });
  }
  if (where === "production") {
    for (const k of allStripe) if (stripeKeyKind(env[k]) === "test") out.push({ key: k, problem: "The live site has a Stripe test key, so payments through it are not real." });
  }
  return out;
}
