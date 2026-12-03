import { describe, expect, it, vi } from "vitest";

/*
 * Deep check W-04 (Dec 2, 2026): customer invoice links can be taken back ("Make a New Customer Link") and can stop
 * working after a number of days (invoiceLinkDays, 0 = never = today). Expired-link words Off until approved.
 */
process.env.AUTH_SECRET ??= "test-secret-w04-invoice-links";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { invoiceCustomerLink, invoiceLinkState } from "@/lib/signed-link";
import { currentInvoiceLink, expiredInvoiceWords, invoiceLinkVersion, makeNewInvoiceLink } from "@/lib/invoice-link";
import { saveSetting } from "@/lib/settings";

const q = (link: string) => Object.fromEntries(new URL(link).searchParams) as { t?: string; v?: string; e?: string };
async function invoice() {
  const [r] = await db.insert(schema.bookInvoices).values({ customerName: "A", issueDate: "2026-12-01", dueDate: "2026-12-15", amountCents: 1000 }).returning();
  return r.id;
}

describe("W-04: invoice links", () => {
  it("default: today's link exactly (no version, no end), it opens and never expires", async () => {
    const id = await invoice();
    const link = await currentInvoiceLink(id);
    expect(link).toBe(invoiceCustomerLink(id));
    expect(link).not.toMatch(/[?&](v|e)=/);
    expect(invoiceLinkState(id, q(link), await invoiceLinkVersion(id), Date.now() + 10 * 365 * 86_400_000)).toBe("ok");
  });

  it("Make a New Customer Link: the old link stops working, the new one opens; logged", async () => {
    const id = await invoice();
    const old = await currentInvoiceLink(id);
    await makeNewInvoiceLink(id, null);
    const now = await invoiceLinkVersion(id);
    expect(now).toBe(1);
    expect(invoiceLinkState(id, q(old), now)).toBe("bad");
    const fresh = await currentInvoiceLink(id);
    expect(fresh).toContain("&v=1");
    expect(invoiceLinkState(id, q(fresh), now)).toBe("ok");
    // a changed version number in the address is refused (the signature covers it)
    expect(invoiceLinkState(id, { ...q(old), v: "1" }, now)).toBe("bad");
    const logs = await db.select().from(schema.auditLog);
    expect(logs.some((l) => l.action === "invoice.new_link" && l.entityId === String(id))).toBe(true);
  });

  it("days set: the link works until then and is expired after; the end time cannot be changed in the address", async () => {
    const id = await invoice();
    await saveSetting("invoiceLinkDays" as never, "7" as never);
    const sent = Date.UTC(2026, 11, 3, 15);
    const link = await currentInvoiceLink(id, sent);
    expect(invoiceLinkState(id, q(link), 0, sent + 6 * 86_400_000)).toBe("ok");
    expect(invoiceLinkState(id, q(link), 0, sent + 8 * 86_400_000)).toBe("expired");
    expect(invoiceLinkState(id, { ...q(link), e: String(Number(q(link).e) + 86_400 * 30) }, 0, sent + 8 * 86_400_000)).toBe("bad");
    await saveSetting("invoiceLinkDays" as never, "0" as never);
  });

  it("expired-link words: Off (not found, as today) until approved; On fills in the phone number", async () => {
    expect(await expiredInvoiceWords()).toBeNull();
    await saveSetting("invoiceLinkExpiredOn" as never, true as never);
    expect(await expiredInvoiceWords()).toMatch(/^This invoice link has expired\. Please call us at \(845\) \d{3}-\d{4}\.$/);
    await saveSetting("invoiceLinkExpiredOn" as never, false as never);
  });
});
