import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* A38 / CR-B90: one order text to a group of orders with a logged reason (bulkOrderTextsOn, Off). */
const h = vi.hoisted(() => ({ texts: [] as { to: string; kind?: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async (to: string, _b: string, o: { kind?: string; event?: string }) => (h.texts.push({ to, kind: o.kind, event: o.event }), { sent: to !== "+18455550199" }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { bulkMaxOf, bulkTargets, checkFilter, sendBulkOrderText } from "@/lib/bulk-order-texts";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

beforeAll(async () => {
  const [a] = await db.insert(schema.customers).values({ name: "A", phone: "+18455550100" }).returning();
  const [b] = await db.insert(schema.customers).values({ name: "B", phone: "+18455550199" }).returning();
  const base = { channel: "POS", deliveryAddress: "x", subtotalCents: 0 };
  await db.insert(schema.orders).values({ ...base, customerId: a.id, eventDate: "2026-12-13", pickupDate: "2026-12-14", status: "CONFIRMED" } as never);
  await db.insert(schema.orders).values({ ...base, customerId: a.id, eventDate: "2026-12-13", pickupDate: "2026-12-14", status: "CONFIRMED" } as never); // same number, once
  await db.insert(schema.orders).values({ ...base, customerId: b.id, eventDate: "2026-12-13", pickupDate: "2026-12-14", status: "CONFIRMED" } as never);
  await db.insert(schema.orders).values({ ...base, customerId: b.id, eventDate: "2026-12-20", pickupDate: "2026-12-21", status: "CONFIRMED" } as never);
  await db.insert(schema.orders).values({ ...base, customerId: a.id, eventDate: "2026-12-13", pickupDate: "2026-12-14", status: "CANCELLED", textPhone: "+18455550177" } as never);
});
beforeEach(() => {
  h.texts = [];
});

describe("text a group of orders", () => {
  it("Off by default; Owner only; the action checks the switch", () => {
    expect(SETTING_DEFAULTS.bulkOrderTextsOn).toBe(false);
    const a = readFileSync("src/app/admin/(app)/messages/bulk/actions.ts", "utf8");
    expect(a).toContain('s.role !== "owner"');
    expect(a).toContain("bulkOrderTextsOn !== true");
  });

  it("one per number, live orders in the dates only", async () => {
    expect(checkFilter({ from: "2026-12-13", to: "2026-12-01", stop: "delivery" })).toBe("dates");
    expect(checkFilter({ from: "2026-12-01", to: "2027-02-01", stop: "delivery" })).toBe("dates");
    expect((await bulkTargets({ from: "2026-12-12", to: "2026-12-13", stop: "delivery" })).map((t) => t.phone).sort()).toEqual(["+18455550100", "+18455550199"]);
    expect(await bulkTargets({ from: "2026-12-12", to: "2026-12-13", stop: "pickup" })).toEqual([]);
  });

  it("needs words, a reason and a kind; sends order texts and logs why", async () => {
    const f = { from: "2026-12-12", to: "2026-12-13", stop: "delivery" as const };
    expect(await sendBulkOrderText({ ...f, body: "High winds", reason: "", kind: "weather" }, { userId: 1 })).toEqual({ ok: false, error: "reason" });
    expect(await sendBulkOrderText({ ...f, body: "High winds", reason: "Wind 40 mph", kind: "promo" }, { userId: 1 })).toEqual({ ok: false, error: "kind" });
    expect(await sendBulkOrderText({ ...f, body: "High winds", reason: "Wind 40 mph", kind: "weather" }, { userId: 1 })).toEqual({ ok: true, sent: 1, notSent: 1, already: 0 });
    expect(h.texts.every((t) => t.kind === "transactional" && t.event === "bulk_order_text")).toBe(true);
    const log = (await db.select().from(schema.auditLog)).find((l) => l.action === "bulk.order_text")!;
    expect(log.after).toMatchObject({ kind: "weather", reason: "Wind 40 mph", numbers: 2, sent: 1 });
  });
  it("audit (Dec 4): a number that got the same words in the last 12 hours is skipped (a run sent again)", async () => {
    await db.insert(schema.messages).values({ direction: "out", fromNumber: "+18457777585", toNumber: "+18455550100", contactPhone: "+18455550100", body: "Wind today: we will call first", event: "bulk_order_text", status: "sent" } as never);
    const r = await sendBulkOrderText({ from: "2026-12-13", to: "2026-12-13", stop: "delivery", body: "Wind today: we will call first", reason: "high winds", kind: "weather" }, { userId: 1 });
    expect(r).toMatchObject({ ok: true, already: 1 });
    expect(h.texts.map((t) => t.to)).not.toContain("+18455550100");
    expect(readFileSync("src/app/admin/(app)/messages/bulk/page.tsx", "utf8")).toContain("already got this text in the last 12 hours");
  });
  it("audit (Dec 4): the most numbers at a time is the Owner's setting (200 to start, 1 to 1000)", async () => {
    expect(SETTING_DEFAULTS.bulkOrderTextsMax).toBe("200");
    expect([bulkMaxOf("5"), bulkMaxOf("0"), bulkMaxOf("x"), bulkMaxOf("1000")]).toEqual([5, 200, 200, 1000]);
    await saveSetting("bulkOrderTextsMax" as never, "1" as never);
    clearSettingsCache();
    expect(await sendBulkOrderText({ from: "2026-12-13", to: "2026-12-13", stop: "delivery", body: "Check the weather", reason: "high winds", kind: "weather" }, { userId: 1 })).toEqual({ ok: false, error: "many" });
    await saveSetting("bulkOrderTextsMax" as never, "200" as never);
    clearSettingsCache();
  });
});
