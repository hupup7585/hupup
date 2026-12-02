import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q59 (Abraham, Dec 1, 2026, 10:32 PM ET): staff texts and info@ emails typed in Admin during Shabbos or Yom Tov are held
   and sent automatically after the pause. Pause = 15 minutes before candle lighting until 10 minutes after havdalah,
   Monroe NY 10950. The message shows "Held until after Shabbos/Yom Tov". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));
vi.mock("@/lib/inbox", async (orig) => ({ ...(await orig<typeof import("@/lib/inbox")>()), repliesActive: () => true }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { bookingLock } from "@/lib/jewish-calendar";
import { HELD_LABEL, staffPause } from "@/lib/staff-pause";
import { processHeldPromotions, sendMessage } from "@/lib/sms";
import { sendNewEmailAction } from "@/app/admin/(app)/inbox/actions";
import { sendScheduledEmails } from "@/lib/inbox";

// Shabbos Dec 4-5, 2026 in Monroe: candle lighting (the lock's start) and havdalah (when it opens again)
let candles: Date;
let havdalah: Date;
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
beforeAll(() => {
  let t = new Date("2026-12-04T19:00:00Z"); // Friday 2 PM ET
  while (!bookingLock(t).locked) t = min(t, 1);
  candles = t;
  havdalah = bookingLock(t).opensAt!;
});
afterEach(() => vi.useRealTimers());
beforeAll(async () => {
  for (const phone of ["+18455550601", "+18455550602"]) await db.insert(schema.smsConsents).values({ phone, scope: "transactional", action: "opt_in", source: "test" } as never);
});

describe("Q59: the Shabbos / Yom Tov pause", () => {
  it("runs from 15 minutes before candle lighting until 10 minutes after havdalah", () => {
    expect(staffPause(min(candles, -16)).paused).toBe(false);
    expect(staffPause(min(candles, -14))).toEqual({ paused: true, until: min(havdalah, 10) });
    expect(staffPause(min(candles, 600)).paused).toBe(true);
    expect(staffPause(min(havdalah, 5))).toEqual({ paused: true, until: min(havdalah, 10) });
    expect(staffPause(min(havdalah, 11)).paused).toBe(false);
    expect(havdalah.getTime() - candles.getTime()).toBeGreaterThan(24 * 3_600_000);
  });

  it("holds a staff text typed during the pause and sends it by itself after", async () => {
    const now = min(candles, -5);
    const r = await sendMessage({ to: "+18455550601", body: "We got your message, thank you.", kind: "transactional", event: "staff_reply", now });
    expect(r).toMatchObject({ sent: false, held: true });
    const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, r.messageId!));
    expect(m.status).toBe("held");
    expect(m.sendAfter).toEqual(min(havdalah, 10));
    // still in the pause: it waits
    await processHeldPromotions(min(havdalah, 5));
    expect((await db.select().from(schema.messages).where(eq(schema.messages.id, m.id)))[0].status).toBe("held");
    // after the pause: it goes out
    const out = await processHeldPromotions(min(havdalah, 11));
    expect(out.sent).toBe(1);
    expect((await db.select().from(schema.messages).where(eq(schema.messages.id, m.id)))[0].status).not.toBe("held");
  });

  it("sends a staff text right away outside the pause", async () => {
    const r = await sendMessage({ to: "+18455550602", body: "Thank you.", kind: "transactional", event: "staff_reply", now: min(candles, -60) });
    expect(r.held).toBeFalsy();
  });

  it("holds an info@ email typed during the pause as a scheduled email for the end of the pause", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(min(candles, 30));
    const r = await sendNewEmailAction("customer@example.com", "Your order", "Thank you for your order.", []);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(new RegExp(`^${HELD_LABEL}\\. It goes out by itself at `));
    const [d] = await db.select().from(schema.inboxDrafts).where(eq(schema.inboxDrafts.subject, "Your order"));
    expect(d.sendAt).toEqual(min(havdalah, 10));
    expect(d.sendError).toBe(HELD_LABEL);
    expect(await db.select().from(schema.inboxReplies)).toHaveLength(0); // nothing went out
    // not sent during Shabbos, nor in the 10 minutes after havdalah (it is not due yet)
    expect((await sendScheduledEmails(min(candles, 60))).waiting).toBe("Shabbos or Yom Tov");
    expect((await sendScheduledEmails(min(havdalah, 5))).due).toBe(0);
    expect((await sendScheduledEmails(min(havdalah, 11))).due).toBe(1);
  });

  it("shows the held label on the text, and replies held for the pause go out as replies", () => {
    expect(readFileSync("src/app/admin/(app)/messages/page.tsx", "utf8")).toContain('m.status === "held" && m.event === "staff_reply" ? "Held until after Shabbos/Yom Tov"');
    const inbox = readFileSync("src/lib/inbox.ts", "utf8");
    expect(inbox).toContain("x.replyToEmailId\n        ? await sendReply(");
    const actions = readFileSync("src/app/admin/(app)/inbox/actions.ts", "utf8");
    expect(actions.match(/await holdForPause\(/g)?.length).toBe(2);
  });
});
