import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * Deep check W-03 (Dec 2, 2026). Abraham, Nov 30, 2026, 4:09 PM ET (final): order emails (customer and owner) are held
 * from the zman Friday / Erev Yom Tov and go out after Shabbos / Yom Tov ends (Rabbeinu Tam, the phone's reopen time).
 * Catalog emails, sign-in codes and auto-replies go at once. Switch emailHoldRestOn (On as decided) + which kinds.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { sendEmail } from "@/lib/notify";
import { sendHeldEmails } from "@/lib/held-emails";
import { bookingLock } from "@/lib/jewish-calendar";
import { getSettings, saveSetting } from "@/lib/settings";

const FRIDAY_NIGHT = new Date("2026-12-04T23:30:00Z"); // Fri Dec 4, 2026, 6:30 PM ET: after candle lighting
const SUNDAY = new Date("2026-12-06T15:00:00Z");
const PESACH_THU = new Date("2027-04-22T18:00:00Z"); // first days of Pesach 2027 (Thu, Fri) run into Shabbos
const at = (d: Date) => vi.setSystemTime(d);
const held = async () => db.select().from(schema.heldEmails);

afterEach(() => vi.useRealTimers());

describe("W-03: order emails wait over Shabbos and Yom Tov", () => {
  it("Friday after the zman: a receipt is kept (with its summary card), the catalog and a sign-in code go at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(FRIDAY_NIGHT);
    const r = await sendEmail("c@example.com", "Order #1001 confirmed", "Thank you", [], { card: { html: "<b>x</b>", text: "x" }, hold: "receipt" });
    expect(r.sent).toBe(true);
    const lock = bookingLock(FRIDAY_NIGHT, (await getSettings()) as never);
    expect(r.held?.getTime()).toBe(lock.opensAt!.getTime()); // Rabbeinu Tam plus the reopen minutes
    expect((await sendEmail("c@example.com", "Our catalog", "here", [], { kind: "catalog" })).held).toBeUndefined();
    expect((await sendEmail("c@example.com", "Your code", "123456", [], { kind: "code" })).held).toBeUndefined();
    const rows = await held();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ toAddress: "c@example.com", holdKind: "receipt" });
    expect((rows[0].opts as { card?: unknown }).card).toEqual({ html: "<b>x</b>", text: "x" });
    // still Shabbos: nothing goes out
    expect((await sendHeldEmails(new Date(lock.opensAt!.getTime() - 60_000))).sent).toBe(0);
    // after the reopen time: sent once, never twice
    expect((await sendHeldEmails(new Date(lock.opensAt!.getTime() + 60_000))).sent).toBe(1);
    expect((await sendHeldEmails(new Date(lock.opensAt!.getTime() + 120_000))).sent).toBe(0);
    expect((await held())[0].sentAt).toBeInstanceOf(Date);
  });

  it("a weekday: goes at once; Off or an unticked kind: goes at once, as before", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(SUNDAY);
    expect((await sendEmail("c@example.com", "s", "b", [], { hold: "receipt" })).held).toBeUndefined();
    at(FRIDAY_NIGHT);
    await saveSetting("emailHoldRestKinds" as never, "receipt" as never);
    expect((await sendEmail("o@example.com", "New order", "b", [], { hold: "ownerOrder" })).held).toBeUndefined();
    await saveSetting("emailHoldRestOn" as never, false as never);
    expect((await sendEmail("c@example.com", "s", "b", [], { hold: "receipt" })).held).toBeUndefined();
    await saveSetting("emailHoldRestOn" as never, true as never);
    await saveSetting("emailHoldRestKinds" as never, (await import("@/lib/held-email-kinds")).HOLD_KINDS_DEFAULT as never);
  });

  it("Yom Tov into Shabbos: sent only after the last day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(PESACH_THU);
    const r = await sendEmail("c@example.com", "Order #1002 confirmed", "Thank you", [], { hold: "receipt" });
    expect(r.held!.getTime()).toBeGreaterThan(new Date("2027-04-24T22:00:00Z").getTime()); // Motzei Shabbos, Apr 24
  });

  it("every order email is tagged; codes, catalog and auto-replies are not", () => {
    const tagged: [string, string][] = [
      ["src/lib/payment-result.ts", 'hold: "receipt"'], ["src/lib/payment-result.ts", 'hold: "ownerOrder"'], ["src/lib/phone-receipt.ts", 'hold: "receipt"'],
      ["src/lib/late-payment.ts", 'hold: "latePayment"'], ["src/lib/ivr/flow.ts", 'hold: "payLink"'], ["src/lib/notify.ts", 'hold: "orderText"'],
      ["src/lib/refunds.ts", 'hold: "ownerMoney"'], ["src/lib/hangup-checks.ts", 'hold: "ownerMoney"'], ["src/lib/stripe-ops.ts", 'hold: "ownerMoney"'],
    ];
    for (const [f, t] of tagged) expect(readFileSync(f, "utf8"), f).toContain(t);
    for (const f of ["src/lib/catalog-send.ts", "src/lib/auth.ts", "src/lib/email-auto-replies.ts"]) expect(readFileSync(f, "utf8"), f).not.toContain("hold:");
  });
});
