import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.4-9 (Website-First p.6, Dec 3, 2026): read the order back before booking. Switch posReadBackOn, Off by
   default (Book It books at once, as today); On: the server refuses a new booking without the Confirmed tick. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { readBackLines, readBackRefusal, READ_BACK_REFUSAL } from "@/lib/read-back";
import { SETTING_DEFAULTS } from "@/lib/settings";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T21:00:00Z"));
});
afterAll(() => vi.useRealTimers());

let product = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  product = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 20, active: true }).returning())[0].id;
});
const booking = (extra: Record<string, unknown> = {}) =>
  createBookingAction({ name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0188", address: "4 Garfield Road, Kiryas Joel, NY 10950", date: "2026-12-16", items: { [product]: 1 }, payment: "later", ...extra } as Parameters<typeof createBookingAction>[0]);

describe("read the order back before booking (WF-4.4-9)", () => {
  it("the summary has every line in reading order, and says what is missing", () => {
    expect(readBackLines({ date: "Wednesday, December 16, 2026", pickup: "Thursday, December 17, 2026", address: "4 Garfield Road", items: [{ name: "Royal Castle", qty: 2 }, { name: "Slide", qty: 0 }], totalCents: 41234, itemsCents: 37998, phone: "(845) 555-0188" })).toEqual([
      ["Event Date", "Wednesday, December 16, 2026"],
      ["Pickup", "Thursday, December 17, 2026"],
      ["Address", "4 Garfield Road"],
      ["Items", "2 × Royal Castle"],
      ["Total", "$412.34"],
      ["Phone", "(845) 555-0188"],
    ]);
    const empty = Object.fromEntries(readBackLines({ date: "", pickup: null, address: " ", items: [], totalCents: null, itemsCents: 18999, phone: "" }));
    expect(empty).toEqual({ "Event Date": "Not chosen", Pickup: "Not known yet", Address: "None given", Items: "None", Total: "$189.99 (items only, until the address is priced)", Phone: "None given" });
  });
  it("Off (default): books at once, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).posReadBackOn).toBe(false);
    expect(readBackRefusal(false, undefined)).toBeNull();
    const r = await booking();
    expect(r.ok, r.message).toBe(true);
  });
  it("On: no Confirmed tick, no booking; with the tick it books", async () => {
    await saveSetting("posReadBackOn" as never, true as never, null, "test");
    try {
      const before = (await db.select().from(schema.orders)).length;
      const r = await booking();
      expect(r).toEqual({ ok: false, message: READ_BACK_REFUSAL });
      expect((await booking({ readBackConfirmed: "yes" })).ok).toBe(false); // only a real tick counts
      expect((await db.select().from(schema.orders)).length).toBe(before);
      const ok = await booking({ readBackConfirmed: true });
      expect(ok.ok, ok.message).toBe(true);
    } finally {
      await saveSetting("posReadBackOn" as never, false as never, null, "test");
    }
  });
  it("New Booking opens the summary from Book It only while the switch is on, never on Edit Order", () => {
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("props.readBack && !edit ? (setReadBackOpen(true)");
    expect(form).toContain("disabled={pending || !readBackTick} onClick={() => submit(true)}");
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("readBack={(settings as unknown as Record<string, unknown>).posReadBackOn === true}");
  });
  it("audit: a change after the read-back clears Confirmed", () => {
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("useEffect(() => setReadBackTick(false), [date, qty, thuSun, setupOn, form.name, form.phone, form.email, form.address, form.deliveryTime]);");
  });
});
