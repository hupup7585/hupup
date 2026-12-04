import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Payments audit (Dec 2, 2026), question 50 parked for Abraham: box 156 tells a caller with a discount the total, the
 * discount and the new total (Nov 19), but the Discounts page said the phone never mentions it. The page now says what
 * happens, and a switch (on, as today) lets the Owner turn box 156 off. Simulated whole calls, both ways.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

const call = (sid: string, from: string, date: string) =>
  simulateCall({
    sid,
    from,
    keys: ["1", "1", "1", null, "1", date, "1", "9", "1", "0", ...CHECKOUT, "1", "1", null, null],
    before: () => {
      vi.setSystemTime(new Date(Date.now() + 8000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
    },
  });

describe("box 156: the phone says the discount (on, as today) or only the total (off)", () => {
  it("is on to start", () => {
    expect(SETTING_DEFAULTS.phoneSaysDiscount).toBe(true);
  });

  it("on: the caller with a discount hears box 156; off: not, and the discount is the same", async () => {
    const a = "+18455561001";
    const b = "+18455561002";
    await db.insert(schema.customerDiscounts).values({ phone: a, kind: "percent", percent: "10" });
    await db.insert(schema.customerDiscounts).values({ phone: b, kind: "percent", percent: "10" });
    const on = await call("CA156on", a, "0119");
    expect(on.problems, transcript(on)).toEqual([]);
    expect(on.steps.flatMap((s) => s.said).join(" "), transcript(on)).toMatch(/has been applied to your order/);
    await saveSetting("phoneSaysDiscount" as never, false as never);
    const off = await call("CA156off", b, "0126");
    expect(off.problems, transcript(off)).toEqual([]);
    expect(off.steps.flatMap((s) => s.said).join(" ")).not.toMatch(/has been applied to your order/);
    const [o1] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CA156on"));
    const [o2] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CA156off"));
    expect(o1.offerDiscountCents).toBeGreaterThan(0);
    expect(o2.offerDiscountCents).toBe(o1.offerDiscountCents);
    await saveSetting("phoneSaysDiscount" as never, true as never);
  });

  it("the Discounts page says what the phone does, with the switch and Undo", () => {
    const page = readFileSync("src/app/admin/(app)/discounts/page.tsx", "utf8");
    expect(page).not.toContain("never mentions it");
    // Q50 final (Abraham, Dec 3, 2026, 11:03 PM ET): the note says the phone tells the discount before payment, and the
    // website shows it on the order and receipt; the switch stays On by default
    expect(page).toContain("On the phone, box 156 tells the customer the discount before payment");
    expect(page).toContain("On the website, the discount shows on the order and on the receipt.");
    expect(readFileSync("src/lib/customer-discounts.ts", "utf8")).not.toContain("never mentions it");
    for (const x of ["data-phone-says-discount", "savePhoneSaysDiscountAction", "undoPhoneSaysDiscountAction"]) expect(page).toContain(x);
  });
});
