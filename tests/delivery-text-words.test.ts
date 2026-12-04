import { describe, expect, it, vi } from "vitest";

/* Settings plan, customer words: the four delivery texts (Abraham's approved words, Round 7) are on Settings > Wording,
   "Delivery texts to customers"; what a driver sends is the Owner's words; the defaults are word for word the same. */
const h = vi.hoisted(() => ({ sent: [] as { body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireStaff: async () => ({ userId: null, role: "owner", name: "Owner" }), currentStaff: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendOrderText: async (m: { body: string }) => (h.sent.push({ body: m.body }), { texted: true, emailed: false, message: "" }) }));

import { db, schema } from "@/lib/db";
import { sendTemplateAction } from "@/app/admin/deliveries/actions";
import { DELIVERY_TEMPLATES } from "@/lib/delivery-templates";
import { clearWordsCache, WORD_DEFS, WORD_KEY, WORD_SECTIONS } from "@/lib/customer-words";
import { saveSetting } from "@/lib/settings";

async function order() {
  const [c] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455550411" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-09" }).returning();
  return o.id;
}

describe("delivery texts on Settings > Wording", () => {
  it("start word for word as Abraham's approved texts; customer-facing (not staff only)", () => {
    for (const [k, t] of Object.entries(DELIVERY_TEMPLATES)) expect(WORD_DEFS.find((d) => d.id === `deliverytext.${k}`)?.text).toBe(t.body);
    expect(WORD_SECTIONS.deliverytexts.staff).toBeFalsy();
  });

  it("the text a driver sends is the Owner's words", async () => {
    const id = await order();
    expect((await sendTemplateAction(id, "on_the_way")).ok).toBe(true);
    // O26 (Dec 4): each delivery text is in the Activity log with the order and the template
    expect((await db.select().from(schema.auditLog)).some((l) => l.action === "delivery.text_sent" && l.entityId === String(id) && (l.after as { template?: string })?.template === "on_the_way")).toBe(true);
    expect(h.sent.at(-1)?.body).toBe(DELIVERY_TEMPLATES.on_the_way.body);
    await saveSetting(WORD_KEY("deliverytext.on_the_way") as never, "Hello from Hup Up Attractions. Your driver is on the way!" as never, null, "test");
    clearWordsCache();
    expect((await sendTemplateAction(id, "on_the_way")).ok).toBe(true);
    expect(h.sent.at(-1)?.body).toBe("Hello from Hup Up Attractions. Your driver is on the way!");
  });

  it("each driver text sent leaves an Activity log row (who, which order, which text, whether it went), without the phone number", async () => {
    const { eq, and } = await import("drizzle-orm");
    const id = await order();
    expect((await sendTemplateAction(id, "on_the_way")).ok).toBe(true);
    const rows = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "delivery.text_sent"), eq(schema.auditLog.entityId, String(id))));
    expect(rows).toHaveLength(1);
    expect(rows[0].after).toMatchObject({ template: "on_the_way", texted: true, emailed: false, photo: false });
    expect(JSON.stringify(rows[0].after)).not.toContain("8455550411");
    // a refused text (not an approved key) records nothing
    expect((await sendTemplateAction(id, "constructor")).ok).toBe(false);
    expect(await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "delivery.text_sent"), eq(schema.auditLog.entityId, String(id))))).toHaveLength(1);
  });
});
