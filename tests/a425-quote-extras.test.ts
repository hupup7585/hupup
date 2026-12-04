import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham's list (Dec 3, 2026), quotes: A425 every upcoming quote end date in one list, A427 a quote holds a website
   inquiry, A430 the customer's event planning form (draft words; saved for staff, never changes an order). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { approvedAll } from "./helpers/approved-words";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as X from "@/lib/quote-extras";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const owner = { userId: 1, role: "owner" };
let n = 0;
async function quote(o: { issueDate?: string; dueDate?: string; status?: string; kind?: string } = {}) {
  n += 1;
  const [q] = await db.insert(schema.bookInvoices).values({ customerName: `Quote Customer ${n}`, issueDate: o.issueDate ?? "2026-12-01", dueDate: o.dueDate ?? "2027-01-31", amountCents: 30000, kind: o.kind ?? "quote", status: o.status ?? "open", number: `Q-X${n}-${Date.now()}` } as never).returning();
  return q.id as number;
}

describe("switches", () => {
  it("all three start Off", () => {
    for (const k of ["quoteExpiryListOn", "quoteHoldsInquiryOn", "eventPlanFormOn"]) expect(D[k], k).toBe(false);
    expect(X.quoteExpiryListOn(D) || X.quoteHoldsInquiryOn(D) || X.eventPlanFormOn(D)).toBe(false);
  });
});

describe("A425 upcoming quote end dates", () => {
  it("lists open quotes with an end date still to come, soonest first", async () => {
    const st = { quoteExpiryDays: "10" };
    const late = await quote({ issueDate: "2026-12-20" });
    const soon = await quote({ issueDate: "2026-12-02" });
    const past = await quote({ issueDate: "2026-11-01" });
    const voided = await quote({ issueDate: "2026-12-05", status: "void" });
    const declined = await quote({ issueDate: "2026-12-05" });
    await db.insert(schema.staffEntries).values({ kind: "quote_event", data: { quoteId: declined, event: "declined" } });
    const list = await X.upcomingExpirations(st, false, "2026-12-03");
    const ids = list.map((r) => r.quote.id);
    expect(ids.indexOf(soon)).toBeLessThan(ids.indexOf(late));
    expect(list.find((r) => r.quote.id === soon)?.expires).toBe("2026-12-12");
    for (const x of [past, voided, declined]) expect(ids).not.toContain(x);
  });
  it("with no end days set, uses the due date only when Books quotes expire on it", async () => {
    const id = await quote({ dueDate: "2027-02-01" });
    expect((await X.upcomingExpirations({}, false, "2026-12-03")).map((r) => r.quote.id)).not.toContain(id);
    expect((await X.upcomingExpirations({}, true, "2026-12-03")).find((r) => r.quote.id === id)?.expires).toBe("2027-02-01");
  });
});

describe("A427 a quote holds a website inquiry", () => {
  it("links, shows both ways, unlinks, and logs", async () => {
    const q = await quote();
    const [inq] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "Rivka Lead", phone: "+18455550101" } as never).returning();
    await expect(X.setQuoteHoldsInquiry(q, inq.id, true, { userId: 3, role: "delivery" })).rejects.toThrow(/Not allowed/);
    await expect(X.setQuoteHoldsInquiry(q, 999999, true, owner)).rejects.toThrow(/Inquiry not found/);
    expect(await X.setQuoteHoldsInquiry(q, inq.id, true, owner)).toBe(true);
    expect(await X.setQuoteHoldsInquiry(q, inq.id, true, owner)).toBe(false);
    expect((await X.inquiriesHeldBy(q)).map((i) => i.id)).toEqual([inq.id]);
    expect((await X.quotesHoldingInquiries([inq.id])).get(inq.id)?.map((x) => x.id)).toEqual([q]);
    await X.setQuoteHoldsInquiry(q, inq.id, false, owner);
    expect(await X.inquiriesHeldBy(q)).toEqual([]);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "quote.holds_inquiry"))).length).toBe(2);
  });
  it("both Admin pages show it only while the switch is On", () => {
    expect(readFileSync("src/app/admin/(app)/quote-tools/page.tsx", "utf8")).toContain("X.quoteHoldsInquiryOn(st) ? await X.inquiriesHeldBy(q.id) : null");
    expect(readFileSync("src/app/admin/(app)/inquiries/page.tsx", "utf8")).toContain("X.quoteHoldsInquiryOn(s) ? await X.quotesHoldingInquiries");
  });
});

describe("A430 event planning form", () => {
  const ON = { eventPlanFormOn: true, ...approvedAll("eventPlan") }; // Admin deep audit Dec 4: the words must be approved too
  const fd = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  it("Off: no form and nothing saved", async () => {
    const q = await quote();
    expect(await X.eventPlanOpen(q, D, "2026-12-03")).toBe(false);
    await expect(X.saveEventPlan(q, fd({ guests: "50" }), D, "2026-12-03")).rejects.toThrow(/closed/);
  });
  it("On: keeps the newest details for staff, never touching an order; staff mark them reviewed", async () => {
    const q = await quote();
    expect(await X.eventPlanOpen(q, ON, "2026-12-03")).toBe(true);
    await expect(X.saveEventPlan(q, fd({ guests: "many" }), ON, "2026-12-03")).rejects.toThrow(/whole number/);
    await expect(X.saveEventPlan(q, fd({ venue: "<b>" }), ON, "2026-12-03")).rejects.toThrow(/Plain words/);
    await expect(X.saveEventPlan(q, fd({}), ON, "2026-12-03")).rejects.toThrow(/at least one/);
    await X.saveEventPlan(q, fd({ venue: "Shul Hall", guests: "60", orderStatus: "CANCELLED" }), ON, "2026-12-03");
    await X.saveEventPlan(q, fd({ venue: "Park", guests: "80", eventType: "Bar Mitzvah" }), ON, "2026-12-03");
    const p = await X.eventPlanOf(q);
    expect(p?.details).toEqual({ venue: "Park", guests: "80", eventType: "Bar Mitzvah" });
    expect(p?.reviewedAt).toBeNull();
    await X.markEventPlanReviewed(q, owner);
    expect((await X.eventPlanOf(q))?.reviewedAt).toBeTruthy();
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "quote.event_plan"))).length).toBe(2);
  });
  it("closed for past-date, void, accepted-into-invoice quotes and invoices", async () => {
    expect(await X.eventPlanOpen(await quote({ dueDate: "2026-11-30" }), ON, "2026-12-03")).toBe(false);
    expect(await X.eventPlanOpen(await quote({ status: "void" }), ON, "2026-12-03")).toBe(false);
    expect(await X.eventPlanOpen(await quote({ kind: "invoice" }), ON, "2026-12-03")).toBe(false);
  });
  it("the customer reaches it only through their own signed link, which the action checks again", () => {
    const a = readFileSync("src/app/invoice/[id]/actions.ts", "utf8");
    expect(a).toMatch(/saveEventPlanAction[\s\S]*invoiceLinkState\(id, q, await invoiceLinkVersion\(id\)\) !== "ok"\) redirect\("\/"\)/);
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).toContain('approvedWords("eventPlan", st)');
  });
});
