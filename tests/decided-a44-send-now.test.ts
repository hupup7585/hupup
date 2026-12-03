import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decided item A44: held staff texts and info@ emails wait until after Shabbos or Yom Tov (the decision, default);
   the Owner's Send Now (Off) sends one right away, logged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { bookingLock } from "@/lib/jewish-calendar";
import { sendHeldStaffTextNow, sendMessage } from "@/lib/sms";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { staffSendNowOn } from "@/lib/send-now";

let candles: Date;
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
beforeAll(async () => {
  let t = new Date("2026-12-04T19:00:00Z");
  while (!bookingLock(t).locked) t = min(t, 1);
  candles = t;
  await db.insert(schema.smsConsents).values({ phone: "+18455550611", scope: "transactional", action: "opt_in", source: "test" } as never);
});

describe("A44: Send Now", () => {
  it("Off by default (held ones wait, the decision)", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).staffSendNowOn).toBe(false);
    expect(staffSendNowOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
  });
  it("sends a held staff text once; anything else is left alone", async () => {
    const r = await sendMessage({ to: "+18455550611", body: "We got your message.", kind: "transactional", event: "staff_reply", now: min(candles, -5) });
    expect(r).toMatchObject({ sent: false, held: true });
    expect(await sendHeldStaffTextNow(r.messageId!)).toBe(true);
    const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, r.messageId!));
    expect(m.status).not.toBe("held");
    // a second press does nothing (it is no longer held)
    expect(await sendHeldStaffTextNow(r.messageId!)).toBe(false);
    expect(await sendHeldStaffTextNow(999999)).toBe(false);
  });
  it("Owner only, behind the switch, logged; the scheduler's run is unchanged", () => {
    for (const f of ["src/app/admin/(app)/messages/actions.ts", "src/app/admin/(app)/inbox/actions.ts"]) {
      const a = readFileSync(f, "utf8");
      expect(a).toContain('if (s.role !== "owner") return; // the Owner only (not someone given the section)');
      expect(a).toMatch(/action: "(sms|inbox)\.send_now"/);
    }
    const inbox = readFileSync("src/lib/inbox.ts", "utf8");
    expect(inbox).toContain('if (bookingLock(now, (await getSettings()) as never).locked) return { due: 0, sent: 0, waiting: "Shabbos or Yom Tov" };');
    expect(inbox).toContain("for (const x of due) if (await sendOneScheduled(x)) sent++;");
  });
});
