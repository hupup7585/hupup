import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan A540 (Mailchimp, an Owner decision: "Mailchimp is a third-party service"; built around the open question,
 * Dec 4, 2026). The free part only: a download of the customers who agreed to promotions, in the columns Mailchimp's
 * own contact import reads (Email Address, First Name, Last Name, Phone Number), so the Owner can upload it by hand to
 * a free Mailchimp account. No Mailchimp link, key or paid service; nothing is sent from here.
 * - Switch mailchimpExportOn, Off to start: no button and the download answers "not found".
 * - Only customers who agreed to promotions, with an email that looks right; never an address that unsubscribed from
 *   promotional emails, never a test entry; one row per address.
 * - Owner only; every download is in Activity (report.downloaded, "mailchimp").
 * Open question for Abraham: may customers' emails be uploaded to Mailchimp?
 */
export const MAILCHIMP_HEADER = ["Email Address", "First Name", "Last Name", "Phone Number", "Agreed On"] as const;

export const mailchimpExportOn = (st: Record<string, unknown> | null | undefined) => st?.mailchimpExportOn === true;

/** "Avram Schwartz" -> first "Avram", last "Schwartz"; one word stays the first name. */
export function splitName(name: string | null | undefined): { first: string; last: string } {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] ?? "", last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function mailchimpRows(): Promise<string[][]> {
  const c = schema.customers;
  const rows = await db
    .select({ name: c.name, email: c.email, phone: c.phone, at: c.marketingOptInAt, id: c.id })
    .from(c)
    .where(and(eq(c.marketingOptIn, true), eq(c.isTest, false)))
    .orderBy(c.id);
  const gone = new Set((await db.select({ e: schema.emailUnsubscribes.email }).from(schema.emailUnsubscribes)).map((r) => String(r.e).trim().toLowerCase()));
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const r of rows) {
    const email = String(r.email ?? "").trim().toLowerCase();
    if (!EMAIL.test(email) || gone.has(email) || seen.has(email)) continue;
    seen.add(email);
    const { first, last } = splitName(r.name);
    out.push([email, first, last, String(r.phone ?? ""), r.at ? todayISO(r.at) : "" /* the New York date */]);
  }
  return out;
}
