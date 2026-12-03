import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-5-4 (Website-First p.6, Dec 3, 2026): "An item with 3 units and a buffer of 1 shows 2 available everywhere.
   Buffer 0 behaves as today." Switch stockBufferOn, default Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); } }));

import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { checkBookable, parseStockBuffers } from "@/lib/availability";
import { saveStockBuffersAction } from "@/app/admin/(app)/units/actions";
import { availabilityFor } from "@/app/admin/(app)/pos/actions";

let castle = 0;
let slide = 0;
const DAY = "2027-06-08"; // a Tuesday

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 10000, quantity: 2, active: true, sortOrder: 2 }).returning())[0].id;
});

describe("spare units kept back (WF-5-4, switch Off by default)", () => {
  it("reads the saved lines; bad lines are skipped", () => {
    expect([...parseStockBuffers("1: 2\n7=1\nx: 3\n4: 0")]).toEqual([[1, 2], [7, 1]]);
    expect(parseStockBuffers(undefined).size).toBe(0);
  });
  it("the Owner saves a buffer; Off: stock is as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stockBufferOn).toBe(false);
    const f = new FormData();
    f.set(`buffer_${castle}`, "1");
    f.set(`buffer_${slide}`, "0");
    await expect(saveStockBuffersAction(f)).rejects.toThrow("NEXT_REDIRECT");
    expect((await getSettings() as Record<string, unknown>).stockBuffers).toBe(`${castle}: 1`);
    expect(await checkBookable(castle, 3, DAY)).toBe(3);
  });
  it("On: an item with 3 units and 1 kept back shows 2, in the stock check and on New Booking; other items unchanged", async () => {
    await saveSetting("stockBufferOn" as never, true as never);
    try {
      expect(await checkBookable(castle, 3, DAY)).toBe(2);
      expect(await checkBookable(slide, 2, DAY)).toBe(2);
      const pos = await availabilityFor(DAY);
      expect(pos[castle]).toBe(2);
      expect(pos[slide]).toBe(2);
    } finally {
      await saveSetting("stockBufferOn" as never, false as never);
    }
  });
});
