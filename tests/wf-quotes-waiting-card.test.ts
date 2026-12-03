import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.1-1 / WF-4.1-4 (Dec 3, 2026): the Quotes Waiting Dashboard card, off until the Owner ticks it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { quotesWaiting } from "@/lib/problem-cards";
import { dashboardCardsOptIn } from "@/lib/dashboard-cards";

const TODAY = "2027-03-10";
const doc = (v: Partial<typeof schema.bookInvoices.$inferInsert>) =>
  db.insert(schema.bookInvoices).values({ kind: "quote", customerName: "Quote Qw", issueDate: "2027-03-01", dueDate: "2027-03-30", amountCents: 1000, status: "open", ...v } as never).returning();

beforeAll(async () => {
  await doc({ number: "Q-1", dueDate: "2027-03-08" }); // past
  await doc({ number: "Q-2", dueDate: "2027-03-15", status: "draft" }); // this week
  await doc({ number: "Q-3", dueDate: "2027-04-30" }); // later
  await doc({ number: "Q-4", status: "void" });
  const [inv] = await doc({ number: "I-1", kind: "invoice" });
  await doc({ number: "Q-5", relatedInvoiceId: inv.id } as never);
});

describe("WF-4.1-1/4 Quotes Waiting", () => {
  it("lists open and draft quotes not yet an invoice, soonest first, flags past and this week", async () => {
    const q = await quotesWaiting(TODAY);
    expect(q.map((x) => [x.number, x.past, x.soon])).toEqual([["Q-1", true, false], ["Q-2", false, true], ["Q-3", false, false]]);
  });
  it("is off until ticked, and only for someone who may use Bookkeeping", () => {
    expect(dashboardCardsOptIn("").has("quotesWaiting")).toBe(false);
    expect(dashboardCardsOptIn("quotesWaiting").has("quotesWaiting")).toBe(true);
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain('{onOpt("quotesWaiting") && csvOk && <QuotesWaitingCard today={today} />}');
  });
});
