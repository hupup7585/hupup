import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-09 (deep check, Dec 2, 2026): a customer with an upcoming booking who texts CANCEL is unsubscribed (CANCEL is a
   carrier opt-out word, unchanged) and, only when the Owner turned the "cancel_text" alert on, the Owner gets an email
   to call them. Off by default. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({ ...(await orig<typeof import("@/lib/sms")>()), sendMessage: async () => ({ sent: true, messageId: 0 }) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { handleInboundSms } from "@/lib/sms-inbound";
import { ALERTS_KEY, OWNER_ALERT_LIST, loadAlerts, routeOf } from "@/lib/owner-alert-routes";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
process.env.ADMIN_EMAIL = "owner@example.com";
let n = 0;
let phone = "";
const text = (Body: string) => handleInboundSms({ From: phone, To: "+18454157585", Body, MessageSid: `SMo09${++n}` });
const book = async (eventDate: string, status = "CONFIRMED") => {
  const [c] = await db.insert(schema.customers).values({ phone, name: "Sara K" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: status as never, channel: "PHONE", customerId: c.id, eventDate, pickupDate: eventDate, subtotalCents: 1000, totalCents: 1000 }).returning();
  return o;
};
const turnOn = async () => {
  await publishNow(ALERTS_KEY, JSON.stringify({ routes: { cancel_text: { on: true, via: "email", staff: [] } }, infoTextPhone: "" }), null, "test").catch(() => undefined); // already on
  clearSettingsCache();
};
const optedOut = async () => (await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0].smsOptOut;

beforeEach(() => {
  phone = `+1845556${String(1000 + ++n).slice(-4)}`;
  h.emails = [];
});

describe("CANCEL alert", () => {
  it("is in the Owner alerts list and off by default", async () => {
    expect(OWNER_ALERT_LIST.find((a) => a.id === "cancel_text")?.offByDefault).toBe(true);
    expect(routeOf(await loadAlerts(), "cancel_text").on).toBe(false);
    expect(routeOf(await loadAlerts(), "delivery_problem").on).toBe(true); // the others stay on
  });
  it("off (default): CANCEL opts out as today, no alert", async () => {
    await book("2099-06-01");
    const r = await text("CANCEL");
    expect(r.keyword).toBe("stop");
    expect(await optedOut()).toBe(true);
    expect(h.emails.filter((e) => e.subject.includes("CANCEL"))).toEqual([]);
  });
  it("on: CANCEL with an upcoming booking emails the Owner; the opt-out is unchanged", async () => {
    await turnOn();
    const o = await book("2099-06-02");
    await text("Cancel");
    expect(await optedOut()).toBe(true);
    const e = h.emails.find((x) => x.subject.includes("CANCEL"));
    expect(e?.to).toBe("owner@example.com");
    expect(e?.subject).toContain(`#${o.id}`);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("CONFIRMED");
  });
  it("on: no alert for a past or cancelled booking, or for STOP", async () => {
    await turnOn();
    await book("2020-01-01");
    await text("CANCEL");
    phone = `+1845557${String(1000 + ++n).slice(-4)}`;
    await book("2099-06-03", "CANCELLED");
    await text("CANCEL");
    phone = `+1845558${String(1000 + ++n).slice(-4)}`;
    await book("2099-06-04");
    await text("STOP");
    expect(h.emails.filter((e) => e.subject.includes("CANCEL"))).toEqual([]);
  });
});
