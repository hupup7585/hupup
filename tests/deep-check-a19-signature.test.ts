import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-19 (Abraham, Dec 2, 2026, 8:40 PM ET): signature at delivery. Off by default; saved with the order;
   Delivered never blocked when off (or while the words are not approved). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-photos", () => ({ saveDeliveryPhoto: async () => ({ id: 77 }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { hasSignature, saveSignature, signatureBlock, signatureMode, signatureWords } from "@/lib/delivery-signature";

let oid = 0;
const png = new Uint8Array(400).fill(1);
const words = "I received the rentals in good condition.";
const on = { signatureAtDelivery: "required", signatureWordsDraft: words, signatureWordsApproved: true };
beforeAll(async () => {
  const c = (await db.insert(schema.customers).values({ name: "Sign Family", phone: "+18455553000" }).returning())[0].id;
  oid = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c, eventDate: "2027-03-01", pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 }).returning())[0].id;
});

describe("A-19: customer signature at delivery", () => {
  it("default off: no pad, no block", async () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect(signatureMode(D)).toBe("off");
    expect(signatureWords(D)).toBeNull();
    expect(await signatureBlock(oid, D)).toBeNull();
  });
  it("required but words not approved: never blocks; optional: never blocks", async () => {
    expect(await signatureBlock(oid, { ...on, signatureWordsApproved: false })).toBeNull();
    expect(await signatureBlock(oid, { ...on, signatureAtDelivery: "optional" })).toBeNull();
  });
  it("required with approved words: blocked until signed; the signature is saved with the order", async () => {
    expect(await signatureBlock(oid, on)).toMatch(/signature is needed first/);
    await expect(saveSignature(oid, " ", png, words, { userId: null, name: "Driver" })).rejects.toThrow(/name/);
    await expect(saveSignature(oid, "Sara", new Uint8Array(10), words, { userId: null, name: "Driver" })).rejects.toThrow(/sign in the box/);
    const r = await saveSignature(oid, "Sara Sign", png, words, { userId: null, name: "Driver" });
    expect(r.photoId).toBe(77);
    expect(await hasSignature(oid)).toBe(true);
    const [t] = await db.select().from(schema.termsAcceptances).where(eq(schema.termsAcceptances.orderId, oid));
    expect(t).toMatchObject({ method: "delivery_signature", termsText: words, pageUrl: "delivery-photo:77" });
    expect(t.acceptanceStatement).toContain("Signed by Sara Sign");
    expect(await signatureBlock(oid, on)).toBeNull();
  });
  it("Delivered checks it; the pad shows only with approved words", () => {
    expect(readFileSync("src/lib/delivery-stop-steps.ts", "utf8")).toContain('(await import("@/lib/delivery-signature")).signatureBlock(orderId, dst, stop)'); // delivery idea #3: the stop (delivery or pickup)
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain('{sigWords && stop === "delivery" && <SignaturePad');
  });
});
