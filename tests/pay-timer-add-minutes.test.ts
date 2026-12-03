import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Long list item B (paths without tests): the pay page's "Need more time? Add 3 minutes" button reads two Admin
 * settings, payAddMinutes (how many minutes it adds, 3) and payAddWarnMinutes (it shows when this many minutes or fewer
 * are left, 1). Neither had a test. Here: the defaults, an Owner value, a value out of range falling back to today's, and
 * the button showing only inside the warning minutes.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/payments-closed", async (orig) => ({ ...(await orig<typeof import("@/lib/payments-closed")>()), refusedWindowEnd: async () => null }));

import { SETTING_DEFAULTS } from "@/lib/settings";
import { addMinutesOffer, payTimer } from "@/lib/late-payment";

const now = new Date("2028-03-07T16:00:00Z");
// one held day of a link; no adds used yet (addsUsed reads the audit log, so give the row no id that has entries)
const held = (minutesLeft: number) => [{ id: 987654, holdExpiresAt: new Date(now.getTime() + minutesLeft * 60_000) }] as never;

beforeEach(() => {
  h.s = {};
});

describe("pay page add-minutes button settings", () => {
  it("defaults are today's: 3 minutes added, shown at 1 minute or less", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payAddMinutes).toBe("3");
    expect((SETTING_DEFAULTS as Record<string, unknown>).payAddWarnMinutes).toBe("1");
    const t = await payTimer();
    expect([t.add, t.warn]).toEqual([3, 1]);
  });
  it("the Owner's own values are used", async () => {
    h.s = { payAddMinutes: "5", payAddWarnMinutes: "2" };
    const t = await payTimer();
    expect([t.add, t.warn]).toEqual([5, 2]);
  });
  it("a value out of range or not a number falls back to today's", async () => {
    h.s = { payAddMinutes: "0", payAddWarnMinutes: "abc" };
    expect([(await payTimer()).add, (await payTimer()).warn]).toEqual([3, 1]);
    h.s = { payAddMinutes: "31", payAddWarnMinutes: "31" };
    expect([(await payTimer()).add, (await payTimer()).warn]).toEqual([3, 1]);
  });
  it("the button shows only inside the warning minutes, and offers the set minutes", async () => {
    h.s = { payAddMinutes: "4", payAddWarnMinutes: "2" };
    const far = await addMinutesOffer([987654], now, held(3));
    expect(far.show).toBe(false);
    const near = await addMinutesOffer([987654], now, held(2));
    expect(near).toMatchObject({ show: true, minutes: 4 });
  });
});
