import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* O-09 (deep check, Dec 2, 2026), test added by the Other deep audit (Dec 4): CANCEL texted by a number with an upcoming
   booking alerts the Owner (Owner alerts > cancel_text, Off by default) to call them; the opt-out and the booking are
   never changed, and nothing goes to the customer. In-memory database; the alert is captured, nothing is sent. */
const h = vi.hoisted(() => ({ alerts: [] as { id: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/owner-alert-routes", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  ownerAlertEmail: async (id: string, _to: string, subject: string, body: string) => (h.alerts.push({ id, subject, body }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { CANCEL_TEXT, cancelTextAlert } from "@/lib/cancel-text-alert";
import { OWNER_ALERT_LIST } from "@/lib/owner-alert-routes";

const NOW = new Date("2027-03-03T17:00:00Z");
const PHONE = "+18455550901";
let cust = 0;
const ids: Record<string, number> = {};
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Rivka Weiss", phone: PHONE }).returning();
  cust = c.id;
  const add = async (k: string, v: Partial<typeof schema.orders.$inferInsert>) => {
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", eventDate: "2027-03-10", pickupDate: "2027-03-11", ...v } as typeof schema.orders.$inferInsert).returning();
    ids[k] = o.id;
  };
  await add("past", { customerId: c.id, textPhone: PHONE, eventDate: "2027-02-20", pickupDate: "2027-02-21" });
  await add("cancelled", { customerId: c.id, textPhone: PHONE, status: "CANCELLED", eventDate: "2027-03-05" });
  await add("later", { customerId: c.id, textPhone: PHONE, eventDate: "2027-03-20", pickupDate: "2027-03-21" });
  await add("soon", { customerId: c.id, eventDate: "2027-03-08", pickupDate: "2027-03-09" }); // by the customer, no text number
});

describe("O-09: CANCEL texted with an upcoming booking", () => {
  it("the words that count: cancel, canceled, cancelled, cancelling, cancellation (whole words only)", () => {
    for (const t of ["CANCEL", "cancel please", "I cancelled", "canceled", "cancelling the order", "Cancellation"]) expect(CANCEL_TEXT.test(t), t).toBe(true);
    for (const t of ["STOP", "can't come", "cancels", "uncancel"]) expect(CANCEL_TEXT.test(t), t).toBe(false);
  });

  it("alerts with the nearest live upcoming booking (not a past or cancelled one); internal words only", async () => {
    h.alerts.length = 0;
    expect(await cancelTextAlert(PHONE, "CANCEL", cust, NOW)).toEqual({ alerted: true, orderId: ids.soon });
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0].id).toBe("cancel_text");
    expect(h.alerts[0].subject).toBe(`Rivka Weiss texted CANCEL and has a booking on 2027-03-08 (#${ids.soon})`);
    expect(h.alerts[0].body).toContain("was not changed. Please call them");
  });

  it("by the text number alone (no customer found) it still finds the booking", async () => {
    h.alerts.length = 0;
    expect(await cancelTextAlert(PHONE, "cancel", null, NOW)).toEqual({ alerted: true, orderId: ids.later });
    expect(h.alerts[0].subject).toContain(`${PHONE} texted CANCEL`);
  });

  it("no cancel word, or no upcoming booking: no alert", async () => {
    h.alerts.length = 0;
    expect(await cancelTextAlert(PHONE, "STOP", cust, NOW)).toEqual({ alerted: false });
    expect(await cancelTextAlert("+18455550999", "CANCEL", null, NOW)).toEqual({ alerted: false });
    expect(await cancelTextAlert(PHONE, "CANCEL", cust, new Date("2027-04-01T17:00:00Z"))).toEqual({ alerted: false });
    expect(h.alerts).toHaveLength(0);
  });

  it("Off by default on Owner alerts; called from the incoming-text handler after a STOP-type opt-out (with or without a customer)", () => {
    expect(OWNER_ALERT_LIST.find((a) => a.id === "cancel_text")).toMatchObject({ defaultOff: true });
    const src = readFileSync("src/lib/sms-inbound.ts", "utf8");
    expect(src).toContain('if (keyword === "stop" && !resume)\n');
    expect(src).toContain("m.cancelTextAlert(from, text, customer?.id ?? null)");
  });
});
