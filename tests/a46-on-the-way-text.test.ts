import { beforeAll, describe, expect, it, vi } from "vitest";

/* A46 (Complete Rental System checklist p.24): an automatic on-the-way text. Empty (today) = by hand only. With the
   Owner's own approved template chosen, a delivery marked Out for Delivery texts the customer once; {window} becomes
   the order's delivery time. Drafts and switched-off templates send nothing. In-memory database; nothing is sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sent: [] as Record<string, unknown>[], tpl: { off: [] as string[], custom: [] as { id: string; text: string; use: string }[] } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/message-templates", async (orig) => ({ ...(await orig<typeof import("@/lib/message-templates")>()), loadTemplates: async () => h.tpl }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  restNow: (d: Date) => d.toISOString().startsWith("2026-12-05"), // Shabbos Dec 5
  sendMessage: async (p: Record<string, unknown>) => {
    h.sent.push(p);
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.messages).values({ direction: "out", contactPhone: String(p.to), toNumber: String(p.to), body: String(p.body), kind: "transactional", event: String(p.event), orderId: Number(p.orderId), status: "queued" } as never);
    return { sent: true };
  },
}));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { fillWindow, onTheWayWords, sendOnTheWayText } from "@/lib/on-the-way-text";

const thu = new Date("2026-12-03T17:00:00Z");
let order = { id: 0, textPhone: null as string | null, deliveryTime: "between 9 and 11 AM", customerId: null as number | null };
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550140", name: "Test" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: "2026-12-03", pickupDate: "2026-12-04", status: "CONFIRMED" }).returning();
  order = { ...order, id: o.id, customerId: c.id };
});

describe("A46: automatic on-the-way text", () => {
  it("empty to start: nothing is sent by itself", async () => {
    expect(SETTING_DEFAULTS.onTheWayAutoTemplate).toBe("");
    h.s = {};
    expect(await sendOnTheWayText(order, "+18455550140", thu)).toBe("skipped");
    expect(h.sent).toHaveLength(0);
  });

  it("only the Owner's own switched-on template of the right kind", async () => {
    h.tpl = { off: ["custom.c2"], custom: [{ id: "c1", text: "Hup Up Attractions: your driver is on the way, {window}.", use: "other" }, { id: "c2", text: "x", use: "other" }, { id: "c3", text: "y", use: "promo" }] };
    expect(await onTheWayWords({ onTheWayAutoTemplate: "custom.c1" })).toMatch(/on the way/);
    expect(await onTheWayWords({ onTheWayAutoTemplate: "custom.c2" })).toBeNull(); // turned off
    expect(await onTheWayWords({ onTheWayAutoTemplate: "custom.c3" })).toBeNull(); // not an order text
    expect(await onTheWayWords({ onTheWayAutoTemplate: "custom.c9" })).toBeNull(); // removed
    expect(fillWindow("On the way {window}.", null)).toBe("On the way."); // audit Dec 4: no stray space
    expect(fillWindow("On the way, {window}!", "  ")).toBe("On the way!");
  });

  it("chosen: texted once with the delivery time; never on Shabbos", async () => {
    h.s = { onTheWayAutoTemplate: "custom.c1" };
    expect(await sendOnTheWayText(order, "+18455550140", new Date("2026-12-05T17:00:00Z"))).toBe("skipped");
    expect(await sendOnTheWayText(order, "+18455550140", thu)).toBe("sent");
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ to: "+18455550140", body: "Hup Up Attractions: your driver is on the way, between 9 and 11 AM.", kind: "transactional", event: "on_the_way_auto", orderId: order.id });
    expect(await sendOnTheWayText(order, "+18455550140", thu)).toBe("skipped"); // once per order
    expect(h.sent).toHaveLength(1);
  });

  it("audit Dec 4: a paused order (Pause Automatic Messages, CR-20-2) gets no on-the-way text; the skip is logged once", async () => {
    const { setPaused } = await import("@/lib/message-pause");
    const [o2] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: order.customerId, eventDate: "2026-12-03", pickupDate: "2026-12-04", status: "CONFIRMED" }).returning();
    const paused = { ...order, id: o2.id };
    await setPaused(o2.id, true, null);
    h.sent.length = 0;
    h.s = { onTheWayAutoTemplate: "custom.c1", messagePauseOn: true };
    expect(await sendOnTheWayText(paused, "+18455550140", thu)).toBe("skipped");
    expect(await sendOnTheWayText(paused, "+18455550140", thu)).toBe("skipped");
    expect(h.sent).toHaveLength(0);
    const { eq } = await import("drizzle-orm");
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, `${o2.id}:on_the_way_auto`))).toHaveLength(1);
    await setPaused(o2.id, false, null);
    expect(await sendOnTheWayText(paused, "+18455550140", thu)).toBe("sent"); // resumed: sent as usual
    h.s = { onTheWayAutoTemplate: "custom.c1", messagePauseOn: false };
  });

  it("starts when a delivery is marked Out for Delivery; a failure never stops the stage", () => {
    const src = readFileSync("src/lib/delivery-stop-steps.ts", "utf8");
    expect(src).toContain('if (stage === "out_for_delivery") {\n    await (await import("@/lib/on-the-way-text")).sendOnTheWayText(full.order, full.customer?.phone).catch(');
  });
});
