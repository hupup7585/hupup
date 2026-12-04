import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Delivery idea #3 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET): the customer signs on the staff phone.
   Already built: the signature at delivery (deep check A-19, signatureAtDelivery, Off). Added, Off: the same at pickup
   (signatureAtPickup off / optional / required before Picked Up), under its own DRAFT words that show only once
   approved, saved as its own record. In-memory database; nothing sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const photos = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/delivery-photos", () => ({ saveDeliveryPhoto: async (_o: number, stop: string) => (photos.push(stop), { id: 88 }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { hasSignature, PICKUP_SIGNATURE_METHOD, saveSignature, signatureBlock, signatureMode, signatureWords } from "@/lib/delivery-signature";

let oid = 0;
const png = new Uint8Array(400).fill(1);
const pickupWords = "I confirm that the rental items were picked up today.";
const on = { signatureAtPickup: "required", signatureWordsPickupDraft: pickupWords, signatureWordsPickupApproved: true };
beforeAll(async () => {
  const c = (await db.insert(schema.customers).values({ name: "Pickup Sign", phone: "+18455553010" }).returning())[0].id;
  oid = (await db.insert(schema.orders).values({ status: "DELIVERED", channel: "POS", customerId: c, eventDate: "2027-03-01", pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 }).returning())[0].id;
});

describe("Delivery idea #3: customer signature at pickup", () => {
  it("off to start, and the words are a draft (nothing shows, nothing is blocked; today)", async () => {
    const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect(D.signatureAtPickup).toBe("off");
    expect(D.signatureWordsPickupApproved).toBe(false);
    expect(signatureMode(D, "pickup")).toBe("off");
    expect(signatureWords(D, "pickup")).toBeNull();
    expect(await signatureBlock(oid, D, "pickup")).toBeNull();
    expect(validateConfig(configDef("signatureAtPickup")!, "required")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("signatureAtPickup")!, "always")).toMatchObject({ ok: false });
  });
  it("required but words not approved, or optional: never blocks Picked Up", async () => {
    expect(await signatureBlock(oid, { ...on, signatureWordsPickupApproved: false }, "pickup")).toBeNull();
    expect(await signatureBlock(oid, { ...on, signatureAtPickup: "optional" }, "pickup")).toBeNull();
  });
  it("the delivery and pickup switches and words are separate", () => {
    expect(signatureMode(on, "delivery")).toBe("off");
    expect(signatureWords(on, "delivery")).toBeNull();
    expect(signatureWords(on, "pickup")).toBe(pickupWords);
  });
  it("required with approved words: Picked Up waits; a delivery signature does not count; the pickup one is its own record", async () => {
    expect(await signatureBlock(oid, on, "pickup")).toMatch(/signature is needed first/);
    await saveSignature(oid, "Chana Pickup", png, "Delivery words.", { userId: 3, name: "Driver" }, "delivery");
    expect(await signatureBlock(oid, on, "pickup")).toMatch(/signature is needed first/);
    await saveSignature(oid, "Chana Pickup", png, pickupWords, { userId: 3, name: "Driver" }, "pickup");
    expect(await hasSignature(oid, "pickup")).toBe(true);
    expect(await signatureBlock(oid, on, "pickup")).toBeNull();
    expect(photos).toEqual(["delivery", "pickup"]);
    const rows = await db.select().from(schema.termsAcceptances).where(eq(schema.termsAcceptances.method, PICKUP_SIGNATURE_METHOD));
    expect(rows).toEqual([expect.objectContaining({ orderId: oid, termsVersion: "pickup-signature", termsText: pickupWords })]);
  });
  it("wired: Picked Up checks the pickup signature; the action and the pickup stop use the pickup words", () => {
    const steps = readFileSync("src/lib/delivery-stop-steps.ts", "utf8");
    expect(steps).toContain("signatureBlock(orderId, dst, stop)");
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const fn = act.slice(act.indexOf("export async function signatureAction"));
    expect(fn).toContain('const stop = form.get("stop") === "pickup" ? "pickup" : "delivery";');
    expect(fn).toContain("isMyStop(full.order, stop, staff.userId)");
    expect(fn).toContain("sig.signatureWords(st, stop)");
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain('{pickupSigWords && stop === "pickup" && <SignaturePad orderId={o.id} words={pickupSigWords} signed={pickupSignedIds.has(o.id)} stop="pickup" />}');
  });
});
