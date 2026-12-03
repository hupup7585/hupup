import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin quotes: CR-B56 CR-B57 A302 A414 A421 A422 A423 A424 A428 A429.
   quoteToolsOn Off by default. Nothing is sent, charged or deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as Q from "@/lib/quote-tools";

const sec = { userId: 2, role: "secretary" };
const drv = { userId: 3, role: "delivery" };
let n = 0;
async function quote(status = "open", sentAt: Date | null = null, issueDate = "2026-12-01") {
  n++;
  const [q] = await db.insert(schema.bookInvoices).values({ customerName: "Quote Customer", issueDate, dueDate: issueDate, amountCents: 30000, kind: "quote", status, number: `Q-T${n}-${Date.now()}`, sentAt } as never).returning();
  const lines = await db.insert(schema.bookInvoiceLines).values([
    { invoiceId: q.id, description: "Castle", qty: 1, unitCents: 20000, lineCents: 20000, sortOrder: 0 },
    { invoiceId: q.id, description: "Popcorn", qty: 1, unitCents: 10000, lineCents: 10000, sortOrder: 1 },
  ]).returning();
  return { q, lines };
}

describe("quote tools", () => {
  it("Off by default; no expiry by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(Q.quoteToolsOn(d)).toBe(false);
    expect(Q.expiryOf("2026-12-01", [], d)).toBeNull();
  });
  it("A421 expiry from the first or the latest send", () => {
    const sends = [new Date("2026-12-05T15:00:00Z"), new Date("2026-12-02T15:00:00Z")];
    expect(Q.expiryOf("2026-12-01", sends, { quoteExpiryDays: "10" })).toBe("2026-12-12");
    expect(Q.expiryOf("2026-12-01", sends, { quoteExpiryDays: "10", quoteExpiryFrom: "latest" })).toBe("2026-12-15");
    expect(Q.expiryOf("2026-12-01", [], { quoteExpiryDays: "10" })).toBe("2026-12-11");
    expect(Q.expiryLineDraft({ quoteExpiryLineDraft: "This quote is good until [date]." }, "Friday")).toBe("This quote is good until Friday.");
  });
  it("CR-B57 / A423 timeline: recorded events, sent and converted from the quote; delivery logins refused", async () => {
    const { q } = await quote("open", new Date("2026-12-02T15:00:00Z"));
    await expect(Q.recordEvent(q.id, "viewed", "", drv)).rejects.toBeInstanceOf(Q.QuoteToolError);
    await expect(Q.recordEvent(q.id, "converted", "", sec)).rejects.toBeInstanceOf(Q.QuoteToolError);
    await expect(Q.recordEvent(q.id, "<b>", "", sec)).rejects.toBeInstanceOf(Q.QuoteToolError);
    await Q.recordEvent(q.id, "viewed", "Called to ask", sec);
    await db.insert(schema.bookInvoices).values({ customerName: "Quote Customer", issueDate: "2026-12-04", dueDate: "2026-12-04", amountCents: 30000, kind: "invoice", relatedInvoiceId: q.id } as never);
    const tl = await Q.timeline(q.id);
    expect(tl.map((r) => r.event)).toEqual(["sent", "viewed", "converted"].filter((e) => tl.some((r) => r.event === e)).length === 3 ? expect.arrayContaining(["sent", "viewed", "converted"]) : []);
    expect(tl[0].event).toBe("sent");
    expect(tl.some((r) => r.event === "converted" && r.auto)).toBe(true);
  });
  it("A422 reminders due: in the window, not after a reminder, not when accepted", async () => {
    const st = { quoteExpiryDays: "10", quoteReminderDays: "3" };
    const { q } = await quote("open", null, "2027-01-01"); // ends Jan 11, remind from Jan 8
    expect((await Q.remindersDue(st, "2027-01-07")).some((d) => d.quote.id === q.id)).toBe(false);
    expect((await Q.remindersDue(st, "2027-01-09")).find((d) => d.quote.id === q.id)?.expires).toBe("2027-01-11");
    expect((await Q.remindersDue(st, "2027-01-12")).some((d) => d.quote.id === q.id)).toBe(false);
    await Q.recordEvent(q.id, "accepted", "", sec);
    expect((await Q.remindersDue(st, "2027-01-09")).some((d) => d.quote.id === q.id)).toBe(false);
    expect(await Q.remindersDue({}, "2027-01-09")).toEqual([]);
  });
  it("A302 optional lines and totals; A414 move lines only on a draft", async () => {
    const { q, lines } = await quote("draft");
    await Q.setOptional(q.id, [lines[1].id, 999999], sec);
    expect(await Q.optionalOf(q.id)).toEqual([lines[1].id]);
    expect(Q.totalsWithOptional(lines, [lines[1].id])).toEqual({ withOptional: 30000, withoutOptional: 20000, optionalCents: 10000 });
    await Q.moveLine(q.id, lines[1].id, "up", sec);
    const order = (await db.select().from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, q.id)).orderBy(asc(schema.bookInvoiceLines.sortOrder))).map((l) => l.description);
    expect(order).toEqual(["Popcorn", "Castle"]);
    const open = await quote("open");
    await expect(Q.moveLine(open.q.id, open.lines[1].id, "up", sec)).rejects.toThrow(/draft/);
    const [after] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, q.id));
    expect(after.amountCents).toBe(30000);
  });
  it("A429 / CR-B56 options and the choice; A428 planner", async () => {
    const a = await quote(), b = await quote();
    await expect(Q.groupOptions([a.q.id], "x", sec)).rejects.toBeInstanceOf(Q.QuoteToolError);
    const g = await Q.groupOptions([a.q.id, b.q.id], "Wedding options", sec);
    expect((await Q.groupsFor(b.q.id)).map((x) => x.id)).toEqual([g]);
    await expect(Q.chooseOption(g, 999999, sec)).rejects.toBeInstanceOf(Q.QuoteToolError);
    await Q.chooseOption(g, b.q.id, sec);
    expect((await Q.groupsFor(a.q.id))[0].data.chosen).toBe(b.q.id);
    expect((await Q.timeline(b.q.id)).some((r) => r.event === "accepted")).toBe(true);
    await Q.setPlanner(a.q.id, "Pat Planner", "pat@example.com", sec);
    await Q.setPlanner(a.q.id, "Pat Planner", "845-555-0101", sec);
    expect(await Q.plannerOf(a.q.id)).toEqual({ name: "Pat Planner", contact: "845-555-0101" });
    expect(Q.optionLetter(1)).toBe("B");
  });
  it("wired behind the switch; the quote page only gains a link", () => {
    expect(readFileSync("src/app/admin/(app)/quote-tools/page.tsx", "utf8")).toContain("if (!Q.quoteToolsOn(st)) notFound()");
    expect(readFileSync("src/app/admin/(app)/quote-tools/actions.ts", "utf8")).toContain("lib.quoteToolsOn(");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx", "utf8")).toContain("data-quote-tools-link");
  });
});
