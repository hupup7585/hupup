import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Delivery idea #4 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET): a damage report at pickup with photos
   and notes, to the Owner. Already built: Report a Problem (a note, the Owner's Delivery Problem email), the pickup
   Return Checklist, the Damage photo type. Added, all Off (today): the stop's photos with the Owner's email (links or
   attached, all or Damage only), and Photo Required before a problem is reported. In-memory database; nothing sent. */
const h = vi.hoisted(() => ({ st: {} as Record<string, unknown>, alerts: [] as { subject: string; body: string; opts: Record<string, unknown> }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.st }) };
});
vi.mock("@/lib/owner-alert-routes", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  ownerAlertEmail: async (_id: string, _to: string, subject: string, body: string, opts: Record<string, unknown> = {}) => (h.alerts.push({ subject, body, opts }), { sent: true }),
}));
vi.mock("@/lib/r2", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  r2Get: async (key: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(key.includes("big") ? "x".repeat(16 * 1024 * 1024) : `jpeg:${key}`).buffer }),
}));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { verifyDeliveryPhotoLink } from "@/lib/signed-link";
import { problemAlertPhotos, problemPhotoBlock, problemPhotoRules } from "@/lib/problem-photos";
import { recordStage } from "@/lib/delivery-stages";

process.env.ADMIN_EMAIL = "owner@example.com";
process.env.AUTH_SECRET = "test-secret";
let orderId = 0;
let bare = 0;
const photo = (o: number, stop: string, key: string, photoType: string | null = null) =>
  db.insert(schema.deliveryPhotos).values({ orderId: o, stop, storageKey: key, contentType: "image/jpeg", sizeBytes: 10, photoType }).returning();
beforeAll(async () => {
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "DELIVERED", eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
  orderId = o.id;
  const [o2] = await db.insert(schema.orders).values({ channel: "PHONE", status: "DELIVERED", eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
  bare = o2.id;
  await photo(orderId, "pickup", "p/setup.jpg", "setup");
  await photo(orderId, "pickup", "p/damage.jpg", "damage");
  await photo(orderId, "delivery", "d/one.jpg");
});
beforeEach(() => {
  h.st = {};
  h.alerts.length = 0;
});

describe("Delivery idea #4: problem photos to the Owner", () => {
  it("off to start: the alert has the note and the link only, and no photo is needed (today)", async () => {
    expect(SETTING_DEFAULTS.problemAlertPhotos).toBe("off");
    expect(SETTING_DEFAULTS.problemAlertPhotoKinds).toBe("all");
    expect(SETTING_DEFAULTS.problemPhotoRequired).toBe(false);
    expect(await problemAlertPhotos(orderId, "pickup", {})).toEqual({ attachments: [], text: "" });
    expect(await problemPhotoBlock(bare, "pickup", {})).toBeNull();
    await recordStage(orderId, "pickup", "problem", null, "The slide is torn", "Yossi");
    expect(h.alerts[0].body).toContain("The slide is torn");
    expect(h.alerts[0].body).not.toContain("photo");
    expect(h.alerts[0].opts).toEqual({});
  });

  it("links: the stop's newest photos as links good for 7 days (only that stop's photos)", async () => {
    h.st = { problemAlertPhotos: "links" };
    const now = Date.now();
    const r = await problemAlertPhotos(orderId, "pickup", h.st, now);
    expect(r.attachments).toEqual([]);
    expect(r.text).toContain("Photos of this pickup (links work for 7 days):");
    const urls = [...r.text.matchAll(/delivery-photo\/(\d+)\?exp=(\d+)&sig=([a-f0-9]+)/g)];
    expect(urls).toHaveLength(2);
    for (const [, id, exp, sig] of urls) {
      expect(verifyDeliveryPhotoLink(Number(id), Number(exp), sig, now + 6 * 86_400_000)).toBe(true);
      expect(verifyDeliveryPhotoLink(Number(id), Number(exp), sig, now + 8 * 86_400_000)).toBe(false);
    }
    await recordStage(orderId, "pickup", "problem", null, "Torn", "Yossi");
    expect(h.alerts[0].body).toContain("links work for 7 days");
  });

  it("attach: the photos attached to the Owner's email; damage only with photo types on", async () => {
    h.st = { problemAlertPhotos: "attach" };
    await recordStage(orderId, "pickup", "problem", null, "Torn", "Yossi");
    const att = h.alerts[0].opts.attachments as { filename: string; content: string }[];
    expect(att.map((a) => a.filename)).toEqual(["pickup-photo-1.jpg", "pickup-photo-2.jpg"]);
    expect(h.alerts[0].body).toContain("2 photos of this pickup attached.");
    h.st = { problemAlertPhotos: "attach", problemAlertPhotoKinds: "damage", photoTypesOn: true };
    const r = await problemAlertPhotos(orderId, "pickup", h.st);
    expect(r.attachments).toHaveLength(1);
    expect(Buffer.from(r.attachments[0].content, "base64").toString()).toBe("jpeg:p/damage.jpg");
    expect(problemPhotoRules({ problemAlertPhotoKinds: "damage" }).damageOnly).toBe(false); // photo types off: all photos
  });

  it("attach: a photo over the size limit goes as a link instead; a stop with no photos says so", async () => {
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "DELIVERED", eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
    await photo(o.id, "pickup", "p/big.jpg");
    await photo(o.id, "pickup", "p/small.jpg");
    const r = await problemAlertPhotos(o.id, "pickup", { problemAlertPhotos: "attach" });
    expect(r.attachments).toHaveLength(1);
    expect(r.text).toContain("1 photo of this pickup attached. The rest as links (7 days):");
    expect((await problemAlertPhotos(bare, "pickup", { problemAlertPhotos: "links" })).text).toBe("\n\nNo photos were added to this stop.");
  });

  it("photo required: no photo of that stop (of the kinds chosen) = refused with a clear message", async () => {
    h.st = { problemPhotoRequired: true };
    expect(await problemPhotoBlock(bare, "pickup", h.st)).toBe("Add a photo of the problem first (Add photo). A photo is needed before a problem is reported.");
    expect(await problemPhotoBlock(orderId, "pickup", h.st)).toBeNull();
    h.st = { problemPhotoRequired: true, problemAlertPhotoKinds: "damage", photoTypesOn: true };
    expect(await problemPhotoBlock(orderId, "delivery", h.st)).toContain("type Damage"); // the delivery photo is not a Damage one
    expect(await problemPhotoBlock(orderId, "pickup", h.st)).toBeNull();
  });

  it("checked before anything is saved: Report a Problem, and a unit marked Damaged at pickup (Missing never needs one)", async () => {
    const { readFileSync } = await import("node:fs");
    const steps = readFileSync("src/lib/delivery-stop-steps.ts", "utf8");
    expect(steps.indexOf("problemPhotoBlock(orderId, stop")).toBeGreaterThan(-1);
    expect(steps.indexOf("problemPhotoBlock(orderId, stop")).toBeLessThan(steps.indexOf("await recordStage(orderId, stop, stage, staff.userId, note, staff.name);"));
    const check = readFileSync("src/lib/return-checklist.ts", "utf8");
    expect(check).toContain('if (Object.values(marks).includes("damaged")) {');
    expect(check.indexOf('problemPhotoBlock(orderId, "pickup"')).toBeLessThan(check.indexOf('action: "order.return_check"'));
  });
});
