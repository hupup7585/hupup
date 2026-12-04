import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P-D (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved with an A2P check): one text after a missed call (Admin
 * "phoneMissedCallText", Off; draft words). A2P: only a number that already agreed to order texts; never a caller who
 * did not agree, never after STOP, at most one per number per day, held over Shabbos and Yom Tov.
 */
const h = vi.hoisted(() => ({
  approved: true,
  consent: "opt_in" as string | null,
  stopped: false,
  hold: null as Date | null,
  sent: [] as { to: string; body: string; holdUntil?: Date; event?: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (h.approved ? { msg_missed_call: { text: null, audioUrl: null, approvedAt: new Date() } } : {}) }));
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<object>()), numberStopped: async () => h.stopped, consentState: async () => ({ transactional: h.consent ? { action: h.consent } : undefined }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<object>()),
  paymentTextHold: async () => h.hold,
  sendMessage: async (m: { to: string; body: string; holdUntil?: Date; event?: string }) => {
    h.sent.push(m);
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.messages).values({ direction: "out", contactPhone: m.to, toNumber: m.to, body: m.body, kind: "transactional", event: m.event, status: "queued" } as never);
    return { sent: !m.holdUntil, held: Boolean(m.holdUntil) };
  },
}));

import { db, schema } from "@/lib/db";
import { PROMPTS } from "@/lib/ivr/prompts";
import { missedReason, sendMissedCallText } from "@/lib/missed-call-text";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";

let n = 10;
const num = () => `+184555506${String(n).padStart(2, "0")}`;
const missed = (from = num(), data: Record<string, unknown> = {}) => sendMissedCallText({ callSid: "CApd", from, data, booked: false });

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.approved = true;
  h.consent = "opt_in";
  h.stopped = false;
  h.hold = null;
  h.sent = [];
  n++;
  await saveSetting("phoneMissedCallText" as never, true as never);
  await saveSetting("phoneMissedCallTextWhen" as never, "both" as never);
  await saveSetting("phoneMissedCallTextLink" as never, "book" as never);
  clearSettingsCache();
});

describe("P-D: missed-call text", () => {
  it("Off by default; the words are a draft, no contractions, one sorry", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneMissedCallText).toBe(false);
    expect(PROMPTS.msg_missed_call.pending).toBe(true);
    expect(PROMPTS.msg_missed_call.text).not.toMatch(/\b\w+'(s|t|re|ll|ve|d|m)\b/i);
    expect(PROMPTS.msg_missed_call.text.match(/sorry/gi)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(PROMPTS.msg_missed_call.text).toContain("Reply STOP to opt out.");
  });
  it("which calls count", () => {
    expect(missedReason({}, false, "both")).toBe("hung_up_before_choice");
    expect(missedReason({ menuKeys: ["1"] }, false, "both")).toBeNull();
    expect(missedReason({ menuKeys: ["1"], closedAtStart: true }, false, "both")).toBe("after_hours");
    expect(missedReason({ closedAtStart: true }, false, "hangup")).toBe("hung_up_before_choice");
    expect(missedReason({ menuKeys: ["3"], closedAtStart: true }, false, "hangup")).toBeNull();
    expect(missedReason({}, false, "after_hours")).toBeNull();
    expect(missedReason({}, true, "both")).toBeNull();
    expect(missedReason({ leftMessage: true }, false, "both")).toBeNull();
  });
  it("a number with order-text consent: one text with the booking link and the hours", async () => {
    const r = await missed();
    expect(r.sent).toBe(true);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe(num());
    expect(h.sent[0].body).toMatch(/^Hup Up Attractions: we are sorry we missed your call\. You can book online any time at https:\/\/[^ ]+\/book\. Our customer service hours: .+\. Reply STOP to opt out\.$/);
  });
  it("A2P: a caller who never agreed to texts is never texted", async () => {
    h.consent = null;
    expect((await missed()).reason).toMatch(/no order-text consent/);
    h.consent = "opt_out";
    expect((await missed()).sent).toBe(false);
    expect(h.sent).toHaveLength(0);
  });
  it("never after STOP, never with the words waiting, never when off, never to a hidden number", async () => {
    h.stopped = true;
    expect((await missed()).reason).toBe("replied STOP");
    h.stopped = false;
    h.approved = false;
    expect((await missed()).reason).toBe("words waiting for Abraham");
    h.approved = true;
    expect((await missed("")).reason).toBe("no number that can get texts");
    await saveSetting("phoneMissedCallText" as never, false as never);
    clearSettingsCache();
    expect((await missed()).reason).toBe("off");
    expect(h.sent).toHaveLength(0);
  });
  it("at most one per number per day", async () => {
    expect((await missed()).sent).toBe(true);
    expect((await missed()).reason).toBe("already texted today");
    expect((await missed("+18455550699")).sent).toBe(true);
    expect(h.sent).toHaveLength(2);
  });
  it("Shabbos or Yom Tov: held until it is out", async () => {
    h.hold = new Date("2027-01-09T23:30:00Z");
    const r = await missed();
    expect(r.held).toBe(true);
    expect(h.sent[0].holdUntil).toEqual(h.hold);
  });
  it("the home page link from Admin", async () => {
    await saveSetting("phoneMissedCallTextLink" as never, "home" as never);
    clearSettingsCache();
    await missed();
    expect(h.sent[0].body).toMatch(/any time at https:\/\/[^ /]+\. Our/);
  });
});
