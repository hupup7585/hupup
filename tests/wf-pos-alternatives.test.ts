import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.4-5 (Website-First p.6, Dec 3, 2026): New Booking shows the nearest options for an item with none free
   that day, the same ones the phone line offers. Switch posAlternativesOn, Off by default (nothing shown, as today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { alternativesFor } from "@/app/admin/(app)/pos/actions";

const DAY = "2027-06-15"; // a Tuesday
let small = 0;
let mid = 0;
let big = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const add = async (name: string, sizeOrder: number) => (await db.insert(schema.products).values({ categoryId: c.id, name, priceCents: 10000, quantity: 1, active: true, sortOrder: sizeOrder, sizeOrder }).returning())[0].id;
  small = await add("Small Castle", 1);
  mid = await add("Castle", 2);
  big = await add("Big Castle", 3);
  // the Castle is booked on the day and the day after; the Big Castle is booked too
  for (const [pid, d, pickup] of [[mid, DAY, "2027-06-16"], [mid, "2027-06-16", "2027-06-17"], [big, DAY, "2027-06-16"]] as const) {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: d, pickupDate: pickup, subtotalCents: 10000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: pid, qty: 1, unitPriceCents: 10000 });
  }
});

describe("nearest options on New Booking (WF-4.4-5)", () => {
  it("Off (default): nothing is looked up or shown", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).posAlternativesOn).toBe(false);
    expect(await alternativesFor(mid, DAY)).toBeNull();
  });
  it("On: a smaller size free that day (no bigger one is free), and the free days next door", async () => {
    await saveSetting("posAlternativesOn" as never, true as never);
    try {
      const a = await alternativesFor(mid, DAY);
      expect(a?.sizes).toEqual([{ id: small, name: "Small Castle", dir: "down" }]);
      // as the phone: the day before is free, so the next-door days are offered (the day after is booked)
      expect(a?.before).toBe("2027-06-14");
      expect(a?.after).toBeNull();
      expect(a?.nextDay).toBe(true);
      expect(await alternativesFor(2147483648, DAY)).toBeNull(); // a crafted id
      expect(await alternativesFor(mid, "not a date")).toBeNull();
    } finally {
      await saveSetting("posAlternativesOn" as never, false as never);
    }
  });
  it("the button shows only while the switch is on, under items with none free", () => {
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("{props.alternatives && !free && date && (");
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("alternatives={(settings as unknown as Record<string, unknown>).posAlternativesOn === true}");
  });
  it("audit: options found for a date no longer chosen are dropped", () => {
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("if (dateNow.current === asked) setAlts(");
  });
});
