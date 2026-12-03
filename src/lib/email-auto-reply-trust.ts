/*
 * Who gets an email automatic reply from info@ (Q64, Hark for Abraham, Dec 2, 2026, 8:20 PM ET: "Email auto-reply on
 * info@ only for trusted senders"). Abraham has not picked yet, so every answer is built and he flips one selector on
 * Settings > Automatic Replies (or All Settings). Until he picks it stays "real": exactly today (the From line must be
 * the real sender, checked in inbox.ts; automatic senders and our own address are never answered).
 *  - real:      today; anyone whose From line is the real sender
 *  - signed:    only when the receiving server says the sender's own domain passed DKIM or DMARC (cannot be faked)
 *  - customers: only an address we already have on a customer record
 *  - list:      only the addresses and domains the Owner lists (emailAutoReplyTrusted)
 *  - off:       no email automatic replies at all (the built-in Catalog reply has its own switch)
 */
export const TRUST_KEY = "emailAutoReplyWho";
export const TRUST_LIST_KEY = "emailAutoReplyTrusted";
export const TRUST_CHOICES = ["real", "signed", "customers", "list", "off"] as const;
export type Trust = (typeof TRUST_CHOICES)[number];
export const TRUST_LABELS: Record<Trust, string> = {
  real: "Anyone whose email is really from them (today)",
  signed: "Only senders whose email server signs their emails (DKIM or DMARC)",
  customers: "Only email addresses of our customers",
  list: "Only the addresses and domains in the list below",
  off: "Nobody (email automatic replies are off)",
};

export function trustOf(raw: unknown): Trust {
  const v = String(raw ?? "").trim();
  return (TRUST_CHOICES as readonly string[]).includes(v) ? (v as Trust) : "real";
}

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;
const DOMAIN = /^@?([a-z0-9-]+\.)+[a-z]{2,}$/i;

export const trustedEntries = (raw: unknown) =>
  String(raw ?? "")
    .split(/[\n,;]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

/** One address (name@example.com) or domain (example.com or @example.com) per line, up to 200. Null = fine. */
export function checkTrustedList(raw: string): string | null {
  const list = trustedEntries(raw);
  if (list.length > 200) return "Up to 200 addresses and domains.";
  const bad = list.find((x) => !EMAIL.test(x) && !DOMAIN.test(x));
  return bad ? `"${bad}": write an email address (name@example.com) or a domain (example.com).` : null;
}

export function onTrustedList(sender: string, raw: unknown): boolean {
  const s = sender.trim().toLowerCase();
  const domain = s.split("@")[1] ?? "";
  if (!domain) return false;
  return trustedEntries(raw).some((x) => (x.includes("@") && !x.startsWith("@") ? x === s : x.replace(/^@/, "") === domain));
}

/** May this sender get an email automatic reply? `signed`: the receiving server's stamp says the From domain passed. */
export async function senderTrusted(sender: string, signed: boolean, s?: Record<string, unknown>): Promise<boolean> {
  const settings = s ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const who = trustOf(settings[TRUST_KEY]);
  if (who === "real") return true;
  if (who === "off") return false;
  if (who === "signed") return signed;
  if (who === "list") return onTrustedList(sender, settings[TRUST_LIST_KEY]);
  const { sql } = await import("drizzle-orm");
  const { db, schema } = await import("@/lib/db");
  const rows = await db.select({ id: schema.customers.id }).from(schema.customers).where(sql`lower(trim(${schema.customers.email})) = ${sender.trim().toLowerCase()}`).limit(1);
  return rows.length > 0;
}
