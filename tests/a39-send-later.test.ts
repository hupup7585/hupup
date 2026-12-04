import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* A39 (Complete Rental System checklist p.24): scheduled texts. Off (texts go at once, today). On: the Owner's reply
   box takes a Send Later time (Eastern); the text is held with that time and the held-texts job sends it then. In-memory
   database; Twilio is a stand-in, nothing is sent. */
const h = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], n: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: Object.assign(() => ({ update: async () => ({}) }), { create: async (p: Record<string, unknown>) => (h.sent.push(p), { sid: `SMlater${++h.n}`, status: "queued" }) }) }),
}));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: 1, role: "owner", name: "Owner", phone: "+18457777585" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { readFileSync } from "node:fs";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { sendReplyAction } from "@/app/admin/(app)/messages/actions";
import { scheduledTextsOn, sendLaterTime } from "@/lib/scheduled-texts";

const PHONE = "+18457990926";
const send = async (body: string, sendAt = "") => {
  const fd = new FormData();
  fd.set("phone", PHONE);
  fd.set("body", body);
  fd.set("sendAt", sendAt);
  return sendReplyAction(null, fd);
};
const last = async () => (await db.select().from(schema.messages).where(eq(schema.messages.contactPhone, PHONE)).orderBy(desc(schema.messages.id)).limit(1))[0];
const inDays = (d: number) => {
  let t = new Date(Date.now() + d * 86_400_000);
  // a Saturday is Shabbos, which Send Later refuses (audit Dec 4): use the Sunday after
  if (new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(t) === "Sat") t = new Date(t.getTime() + 86_400_000);
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  return `${p}T10:30`;
};

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.vercel.app";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  process.env.SMS_TERMS_V2 = "1";
  const [c] = await db.insert(schema.customers).values({ phone: PHONE, name: "Test" }).returning();
  await db.insert(schema.smsConsents).values({ customerId: c.id, phone: PHONE, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "order texts" });
});
beforeEach(() => {
  h.sent.length = 0;
});

describe("A39: Send Later", () => {
  it("Off to start: a Send Later time is ignored and nothing is held", () => {
    expect(SETTING_DEFAULTS.scheduledTextsOn).toBe(false);
    expect(scheduledTextsOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(sendLaterTime(inDays(2), SETTING_DEFAULTS as never)).toEqual({ at: null });
  });

  it("On: checks the time (complete, at least a minute ahead, up to 30 days)", () => {
    const on = { scheduledTextsOn: true };
    const now = new Date("2026-12-03T17:00:00Z"); // noon Eastern
    expect(sendLaterTime("", on, now)).toEqual({ at: null });
    expect(sendLaterTime("2026-12-04T09:00", on, now).at?.toISOString()).toBe("2026-12-04T14:00:00.000Z");
    expect(sendLaterTime("2026-12-03T11:00", on, now).error).toMatch(/at least a minute/);
    expect(sendLaterTime("2027-01-20T09:00", on, now).error).toMatch(/30 days/);
    expect(sendLaterTime("tomorrow", on, now).error).toMatch(/choose a date/);
  });

  it("audit Dec 4: never a Send Later time inside Shabbos or Yom Tov; Twilio is never handed one", async () => {
    const on = { scheduledTextsOn: true };
    const now = new Date("2026-12-03T17:00:00Z");
    const { restNow } = await vi.importActual<typeof import("@/lib/sms")>("@/lib/sms");
    expect(restNow(new Date("2026-12-05T17:00:00Z"))).toBe(true); // Shabbos Dec 5, noon
    expect(sendLaterTime("2026-12-05T12:00", on, now, restNow).error).toMatch(/Shabbos or Yom Tov/);
    expect(sendLaterTime("2026-12-04T09:00", on, now, restNow).at?.toISOString()).toBe("2026-12-04T14:00:00.000Z"); // Friday morning
    expect(sendLaterTime("2026-12-06T09:00", on, now, restNow).at).not.toBeNull(); // Sunday
    expect(readFileSync("src/app/admin/(app)/messages/actions.ts", "utf8")).toContain('new Date(), (await import("@/lib/sms")).restNow)');
    expect(readFileSync("src/lib/sms.ts", "utf8")).toContain("if (restNow(sendAt)) return false;");
  });

  it("On: the text is saved as held with that time, not sent now; empty sends at once", async () => {
    await saveSetting("scheduledTextsOn" as never, true as never, null, "test");
    const r = await send("Your castle is reserved for Sunday.", inDays(2));
    expect(r.ok).toBe(true);
    expect(h.sent).toHaveLength(0);
    const m = await last();
    expect(m.status).toBe("held");
    expect(m.sendAfter?.getTime()).toBeGreaterThan(Date.now() + 86_400_000);
    expect((await send("Thank you!")).ok).toBe(true);
    expect(h.sent).toHaveLength(1);
    expect((await send("Too far", inDays(45))).error).toMatch(/30 days/);
  });

  it("the box shows only with the switch on, on the Owner's reply form", () => {
    expect(readFileSync("src/app/admin/(app)/messages/ReplyForm.tsx", "utf8")).toContain("{scheduleOn && (");
    expect(readFileSync("src/app/admin/(app)/messages/page.tsx", "utf8")).toContain("scheduleOn={");
  });
});
