import { describe, expect, it, vi } from "vitest";

/*
 * New plan item 60 (Abraham, Dec 2, 2026, 1:34 AM ET): General settings > Holds. The minutes the hold restarts with
 * when the customer starts paying (it replaced the 4 minutes on opening the link, Nov 30) are editable, and whether
 * they apply once per link (as before, Q17) or each time. "Check availability again" uses the Admin hold settings
 * (the fixed 10 and 25 minutes were replaced on Nov 26; checked here).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { cardPageExtraGiven, holdForCardPage, keepHoldWhileActive } from "@/lib/late-payment";

const MIN = 60_000;
const t0 = new Date("2026-12-01T15:00:00Z");
const at = (m: number) => new Date(t0.getTime() + m * MIN);
const end = async (id: number) => ((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime() - t0.getTime()) / MIN;
async function order() {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", holdExpiresAt: at(10) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}

describe("item 60: the start-paying hold", () => {
  it("once per link (as before): pressing again adds nothing", async () => {
    const id = await order();
    await keepHoldWhileActive([id], at(1));
    await holdForCardPage([id], at(8));
    expect(await end(id)).toBe(13);
    expect(await cardPageExtraGiven([id], at(9))).toBe(true);
    await holdForCardPage([id], at(12));
    expect(await end(id)).toBe(13);
  });

  it("each time: the minutes come again whenever they start paying again; the minutes are the Admin number", async () => {
    await saveSetting("payStartEachTime" as never, true as never);
    await saveSetting("payStartMinutes" as never, "7" as never);
    const id = await order();
    await keepHoldWhileActive([id], at(1));
    await holdForCardPage([id], at(8));
    expect(await end(id)).toBe(15);
    expect(await cardPageExtraGiven([id], at(9))).toBe(false);
    await holdForCardPage([id], at(14));
    expect(await end(id)).toBe(21);
    await saveSetting("payStartEachTime" as never, false as never);
    await saveSetting("payStartMinutes" as never, "5" as never);
  });

  it("Check availability again holds for the Admin hold minutes, never a fixed 10 or 25", () => {
    const src = readFileSync("src/lib/late-payment.ts", "utf8");
    const body = src.slice(src.indexOf("export async function holdAgain"), src.indexOf("export async function holdAgain") + 3000);
    expect(body).toContain('linkHoldMinutes("admin")');
    expect(body).toContain('linkHoldMinutes("phone")');
    expect(body).not.toMatch(/inMinutes\((10|25),/);
    expect(readFileSync("src/app/admin/(app)/settings/page.tsx", "utf8")).toContain("data-start-pay");
  });
});

describe("payments audit: the link holds are covered by Undo (R6)", () => {
  it("a link-hold save is tagged and undone together", async () => {
    const { pageSaveTag, undoLastPageChange } = await import("@/lib/page-undo");
    const { getSettings } = await import("@/lib/settings");
    const tag = pageSaveTag("Payment link holds");
    await saveSetting("phoneLinkHoldMinutes" as never, "12" as never, null, tag);
    await saveSetting("adminLinkHoldMinutes" as never, "30" as never, null, tag);
    const keys = await undoLastPageChange(["payStartMinutes", "payStartEachTime", "phoneLinkHoldMinutes", "adminLinkHoldMinutes"], null);
    expect(keys.sort()).toEqual(["adminLinkHoldMinutes", "phoneLinkHoldMinutes"]);
    const s = await getSettings();
    expect([String(s.phoneLinkHoldMinutes), String(s.adminLinkHoldMinutes)]).toEqual(["10", "25"]);
    const src = readFileSync("src/app/admin/(app)/settings/hold-actions.ts", "utf8");
    expect(src).toContain('pageSaveTag("Payment link holds")');
  });
});
