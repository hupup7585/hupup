import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan A41 (create a customer from a text), Dec 3, 2026: Off by default. (A39 scheduled texts is Phone Line's.) */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { customerFromText } from "@/lib/customer-from-text";

describe("A41: create a customer from a text", () => {
  it("Off by default", () => {
    expect(SETTING_DEFAULTS.customerFromTextOn).toBe(false);
    expect(readFileSync("src/app/admin/(app)/messages/actions.ts", "utf8")).toContain('customerFromTextOn !== true) return back("cerr=off")');
  });
  it("a new number becomes a customer; an existing one only gets empty fields filled; every save is logged", async () => {
    expect(await customerFromText("+18455550111", { name: " ", email: "" }, 1)).toEqual({ ok: false, error: "name" });
    expect(await customerFromText("+18455550111", { name: "Dina", email: "bad" }, 1)).toEqual({ ok: false, error: "email" });
    const r = await customerFromText("+18455550111", { name: "Dina  Katz", email: "Dina@Example.com" }, 1);
    expect(r).toMatchObject({ ok: true, created: true });
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550111"));
    expect(c).toMatchObject({ name: "Dina Katz", email: "dina@example.com" });
    const again = await customerFromText("+18455550111", { name: "Someone Else", email: "other@example.com" }, 1);
    expect(again).toMatchObject({ ok: true, created: false });
    const [c2] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550111"));
    expect(c2).toMatchObject({ name: "Dina Katz", email: "dina@example.com" }); // never overwritten
    const [blank] = await db.insert(schema.customers).values({ phone: "+18455550112", name: null }).returning();
    await customerFromText("+18455550112", { name: "Moshe", email: "" }, 1);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, blank.id)))[0].name).toBe("Moshe");
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "customer.from_text"))).length).toBe(3);
  });
});
