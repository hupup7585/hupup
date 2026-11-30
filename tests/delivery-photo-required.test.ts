import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 5: the Owner's switch "photo required before Delivered / Picked up" (off at first, as today). */
const h = vi.hoisted(() => ({ staff: { userId: 0, role: "delivery" as string, name: "Moshe" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireStaff: async () => h.staff, currentStaff: async () => h.staff }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/notify", () => ({ sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { todayISO } from "@/lib/dates";
import { db, schema } from "@/lib/db";
import { markDoneAction } from "@/app/admin/deliveries/actions";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

async function stop() {
  const [d] = await db.insert(schema.adminUsers).values({ name: "Moshe", role: "delivery", phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}` }).returning();
  h.staff = { userId: d.id, role: "delivery", name: "Moshe" };
  const today = todayISO();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: today, pickupDate: today, deliveryDriverId: d.id, pickupDriverId: d.id, deliveryAddress: "12 Forest Road, Monroe" }).returning();
  return o.id;
}

describe("Deliveries: photo required", () => {
  it("off at first: Delivered works without a photo, as today", async () => {
    expect((await markDoneAction(await stop(), "delivery")).ok).toBe(true);
  });

  it("on: Delivered and Picked up wait for that stop's photo, with a plain reason", async () => {
    await saveSetting("deliveryPhotoRequired", true, null, "test");
    clearSettingsCache();
    const id = await stop();
    const no = await markDoneAction(id, "delivery");
    expect(no).toEqual({ ok: false, message: "Add a photo of this delivery first (Add photo). A photo is needed before it is marked delivered." });
    await db.insert(schema.deliveryPhotos).values({ orderId: id, stop: "delivery", storageKey: "k1", contentType: "image/jpeg", sizeBytes: 10 });
    expect((await markDoneAction(id, "delivery")).ok).toBe(true);
    // the delivery photo does not count for the pickup
    expect((await markDoneAction(id, "pickup")).message).toBe("Add a photo of this pickup first (Add photo). A photo is needed before it is marked picked up.");
    await db.insert(schema.deliveryPhotos).values({ orderId: id, stop: "pickup", storageKey: "k2", contentType: "image/jpeg", sizeBytes: 10 });
    expect((await markDoneAction(id, "pickup")).ok).toBe(true);
  });

  it("is on All settings with a plain explanation", () => {
    const d = configDefs().find((x) => x.key === "deliveryPhotoRequired")!;
    expect(d).toMatchObject({ mode: "edit", type: "bool" });
    expect(d.explain?.ifChanged).toContain("Off (the default)");
  });
});
