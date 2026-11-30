import { describe, expect, it, vi } from "vitest";

/* JOIN reply to the catalog text (Abraham, Nov 27, 2026, 1:52 AM). In-memory database with the real migrations. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { SEASONAL_JOIN_CONFIRM_TEXT } from "@/lib/seasonal-confirm";
import { CATALOG_JOIN_CONFIRM_ON, JOIN_KEYWORD_WORDING } from "@/lib/catalog-join";

const gotCatalog = (to: string) => db.insert(schema.messages).values({ direction: "out", toNumber: to, contactPhone: to, body: "catalog", kind: "system", event: "catalog_reply", status: "sent" });
const text = (from: string, body: string, sid: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: sid });
// Abraham, Nov 29, 2026: every JOIN signs up (keyword record), with or without the catalog text
const joins = (phone: string) => db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.keyword, "JOIN"), eq(schema.smsConsents.scope, "marketing"), eq(schema.smsConsents.action, "opt_in")));

describe("JOIN reply to the catalog text", () => {
  it("JOIN from a new number (any case, spaces) = one opt-in record with the exact invite wording; the approved confirmation text once (Nov 27, 2026)", async () => {
    await gotCatalog("+18455550301");
    await text("+18455550301", "  join ", "SMj1");
    const rows = await joins("+18455550301");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ scope: "marketing", action: "opt_in", source: "keyword", keyword: "JOIN", wording: JOIN_KEYWORD_WORDING });
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550301"));
    expect(c.marketingOptIn).toBe(true);
    expect(CATALOG_JOIN_CONFIRM_ON).toBe(true);
    const out = (await db.select().from(schema.messages)).filter((m) => m.direction === "out" && m.toNumber === "+18455550301" && m.event !== "catalog_reply");
    expect(out.map((m) => m.body)).toEqual([SEASONAL_JOIN_CONFIRM_TEXT]);
  });
  it("JOIN twice = one record", async () => {
    await text("+18455550301", "JOIN", "SMj2");
    expect(await joins("+18455550301")).toHaveLength(1);
  });
  it("deep check C2: JOIN, NOPROMO, then JOIN again = signed up again with a second record", async () => {
    await gotCatalog("+18455550304");
    await text("+18455550304", "JOIN", "SMj8");
    await text("+18455550304", "NOPROMO", "SMj9");
    let [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550304"));
    expect(c.marketingOptIn).toBe(false);
    await text("+18455550304", "JOIN", "SMj10");
    [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550304"));
    expect(c.marketingOptIn).toBe(true);
    expect(await joins("+18455550304")).toHaveLength(2);
  });
  it("STOP then JOIN = signed up again (Abraham, Nov 29, 2026: a STOP wins until the next START or JOIN)", async () => {
    await gotCatalog("+18455550302");
    await text("+18455550302", "STOP", "SMj3");
    await text("+18455550302", "JOIN", "SMj4");
    expect(await joins("+18455550302")).toHaveLength(1);
  });
  it("STOP, then START, then JOIN = signed up (decision U26, Nov 30, 2026: by the START already; the JOIN adds nothing)", async () => {
    await gotCatalog("+18455550303");
    await text("+18455550303", "STOP", "SMj5");
    await text("+18455550303", "START", "SMj6");
    const { db: d, schema: sc } = await import("@/lib/db");
    const { eq: e } = await import("drizzle-orm");
    expect((await d.select().from(sc.customers).where(e(sc.customers.phone, "+18455550303")))[0].marketingOptIn).toBe(true);
    await text("+18455550303", "Join", "SMj7");
    expect(await joins("+18455550303")).toHaveLength(0);
  });
});

describe("Abraham, Nov 29, 2026: JOIN signs up with or without a catalog text (replaces S29)", () => {
  it("a number that never got the catalog text, or whose catalog text failed: JOIN signs it up", async () => {
    await text("+18455550397", "JOIN", "SMs29a");
    expect(await joins("+18455550397")).toHaveLength(1);
    await db.insert(schema.messages).values({ direction: "out", toNumber: "+18455550398", contactPhone: "+18455550398", body: "catalog", kind: "system", event: "catalog_reply", status: "failed" });
    await text("+18455550398", "JOIN", "SMs29b");
    expect(await joins("+18455550398")).toHaveLength(1);
  });
});
