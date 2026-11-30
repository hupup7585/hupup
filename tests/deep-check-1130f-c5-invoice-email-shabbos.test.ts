import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 15:00 C5: Bookkeeping's invoice "Email" button sent the customer email at once on Shabbos and Yom
 * Tov, while the order page's Send invoice (V28) keeps it and sends it right after.
 */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string) => (h.emails.push(to), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createDoc } from "@/lib/invoices";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const act = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  await saveSetting("invoiceEmailOn" as never, true as never);
  vi.useFakeTimers({ toFake: ["Date"] });
});

describe("C5: the Bookkeeping invoice Email button waits on Shabbos", () => {
  it("Shabbos noon: no email now, kept for after Shabbos", async () => {
    vi.setSystemTime(new Date("2027-01-23T17:00:00Z")); // Sat Jan 23, 2027, 12:00 PM ET
    const inv = await createDoc({ kind: "invoice", customerName: "Leah", customerEmail: "leah@example.com", issueDate: "2027-01-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true } as never, 1);
    const I = await import("@/app/admin/(app)/bookkeeping/invoice-actions");
    const r = await act(I.emailDocAction(form({ id: String(inv.id) })));
    expect(h.emails).toEqual([]);
    expect(r).toMatch(/Shabbos or Yom Tov/);
    const drafts = await db.select().from(schema.inboxDrafts);
    expect(drafts.some((d) => d.toAddress === "leah@example.com" && d.sendAt)).toBe(true);
  });
  it("a weekday: sent now", async () => {
    vi.setSystemTime(new Date("2027-01-25T17:00:00Z")); // Mon noon
    const inv = await createDoc({ kind: "invoice", customerName: "Rivka", customerEmail: "rivka@example.com", issueDate: "2027-01-25", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true } as never, 1);
    const I = await import("@/app/admin/(app)/bookkeeping/invoice-actions");
    await act(I.emailDocAction(form({ id: String(inv.id) })));
    expect(h.emails).toContain("rivka@example.com");
  });
});
