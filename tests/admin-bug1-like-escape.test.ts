import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Admin bug 1 (Dec 1, 2026): every Admin search takes % and _ as the characters themselves (they were SQL wildcards:
   "50%" found "500 chairs", "a_b" found "axb"). Messages, Customers, Orders list, Search everywhere, Inbox, Sent, the
   caller-info list, the Activity log and New booking's Directory search all use the shared helper in filter-params. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { likeContains, likeEscape } from "@/lib/filter-params";

describe("Admin bug 1: % and _ in Admin searches", () => {
  it("the shared helper escapes %, _ and backslash", () => {
    expect(likeEscape("50%_a\\b")).toBe("50\\%\\_a\\\\b");
    expect(likeContains(" a_b ")).toBe("%a\\_b%");
  });

  it("Search everywhere: 'a_b' finds a_b only, '50%' finds 50% only", async () => {
    const { searchEverything } = await import("@/lib/search");
    await db.insert(schema.customers).values([
      { name: "Zq a_b Family" },
      { name: "Zq axb Family" },
      { name: "Zq 50% Club" },
      { name: "Zq 500 Club" },
    ]);
    const names = async (q: string) => (await searchEverything(q, { owner: true })).customers.map((c) => c.name).sort();
    expect(await names("a_b")).toEqual(["Zq a_b Family"]);
    expect(await names("50%")).toEqual(["Zq 50% Club"]);
  });

  it("Orders list: '%' alone is not a wildcard", async () => {
    const { listOrders } = await import("@/lib/admin-queries");
    const [c] = await db.insert(schema.customers).values({ name: "Yy Percent Test" }).returning();
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-03", pickupDate: "2027-03-04", subtotalCents: 1, customerId: c.id, deliveryAddress: "1 Plain St" });
    const all = await listOrders({ q: "%", status: "ALL" });
    expect(all.length).toBe(0);
  });

  it("Inbox, the folder search and Sent: '_' is not a wildcard", async () => {
    const { listInbox } = await import("@/lib/inbox");
    const { listEmails, listSent } = await import("@/lib/inbox-folders");
    await db.insert(schema.inboxEmails).values([
      { fromAddress: "x@example.com", subject: "Order q_1 question" },
      { fromAddress: "y@example.com", subject: "Order qx1 question" },
    ]);
    expect((await listInbox("q_1")).map((r) => r.subject)).toEqual(["Order q_1 question"]);
    expect((await listEmails({ folder: "inbox", q: "q_1" })).rows.map((r) => r.subject)).toEqual(["Order q_1 question"]);
    await db.insert(schema.inboxReplies).values([
      { toAddress: "a@example.com", subject: "Re: s_2 booking", body: "Thanks", kind: "sent" },
      { toAddress: "b@example.com", subject: "Re: sx2 booking", body: "Thanks", kind: "sent" },
    ]);
    expect((await listSent({ q: "s_2" })).rows.map((r) => r.subject)).toEqual(["Re: s_2 booking"]);
  });

  it("Caller info list: a name search with % finds that name only", async () => {
    const { recentCalls } = await import("@/lib/admin-queries");
    await db.insert(schema.callSessions).values([
      { callSid: "CAbug1a", data: { name: "Kk 10% Smith" } as never },
      { callSid: "CAbug1b", data: { name: "Kk 100 Smith" } as never },
    ]);
    expect((await recentCalls(100, "10%")).map((r) => r.call_sid)).toEqual(["CAbug1a"]);
  });

  it("Messages (text threads): 'b_2' finds that text only, not 'bx2'", async () => {
    const { listThreads } = await import("@/lib/messages");
    await db.insert(schema.messages).values([
      { direction: "in", contactPhone: "+18455550301", body: "Is booking b_2 ready?" },
      { direction: "in", contactPhone: "+18455550302", body: "Is booking bx2 ready?" },
    ] as never);
    expect((await listThreads("b_2")).map((t) => t.contact_phone)).toEqual(["+18455550301"]);
  });

  it("Messages, Customers, Activity and the Directory search use the shared helper (no raw %…% patterns left)", () => {
    expect(readFileSync("src/lib/messages.ts", "utf8")).toContain("likeContains(q)");
    expect(readFileSync("src/app/admin/(app)/customers/page.tsx", "utf8")).toContain("likeContains(q)");
    expect(readFileSync("src/lib/activity-log.ts", "utf8")).toContain("likeContains(f.who)"); // deep check A-32: the Activity query moved here
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain("likeEscape(w)");
    for (const f of ["src/lib/messages.ts", "src/lib/search.ts", "src/lib/inbox.ts", "src/lib/inbox-folders.ts", "src/lib/admin-queries.ts", "src/app/admin/(app)/customers/page.tsx", "src/lib/activity-log.ts", "src/app/admin/(app)/pos/actions.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/`%\$\{(?!likeEscape\(|e\})/); // `e` = likeEscape(w) in the Directory search
    }
  });
});
