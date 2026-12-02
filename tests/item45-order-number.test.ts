import { describe, expect, it, vi } from "vitest";

/* Item 45 (new plan, Abraham, Dec 2, 2026): the next order number (only up; numbers never repeat, locked) and a prefix
   (saved, "Needs Claude to Connect"). With nothing changed, new orders keep counting from 11001 (Q71). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { orderNumber } from "@/lib/order-number";
import { nextOrderNumber } from "@/lib/order-number-settings";
import { saveOrderNumberAction, undoOrderNumberAction } from "@/app/admin/(app)/owner-settings/order-number/actions";

const newOrder = async () => (await db.insert(schema.orders).values({ status: "HOLD", channel: "admin", eventDate: "2027-01-05", pickupDate: "2027-01-06", subtotalCents: 0 } as never).returning())[0];

describe("Item 45: order number", () => {
  it("with nothing changed, the next order is 11001", async () => {
    expect((await nextOrderNumber(db as never)).next).toBe(11001);
    expect(orderNumber((await newOrder()).id)).toBe("11001");
    expect((await nextOrderNumber(db as never)).next).toBe(11002);
  });

  it("can be moved up, never down", async () => {
    expect((await saveOrderNumberAction({ next: "11001", prefix: "" })).ok).toBe(false);
    expect((await saveOrderNumberAction({ next: "abc", prefix: "" })).ok).toBe(false);
    const big = await saveOrderNumberAction({ next: "20000", prefix: "" }); // a big jump can never be undone: confirm first
    expect(big.ok).toBe(false);
    expect(big.needsConfirm).toBe(true);
    expect((await saveOrderNumberAction({ next: "20000", prefix: "", confirmed: true })).ok).toBe(true);
    expect(orderNumber((await newOrder()).id)).toBe("20000");
    expect((await saveOrderNumberAction({ next: "15000", prefix: "" })).ok).toBe(false);
    const logs = await db.select().from(schema.auditLog);
    expect(logs.some((l) => l.action === "settings.next_order_number")).toBe(true);
  });

  it("saves a prefix (cleaned) without changing order numbers, and undo puts it back", async () => {
    const r = await saveOrderNumberAction({ next: "20001", prefix: " hu!" });
    expect(r).toMatchObject({ ok: true, message: "Prefix saved: HU." });
    expect(((await getSettings()) as unknown as Record<string, unknown>).orderNumberPrefix).toBe("HU");
    expect(orderNumber(19000)).toBe("20000"); // not shown anywhere yet
    expect((await undoOrderNumberAction()).ok).toBe(true);
    expect(((await getSettings()) as unknown as Record<string, unknown>).orderNumberPrefix).toBe("");
    expect((await nextOrderNumber(db as never)).next).toBe(20001); // the number never goes back
  });
});
