import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026), register "Conflict" rows A413 / A415 / A426: online quote acceptance stays Off
   (Part 0), the document's version is behind quoteAcceptOnlineOn. Words are drafts; nothing is charged or sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { approvedAll } from "./helpers/approved-words";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as A from "@/lib/quote-accept";
import * as Q from "@/lib/quote-tools";

const ON = { quoteAcceptOnlineOn: true, ...approvedAll("quoteAccept") }; // Admin deep audit Dec 4: the words must be approved too
const owner = { userId: 1, role: "owner" };
let n = 0;
async function quote(status = "open", dueDate = "2027-01-31", kind = "quote") {
  n += 1;
  const [q] = await db.insert(schema.bookInvoices).values({ customerName: "Accept Customer", issueDate: "2026-12-01", dueDate, amountCents: 30000, kind, status, number: `Q-A${n}-${Date.now()}` } as never).returning();
  return q.id as number;
}

describe("A413 A415 A426 accept a quote online", () => {
  it("is Off by default and then shows nothing", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).quoteAcceptOnlineOn).toBe(false);
    const id = await quote();
    expect(await A.canAcceptOnline(id, SETTING_DEFAULTS as unknown as Record<string, unknown>, "2026-12-03")).toBe("no");
    await expect(A.acceptOnline(id, "Sara Klein", {}, "2026-12-03")).rejects.toThrow(/cannot be accepted/);
  });

  it("records the acceptance on the quote timeline once", async () => {
    const id = await quote();
    expect(await A.canAcceptOnline(id, ON, "2026-12-03")).toBe("yes");
    await expect(A.acceptOnline(id, " ", ON, "2026-12-03")).rejects.toThrow(/full name/);
    await A.acceptOnline(id, "Sara Klein", ON, "2026-12-03");
    await A.acceptOnline(id, "Sara Klein", ON, "2026-12-03");
    const t = (await Q.timeline(id)).filter((r) => r.event === "accepted");
    expect(t).toHaveLength(1);
    expect(t[0].note).toBe("Accepted online by Sara Klein");
    expect(await A.canAcceptOnline(id, ON, "2026-12-03")).toBe("accepted");
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "quote.accepted_online"))).length).toBe(1);
  });

  it("refuses a past-date, void or non-quote document", async () => {
    expect(await A.canAcceptOnline(await quote("open", "2026-11-30"), ON, "2026-12-03")).toBe("no");
    expect(await A.canAcceptOnline(await quote("void"), ON, "2026-12-03")).toBe("no");
    expect(await A.canAcceptOnline(await quote("open", "2027-01-31", "invoice"), ON, "2026-12-03")).toBe("no");
  });

  it("A426: staff turn online accepting off for one quote, and back on", async () => {
    const id = await quote();
    await expect(A.setNoOnlineAccept(id, true, { userId: 3, role: "delivery" })).rejects.toThrow(/Not allowed/);
    await A.setNoOnlineAccept(id, true, owner);
    expect(await A.canAcceptOnline(id, ON, "2026-12-03")).toBe("no");
    await expect(A.acceptOnline(id, "Sara Klein", ON, "2026-12-03")).rejects.toThrow();
    await A.setNoOnlineAccept(id, false, owner);
    expect(await A.canAcceptOnline(id, ON, "2026-12-03")).toBe("yes");
  });

  it("the customer page checks the signed link again and charges nothing; words are drafts", () => {
    const act = readFileSync("src/app/invoice/[id]/actions.ts", "utf8");
    expect(act).toContain("invoiceLinkState(");
    expect(act).not.toMatch(/charge|stripe|refund/i);
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).toContain('d.doc.kind === "quote"');
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).toContain('approvedWords("quoteAccept", st)');
  });
  it("Admin deep audit Dec 4: switched On but the words not all approved, the customer cannot accept", async () => {
    const id = await quote();
    expect(await A.canAcceptOnline(id, { quoteAcceptOnlineOn: true }, "2026-12-03")).toBe("no");
    const partly = { ...ON, quoteAcceptDoneWords: "" };
    expect(await A.canAcceptOnline(id, partly, "2026-12-03")).toBe("no");
    expect(await A.canAcceptOnline(id, ON, "2026-12-03")).toBe("yes");
  });
});
