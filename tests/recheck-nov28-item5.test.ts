import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep-check re-check (Nov 28, 2026), item 5: a broken driver value is a plain message; Catalog photo id checked;
   tasks booking number never past the column; storage count includes voicemail pieces and catalog photos. */
const h = vi.hoisted(() => ({ redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireStaff: async () => ({ userId: null, role: "owner", name: "Owner" }),
  requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }),
  requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => void h.redirects.push(u) }));

import { db, schema } from "@/lib/db";

let orderId = 0;
beforeAll(async () => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 1 }).returning();
  orderId = o.id;
});

describe("re-check Nov 28 item 5", () => {
  it("a changed driver value gives a plain message, not a database error", async () => {
    const { assignDriversAction } = await import("@/app/admin/(app)/orders/[id]/driver-actions");
    for (const bad of ["abc", "99999999999", "-3", "1.5"]) {
      const f = new FormData();
      f.set("delivery", bad);
      f.set("pickup", "");
      await assignDriversAction(orderId, f);
      expect(decodeURIComponent(h.redirects.at(-1)!.replace(/\+/g, " "))).toContain("Delivery driver not saved: choose a driver from the list.");
    }
  });
  it("Catalog photo: a broken item number is refused before anything is stored", async () => {
    const { uploadCatalogPhotoAction } = await import("@/app/admin/(app)/catalog/actions");
    const f = new FormData();
    f.set("kind", "product");
    f.set("id", "99999999999");
    f.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg"));
    expect(await uploadCatalogPhotoAction(f)).toEqual({ ok: false, message: "That item was not found. Reload the page and try again." });
  });
  it("tasks: a booking number past what the column holds is left empty", () => {
    expect(readFileSync("src/app/admin/tasks/actions.ts", "utf8")).toContain("id + 1000 <= 2_147_483_647 ? 1000 + id : null");
  });
  it("storage count includes voicemail pieces (not a forwarded copy's) and catalog photos", async () => {
    const { r2Used } = await import("@/lib/r2");
    const before = await r2Used();
    const [box] = await db.insert(schema.voicemailBoxes).values({ name: "Test box", boxNumber: "791" }).returning();
    const [v] = await db.insert(schema.voicemails).values({ boxId: box.id, callSid: "CA-r2-1", recordingSid: "RE-r2-1", fromNumber: "+18455550001", recordingUrl: "https://x", pieces: 3 } as never).returning();
    await db.insert(schema.voicemails).values({ boxId: box.id, callSid: "CA-r2-2", recordingSid: "RE-r2-2", fromNumber: "+18455550001", recordingUrl: "https://x", pieces: 3, audioOf: v.id } as never);
    const [c] = await db.insert(schema.categories).values({ name: "Photos", imageUrl: "/api/catalog-photo/catalog/categories/1-x.jpg" } as never).returning();
    await db.insert(schema.products).values({ categoryId: c.id, name: "P", priceCents: 1, quantity: 1, imageUrl: "/api/catalog-photo/catalog/products/1-y.jpg" } as never);
    await db.insert(schema.products).values({ categoryId: c.id, name: "Q", priceCents: 1, quantity: 1, imageUrl: "/images/site/q.jpg" } as never);
    expect((await r2Used()) - before).toBe(3 * (8000 * 2 * 5 + 1024) + 2 * 4 * 1024 * 1024);
  });
});
