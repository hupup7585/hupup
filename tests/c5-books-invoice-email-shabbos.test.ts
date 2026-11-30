import { afterAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 15:00, C5 (Admin / Bookkeeping): Bookkeeping's invoice "Email" button sent the customer email at
 * once on Shabbos / Yom Tov, while the order page's Send invoice holds it. Both now use one helper: on Shabbos the
 * email is kept and sent by itself when Shabbos ends (the jobs are woken then); on a weekday it goes at once.
 */
const h = vi.hoisted(() => ({ emails: [] as string[], went: [] as string[], armed: [] as (Date | null)[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string) => (h.emails.push(to), { sent: true }) }));
vi.mock("@/lib/wake-flags", () => ({ armWake: async (_k: string, at: Date | null) => void h.armed.push(at), wakeDue: async () => false, wakeAt: async () => null }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => void h.went.push(u) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createDoc } from "@/lib/invoices";
import { saveSetting } from "@/lib/settings";
import { emailDocAction } from "@/app/admin/(app)/bookkeeping/invoice-actions";

afterAll(() => vi.useRealTimers());
const form = (id: number) => {
  const f = new FormData();
  f.set("id", String(id));
  return f;
};

describe("C5: Bookkeeping's invoice Email waits for the end of Shabbos", () => {
  it("on Shabbos: kept (not sent) and sent by itself after; on a weekday: sent at once", async () => {
    process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
    await saveSetting("invoiceEmailOn", true);
    const doc = (await createDoc({ kind: "invoice", customerName: "Leah", customerEmail: "leah@example.com", issueDate: "2027-01-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 20000 }], issue: true } as never, null)) as { id: number };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-23T17:00:00Z")); // Shabbos noon in New York
    await emailDocAction(form(doc.id));
    expect(h.emails).toEqual([]);
    const held = await db.select().from(schema.inboxDrafts).where(eq(schema.inboxDrafts.toAddress, "leah@example.com"));
    expect(held).toHaveLength(1);
    expect(held[0].sendAt!.getTime()).toBeGreaterThan(Date.now());
    expect(h.armed.length).toBe(1);
    expect(decodeURIComponent(h.went.at(-1)!)).toContain("It is Shabbos or Yom Tov");
    vi.setSystemTime(new Date("2027-01-26T17:00:00Z")); // Tuesday noon
    await emailDocAction(form(doc.id));
    expect(h.emails).toEqual(["leah@example.com"]);
  });
});
