import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan A39 (scheduled texts) and A41 (create a customer from a text), Dec 3, 2026: each Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkSendAt, nyLocalToDate } from "@/lib/scheduled-texts";
import { customerFromText } from "@/lib/customer-from-text";

describe("A39: scheduled texts", () => {
  it("Off by default; Send At only shows while on", () => {
    expect(SETTING_DEFAULTS.scheduledTextsOn).toBe(false);
    expect(configDef("scheduledTextsOn")?.mode).toBe("edit");
    const page = readFileSync("src/app/admin/(app)/messages/page.tsx", "utf8");
    expect(page).toContain("scheduleOn={scheduleOn}");
    expect(readFileSync("src/app/admin/(app)/messages/ReplyForm.tsx", "utf8")).toMatch(/\{scheduleOn && \(\s*<label[^>]*data-send-at/);
  });
  it("the time is read as New York time and must be 1 minute to 60 days ahead", () => {
    expect(nyLocalToDate("2026-12-08T14:30")?.toISOString()).toBe("2026-12-08T19:30:00.000Z");
    expect(nyLocalToDate("2026-07-08T14:30")?.toISOString()).toBe("2026-07-08T18:30:00.000Z");
    expect([nyLocalToDate(""), nyLocalToDate("2026-12-08"), nyLocalToDate("2026-12-08T25:00")]).toEqual([null, null, null]);
    const now = new Date("2026-12-08T15:00:00Z");
    expect(checkSendAt(new Date("2026-12-08T19:30:00Z"), now)).toBeNull();
    expect(checkSendAt(new Date("2026-12-08T14:00:00Z"), now)).toMatch(/at least a minute/);
    expect(checkSendAt(new Date("2027-03-01T00:00:00Z"), now)).toMatch(/within 60 days/);
  });
  it("the action refuses Send At while the switch is off, and holds the text until then when on", () => {
    const a = readFileSync("src/app/admin/(app)/messages/actions.ts", "utf8");
    expect(a).toContain('scheduledTextsOn !== true) return { error: "Scheduled texts are off');
    expect(a).toContain("...(holdUntil ? { holdUntil } : {})");
  });
});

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
