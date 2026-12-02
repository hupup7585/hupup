import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books audit Dec 2, 2026: payment terms on an invoice were never checked (a negative number gave a due date before the
   invoice date; a wrong value gave a page error), and new invoices always started at 0 days. Now: 0 to 365 days, and
   the Owner sets the starting value (Bookkeeping > Settings; 0 = due now, as before). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { checkTermsDays, createDoc } from "@/lib/invoices";
import { SETTING_DEFAULTS } from "@/lib/settings";

const doc = (termsDays: unknown) => createDoc({ kind: "invoice", customerName: "Terms", issueDate: "2027-06-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10_000 }], taxCents: 0, termsDays } as never, null);

describe("payment terms", () => {
  it("0 to 365 whole days; anything else is refused with a plain message", () => {
    expect(checkTermsDays(0)).toBe(0);
    expect(checkTermsDays("30")).toBe(30);
    expect(checkTermsDays(undefined)).toBe(0);
    for (const bad of [-5, 366, 2.5, "abc", Number.NaN]) expect(() => checkTermsDays(bad)).toThrow("Payment terms are a whole number of days, 0 to 365.");
  });
  it("an invoice with 30 days is due 30 days after its date", async () => {
    const d = await doc(30);
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [row] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, d.id));
    expect(row.dueDate).toBe("2027-07-01");
  });
  it("a negative or wrong value is refused, not saved", async () => {
    await expect(doc(-5)).rejects.toThrow("0 to 365");
    await expect(doc(Number.NaN)).rejects.toThrow("0 to 365");
  });
});

describe("the Owner's starting value", () => {
  it("starts at 0 days (due now, as before)", () => {
    expect(SETTING_DEFAULTS.invoiceTermsDays).toBe("0");
  });
  it("Bookkeeping > Settings edits it; the two new-invoice forms and the order page's Send invoice start from it", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain('name="invoiceTermsDays"');
    expect(page.match(/name="termsDays" type="number" min=\{0\} max=\{365\} defaultValue=\{settings\.invoiceTermsDays \?\? "0"\}/g)).toHaveLength(2);
    const actions = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    expect(actions).toContain('saveSetting("invoiceTermsDays", String(terms), userId)');
    expect(readFileSync("src/lib/invoice-send.ts", "utf8")).toContain("Number((await getSettings()).invoiceTermsDays) || 0");
  });
});
