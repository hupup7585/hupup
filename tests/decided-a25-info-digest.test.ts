import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/* Decided item A25: a text for each info@ email (the decision, default); the digest and once-a-day alternatives. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], st: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async () => ({ sent: true }),
  sendSms: async (to: string, body: string) => (h.texts.push({ to, body }), { sent: true }),
}));
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<typeof import("@/lib/settings")>()), getSettings: async () => h.st }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { infoTextMode, sendInfoDigest, digestText } from "@/lib/info-digest";

const T0 = new Date("2026-12-03T15:00:00Z");
beforeEach(() => {
  h.texts.length = 0;
});

describe("A25: info@ email texts", () => {
  it("each email by default (the decision); digest and daily are the alternatives", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).infoTextMode).toBe("each");
    expect(infoTextMode({})).toBe("each");
    expect(infoTextMode({ infoTextMode: "digest" })).toBe("digest");
    expect(infoTextMode({ infoTextMode: "weekly" })).toBe("each");
    const inbox = readFileSync("src/lib/inbox.ts", "utf8");
    expect(inbox).toContain('if (infoTextMode((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>) !== "each") return;');
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain('runJob("info@ emails digest text"');
  });

  it("each email: the digest job sends nothing", async () => {
    h.st = { infoTextMode: "each" };
    expect((await sendInfoDigest(T0)).sent).toBe(false);
    expect(h.texts).toEqual([]);
  });

  it("digest: one text listing the new emails (not trashed or spam), then nothing until more come in", async () => {
    h.st = { infoTextMode: "digest" };
    expect((await sendInfoDigest(T0)).why).toBe("no new email");
    const e = schema.inboxEmails;
    await db.insert(e).values([
      { fromAddress: "sara@example.com", fromName: "Sara Klein", subject: "Bounce house for Sunday", receivedAt: new Date(T0.getTime() - 3600_000) } as typeof e.$inferInsert,
      { fromAddress: "x@example.com", fromName: null, subject: null, receivedAt: new Date(T0.getTime() - 1800_000) } as typeof e.$inferInsert,
      { fromAddress: "junk@example.com", fromName: "Junk", subject: "Win", receivedAt: new Date(T0.getTime() - 1800_000), spamAt: T0 } as typeof e.$inferInsert,
    ]);
    const r = await sendInfoDigest(T0);
    expect(r).toMatchObject({ sent: true, count: 2 });
    expect(h.texts).toHaveLength(1);
    expect(h.texts[0].to).toBe("+18457777585");
    expect(h.texts[0].body).toContain("2 new info@ emails since");
    expect(h.texts[0].body).toContain("1) Sara Klein: Bounce house for Sunday 2) x@example.com: (no subject)");
    expect(h.texts[0].body).not.toContain("Junk");
    // the audit row is written now (real time), so the next run finds nothing newer
    expect((await sendInfoDigest(new Date())).why).toBe("no new email");
  });

  it("daily: skipped when the last digest went out less than 20 hours ago", async () => {
    h.st = { infoTextMode: "daily" };
    expect((await sendInfoDigest(new Date(Date.now() + 3600_000))).why).toBe("sent less than a day ago");
  });

  it("info@ texts Off on Owner Alerts: no digest either", async () => {
    h.st = { infoTextMode: "digest", ownerAlertRoutes: JSON.stringify({ routes: { info_email_text: { on: false, via: "text", staff: [] } }, infoTextPhone: "" }) };
    expect((await sendInfoDigest(T0)).why).toBe("info@ texts are off on Owner Alerts");
  });

  it("A516 audit (Dec 4): while the hide switch is on, an email the Owner hid is left out", async () => {
    const at = new Date(Date.now() + 60_000);
    await db.insert(schema.inboxEmails).values([
      { fromAddress: "a@example.com", fromName: "Shown", subject: "Party", receivedAt: at } as typeof schema.inboxEmails.$inferInsert,
      { fromAddress: "b@example.com", fromName: "Hidden One", subject: "Private", receivedAt: at, hiddenAt: at } as typeof schema.inboxEmails.$inferInsert,
    ]);
    h.st = { infoTextMode: "digest", inboxHideOn: true };
    expect(await sendInfoDigest(new Date(Date.now() + 120_000))).toMatchObject({ sent: true, count: 1 });
    expect(h.texts[0].body).toContain("Shown");
    expect(h.texts[0].body).not.toContain("Hidden One");
  });

  it("lists at most 8 and says how many more", () => {
    const list = Array.from({ length: 10 }, (_, i) => ({ fromName: `N${i}`, fromAddress: "a@b.c", subject: "S" }));
    const t = digestText(list, T0);
    expect(t).toContain("10 new info@ emails since");
    expect(t).toContain("and 2 more");
    expect(t).toContain("8) N7: S");
    expect(t).not.toContain("9) ");
  });
});
