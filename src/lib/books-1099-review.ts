import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P2-48, P2-50, P2-51 (Abraham, Dec 3, 2026): the year-end 1099 review on Bookkeeping, People. Books
 * Options, "1099 Review" (needs the accountant's OK): "" (today) the yearly totals only; "on": each person's payments
 * by way of paying, the part paid by card (reported by the card company, not on a 1099-NEC) apart, whether the
 * reportable part reaches the 1099 amount, and the checks: no W-9 date in the person's vendor record, a vendor record
 * marked "no 1099" for someone over the amount, a business type that usually gets no 1099 (corporation), and names
 * that look like the same person. Tax ID numbers and the W-9 forms stay with the accountant (question Q13); nothing
 * is filed from here.
 */
const CARD = new Set(["card", "sola", "stripe"]);
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const squash = (s: string) => norm(s).replace(/[^a-z0-9]/g, "");

export async function reviewOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksReview1099")) === "on";
}

export type Review1099 = {
  name: string;
  totalCents: number;
  byMethod: Record<string, number>;
  cardCents: number;
  reportableCents: number;
  needs1099: boolean;
  w9: string | null;
  classification: string | null;
  checks: string[];
};

export async function review1099(year: number): Promise<Review1099[]> {
  const { entriesBetween, people1099 } = await import("@/lib/books-reports");
  const entries = (await entriesBetween(`${year}-01-01`, `${year}-12-31`)).filter((e) => e.kind === "contractor");
  const people = await people1099(year);
  const { threshold1099For } = await import("@/lib/books-settings");
  const limit = threshold1099For(year, (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const vendors = new Map((await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, "vendor"))).map((r) => [norm(r.title), r.details]));
  const rows: Review1099[] = people.map((p) => {
    const mine = entries.filter((e) => norm(e.personName || e.party || "") === norm(p.name));
    const byMethod: Record<string, number> = {};
    for (const e of mine) byMethod[e.method ?? "other"] = (byMethod[e.method ?? "other"] ?? 0) + e.amountCents;
    const cardCents = Object.entries(byMethod).reduce((t, [m, c]) => t + (CARD.has(m) ? c : 0), 0);
    const reportableCents = p.cents - cardCents;
    const v = vendors.get(norm(p.name));
    const needs1099 = reportableCents >= limit;
    const checks: string[] = [];
    if (needs1099 && !v?.w9) checks.push("No W-9 date in a vendor record with this name");
    if (needs1099 && v?.is1099 && /^no$/i.test(v.is1099)) checks.push('The vendor record says "no 1099"');
    if (needs1099 && v?.classification && /corporation/i.test(v.classification)) checks.push("A corporation usually gets no 1099-NEC (ask the accountant)");
    if (cardCents && p.cents >= limit && !needs1099) checks.push("Over the amount only with card payments, which the card company reports");
    return { name: p.name, totalCents: p.cents, byMethod, cardCents, reportableCents, needs1099, w9: v?.w9 ?? null, classification: v?.classification ?? null, checks };
  });
  // names that look like one person: the same letters and numbers ("J. Smith" and "J Smith"), or one name inside another
  for (const a of rows)
    for (const b of rows)
      if (a !== b && (squash(a.name) === squash(b.name) || (squash(a.name).length >= 5 && squash(b.name).includes(squash(a.name)))))
        if (!a.checks.some((c) => c.includes(`"${b.name}"`))) a.checks.push(`Maybe the same person as "${b.name}"`);
  return rows;
}
