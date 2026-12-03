import { describe, expect, it, vi } from "vitest";

/* Books deep check B-41 (Dec 3, 2026): the daily money summary to the Owner: Off to start; when on, one email for the
   day before; held on Shabbos and Yom Tov and sent together after. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, text: string) => (mail.sent.push({ to, subject, text }), { sent: true }) }));

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { ALERTS_KEY } from "@/lib/owner-alert-routes";
import * as S from "@/lib/books-daily-summary";

process.env.ADMIN_EMAIL = "owner@example.com";
// Wednesday Mar 3, 2027, early morning in New York; Shabbos Mar 6
const at = (iso: string) => new Date(`${iso}T09:30:00Z`);

describe("daily money summary", () => {
  it("off to start: nothing sent", async () => {
    expect(await S.sendDailySummaries(at("2027-03-03"))).toEqual({ sent: [], off: true });
    expect(mail.sent).toEqual([]);
  });

  it("content for the day before", async () => {
    await B.addEntry({ entryDate: "2027-03-02", kind: "income", amountCents: 12_000, method: "cash" }, null);
    await B.addEntry({ entryDate: "2027-03-02", kind: "refund", amountCents: 2_000, method: "cash" }, null);
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-03", pickupDate: "2027-03-03", subtotalCents: 30_000, totalCents: 30_000, paidCents: 10_000, createdAt: new Date("2027-03-02T15:00:00Z") }).returning();
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-20", pickupDate: "2027-03-20", subtotalCents: 5_000, totalCents: 5_000, paidCents: 0, taxExempt: true, createdAt: new Date("2027-02-01T15:00:00Z") });
    const s = await S.daySummary("2027-03-02");
    expect(s).toMatchObject({ byMethod: [{ method: "Cash", cents: 12_000 }], refundsCents: -2_000, netCents: 10_000, newBookings: 1, newBookingsCents: 30_000, dueTomorrow: [{ id: o.id, dueCents: 20_000 }] });
    expect(s.noCertificate).toHaveLength(1);
    const text = S.summaryText(s, (id) => String(id + 1000));
    expect(text).toContain("Tuesday, March 2");
    expect(text).toContain(`Order number ${o.id + 1000}: $200`);
  });

  it("on: sent once per day; held on Shabbos and sent together after", async () => {
    await saveSetting(ALERTS_KEY, JSON.stringify({ routes: { daily_money: { on: true, via: "email", staff: [] } }, infoTextPhone: "" }));
    expect((await S.sendDailySummaries(at("2027-03-03"))).sent).toEqual(["2027-03-02"]);
    expect(mail.sent.at(-1)?.subject).toBe("Hup Up Attractions: money summary for Tuesday, March 2");
    expect((await S.sendDailySummaries(at("2027-03-03"))).sent).toEqual([]);
    expect((await S.sendDailySummaries(at("2027-03-04"))).sent).toEqual(["2027-03-03"]);
    expect((await S.sendDailySummaries(at("2027-03-05"))).sent).toEqual(["2027-03-04"]);
    expect(await S.sendDailySummaries(at("2027-03-06"))).toEqual({ sent: [], held: "2027-03-06" });
    expect((await S.sendDailySummaries(at("2027-03-07"))).sent).toEqual(["2027-03-05", "2027-03-06"]);
    expect(mail.sent.at(-1)?.subject).toBe("Hup Up Attractions: money summary for Friday, March 5 to Shabbos, March 6");
  });
});
