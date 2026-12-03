import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.4-3 (Dec 3, 2026), migration 0161: an order's event details, staff only, behind eventDetailsOn (Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { eventLine, parseEventDetails } from "@/lib/event-details";
import { saveEventDetailsAction } from "@/app/admin/(app)/orders/[id]/event-details-actions";

let order = 0;
const form = (v: Record<string, string>) => {
  const f = new FormData();
  f.set("orderId", String(order));
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};

beforeAll(async () => {
  order = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 1, totalCents: 1 } as never).returning())[0].id;
});

describe("WF-4.4-3 event details", () => {
  it("Off by default; checks the phone, the guest count and plain words", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).eventDetailsOn).toBe(false);
    expect(parseEventDetails(form({ venue: "  Shul   Hall ", contactPhone: "(845) 555-0941", guests: "080" }))).toEqual({ venue: "Shul Hall", contactPhone: "+18455550941", guests: "80" });
    expect(() => parseEventDetails(form({ contactPhone: "555" }))).toThrow(/10 digits/);
    expect(() => parseEventDetails(form({ guests: "lots" }))).toThrow(/whole number/);
    expect(() => parseEventDetails(form({ venue: "<b>" }))).toThrow(/Plain words/);
  });
  it("saves and reopens all fields, logs the change, refused while off", async () => {
    const all = { venue: "Shul Hall", contact: "Mr. Ev", contactPhone: "8455550942", eventType: "Upsherin", surface: "Grass", power: "Outlet 30 feet", guests: "60" };
    expect(await run(() => saveEventDetailsAction(form(all)))).toMatch(/turned off in Settings/);
    await saveSetting("eventDetailsOn" as never, true as never);
    try {
      expect(await run(() => saveEventDetailsAction(form(all)))).toMatch(/Event details saved/);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, order));
      expect(o.eventDetails).toEqual({ ...all, contactPhone: "+18455550942" });
      expect(eventLine(o.eventDetails)).toContain("Venue Name: Shul Hall · On-Site Contact: Mr. Ev");
      expect(await run(() => saveEventDetailsAction(form(all)))).toMatch(/No changes/);
      expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.event_details"))).length).toBe(1);
    } finally {
      await saveSetting("eventDetailsOn" as never, false as never);
    }
  });
  it("the order page and the driver stop show them only while the switch is on", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("if (!ev.eventDetailsOn(");
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("{eventOn && ((line) =>");
  });
});
