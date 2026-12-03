import { beforeAll, describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: New booking's payment choices, a tick (switch) for each (cash, check, card, pay on delivery,
   payment link by text, put on hold), Owner only. A switched-off choice is not shown and a booking with it is refused;
   at least one stays on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "owner" as string };
const went: string[] = [];
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireAdmin: async () => ({ userId: null, role: who.role }),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("Owner only");
    return { userId: null, role: "owner" };
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => void went.push(u), notFound: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "outside" }),
}));
vi.mock("@/lib/delivery-flat", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-flat")>()), bookingFlatDelivery: async () => ({ cents: 1500 }) }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), addressProblem: async () => null }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { savePosPayChoicesAction } from "@/app/admin/(app)/pos/pay-choices-actions";
import { POS_PAY_CHOICES, posPayChoicesOff } from "@/lib/pos-pay-choices";
import { clearSettingsCache, getSettings } from "@/lib/settings";

let castle = 0;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
});
const book = (payment: string) =>
  createBookingAction({ name: "Leah Weiss", email: "", deliveryTime: "", notes: "", termsVia: "phone", date: "2026-12-08", items: { [castle]: 1 }, phone: "845-555-0181", address: "12 Forest Road, Monroe, NY 10950", payment, amountPaid: "232.47" } as never);
const ticks = (...on: string[]) => {
  const f = new FormData();
  for (const k of on) f.append("choice", k);
  return f;
};

describe("New booking: payment choices", () => {
  it("all six are on to start", () => {
    expect(POS_PAY_CHOICES.map(([k]) => k)).toEqual(["cash", "check", "card", "later", "link", "hold"]);
    expect(posPayChoicesOff("")).toEqual([]);
    expect(posPayChoicesOff("cash\ncheck\ncard\nlater\nlink\nhold")).toEqual([]); // never all off
  });

  it("an unticked choice is saved as off; a booking with it is refused with a plain reason; the others still work", async () => {
    await savePosPayChoicesAction(ticks("cash", "card", "later", "link", "hold")); // check off
    clearSettingsCache();
    expect(posPayChoicesOff((await getSettings()).posPayChoicesOff)).toEqual(["check"]);
    const no = await book("check");
    expect(no.ok).toBe(false);
    expect(no.message).toBe("Check is switched off for New booking. Choose another payment, or ask the Owner to switch it on.");
    const yes = await book("cash");
    expect(yes.ok, yes.message).toBe(true);
  });

  it("all unticked is refused; only the Owner can change them; the form shows only the ticked choices", async () => {
    went.length = 0;
    await savePosPayChoicesAction(ticks());
    expect(went[0]).toContain("Keep%20at%20least%20one");
    who.role = "secretary";
    await expect(savePosPayChoicesAction(ticks("cash"))).rejects.toThrow();
    who.role = "owner";
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("payChoices.map(([v, l])");
    expect(form).not.toContain('["check", "Check"]');
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain('staff.role === "owner" && !editing && ('); // not while editing an order (Edit Order, Nov 30, 2026)
  });
});

describe("New booking: item photos switch", () => {
  it("on at first; off hides the photos and the empty photo boxes; on All settings with a plain explanation", async () => {
    const { configDefs } = await import("@/lib/config-registry");
    expect((await getSettings()).posItemPhotosOn).toBe(true);
    expect(configDefs().find((d) => d.key === "posItemPhotosOn")).toMatchObject({ mode: "edit", type: "bool" });
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("showPhotos={settings.posItemPhotosOn !== false");
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("props.showPhotos === false || props.pickerStyle === \"list\" ? null");
  });
});
