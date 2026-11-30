import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM:
   V17 (M36 rest): the Call log and Customers downloads showed UTC times (a 9:05 PM call on Nov 28 read "2026-11-29 02:05").
   V27: the call analytics chart skipped a day between midnight and 1 AM for 30 days after the spring clock change.
   V29: "cart_cleared" (Abraham's exact words "... Let's start shopping.") could not be saved again on Hotline prompts. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { REPORTS } from "@/lib/reports";
import { callAnalytics } from "@/lib/call-analytics";
import { validateWording } from "@/lib/prompt-versions";
import { PROMPTS } from "@/lib/ivr/prompts";

describe("V17 downloads in New York time", () => {
  it("Call log: a call at 9:05 PM ET on Nov 28 reads 2026-11-28 21:05; Customers: the New York day", async () => {
    await db.insert(schema.callSessions).values({ callSid: "CAv17", fromNumber: "+18455550717", outcome: "browsing", startedAt: new Date("2026-11-29T02:05:00Z"), endedAt: new Date("2026-11-29T02:07:00Z"), data: {} });
    const [sheet] = await REPORTS.calls.build({} as never);
    expect(sheet.rows[0].slice(0, 2)).toEqual(["2026-11-28 21:05", "2026-11-28 21:07"]);
    await db.insert(schema.customers).values({ name: "Late Signup", phone: "+18455550718", createdAt: new Date("2026-11-29T02:30:00Z") });
    const [cust] = await REPORTS.customers.build({} as never);
    const row = cust.rows.find((r) => r[0] === "Late Signup")!;
    expect(row.at(-1)).toBe("2026-11-28");
  });
});

describe("V27 call analytics days around the spring clock change", () => {
  it("Mar 20, 2027 at 00:30 ET: 30 days in a row, none skipped", async () => {
    const a = await callAnalytics(30, new Date("2027-03-20T04:30:00Z"));
    const days = a.byDay.map((d) => d.day);
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toBe("2027-03-20");
    expect(days).toContain("2027-03-14");
    for (let i = 1; i < days.length; i++) expect(new Date(days[i]).getTime() - new Date(days[i - 1]).getTime()).toBe(86_400_000);
  });
});

describe("V29 cart_cleared saves (spelled out since Nov 30, 2026, 10:19 PM ET: 'Let us')", () => {
  it("his exact words save", () => {
    expect(() => validateWording("cart_cleared", PROMPTS.cart_cleared.text)).not.toThrow();
  });
});
