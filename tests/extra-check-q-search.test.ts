import { describe, expect, it, vi } from "vitest";

/* Extra check Q (Nov 28, 2026): the Admin searches take % and _ as the characters typed (as the Orders and Customers
   downloads already did, extra check HD9): Messages, Search everywhere and the Inbox. Before, "%" matched everything
   and "_" any one letter. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { listThreads } from "@/lib/messages";
import { searchEverything } from "@/lib/search";
import { listInbox } from "@/lib/inbox";

describe("Extra check Q: % and _ in Admin searches", () => {
  it("Messages: '%' finds only the text with a percent sign, '_' only the one with an underscore", async () => {
    await db.insert(schema.messages).values([
      { direction: "in", contactPhone: "+18455550301", body: "Is the 50% off still on?" },
      { direction: "in", contactPhone: "+18455550302", body: "Hello, what time is delivery" },
      { direction: "in", contactPhone: "+18455550303", body: "my email is a_b at example" },
    ]);
    expect((await listThreads("%", 200, "all")).map((t) => t.contact_phone)).toEqual(["+18455550301"]);
    expect((await listThreads("_", 200, "all")).map((t) => t.contact_phone)).toEqual(["+18455550303"]);
    expect((await listThreads("50%", 200, "all")).map((t) => t.contact_phone)).toEqual(["+18455550301"]);
  });

  it("Search everywhere: 'a_b' is not 'a any letter b'", async () => {
    await db.insert(schema.customers).values([
      { name: "Sam a_b Tester", phone: "+18455550311" },
      { name: "Sam axb Tester", phone: "+18455550312" },
    ]);
    const r = await searchEverything("a_b", { owner: true });
    expect(r.customers.map((c) => c.phone)).toEqual(["+18455550311"]);
  });

  it("Inbox: '%' finds only an email with a percent sign", async () => {
    await db.insert(schema.inboxEmails).values([
      { fromAddress: "q1@example.com", subject: "20% deposit question", textBody: "hi" },
      { fromAddress: "q2@example.com", subject: "Booking question", textBody: "hello" },
    ] as never);
    expect((await listInbox("%")).map((e) => e.fromAddress)).toEqual(["q1@example.com"]);
  });
});
