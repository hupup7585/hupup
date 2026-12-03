import { beforeAll, describe, expect, it, vi } from "vitest";

/* Payments open question PA-01: the payment link can close N minutes before the Shabbos cut-off (default: at the cut-off, today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { payLinkClosed, payLinkLeadMinutes, paymentsClosed } from "@/lib/payments-closed";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

let cutoff: Date;
beforeAll(async () => {
  // the first minute the payments close on Friday Dec 4, 2026 (found, so the test follows the cut-off rule in force)
  let t = new Date("2026-12-04T17:00:00Z");
  while (!(await paymentsClosed(t))) t = new Date(t.getTime() + 60_000);
  cutoff = t;
});
const before = (m: number) => new Date(cutoff.getTime() - m * 60_000);

describe("PA-01: payment link closes before the cut-off", () => {
  it("defaults: at the cut-off (today)", async () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.payLinkCutoffMode, d.payLinkCloseBeforeCutoffMinutes]).toEqual(["atCutoff", "0"]);
    expect(await payLinkClosed(before(11))).toBeNull();
    expect(await payLinkClosed(before(1))).toBeNull();
    expect(await payLinkClosed(cutoff)).not.toBeNull();
  });

  it("phoneMinutes: the phone card stop (10 by default)", async () => {
    await saveSetting("payLinkCutoffMode" as never, "phoneMinutes" as never);
    expect(await payLinkClosed(before(11))).toBeNull();
    const c = await payLinkClosed(before(9));
    expect(c).not.toBeNull();
    expect(c?.lines).toEqual((await paymentsClosed(cutoff))?.lines); // the same closed notice
    expect(await payLinkClosed(before(1))).not.toBeNull();
  });

  it("ownMinutes: its own minutes (0 = at the cut-off)", async () => {
    await saveSetting("payLinkCutoffMode" as never, "ownMinutes" as never);
    expect(await payLinkClosed(before(1))).toBeNull();
    await saveSetting("payLinkCloseBeforeCutoffMinutes" as never, "30" as never);
    expect(await payLinkClosed(before(31))).toBeNull();
    expect(await payLinkClosed(before(29))).not.toBeNull();
    expect(payLinkLeadMinutes({ payLinkCutoffMode: "ownMinutes", payLinkCloseBeforeCutoffMinutes: "99" })).toBe(0);
    await saveSetting("payLinkCutoffMode" as never, "atCutoff" as never);
  });
});
