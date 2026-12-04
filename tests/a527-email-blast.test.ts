import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* A527: email newsletter (emailBlastOn, Off). */
const h = vi.hoisted(() => ({ emails: [] as { to: string; promo?: boolean }[], onSend: null as null | (() => Promise<void>) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (to: string, _s: string, _t: string, _a: unknown, o: { promo?: boolean } = {}) => (h.emails.push({ to, promo: o.promo }), await h.onSend?.(), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { BLAST_ERRORS, blastAudience, getBlast, sendBlast } from "@/lib/email-blast";

const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
beforeAll(async () => {
  await db.insert(schema.customers).values([
    { name: "A", phone: "+18455550101", email: "a@example.com", marketingOptIn: true },
    { name: "B", phone: "+18455550102", email: "B@example.com", marketingOptIn: true },
    { name: "C", phone: "+18455550103", email: "c@example.com", marketingOptIn: false },
    { name: "D", phone: "+18455550104", marketingOptIn: true },
  ] as never);
});
beforeEach(() => {
  h.emails = [];
});

const WED = new Date("2026-12-02T16:00:00Z"); // a weekday afternoon (not Shabbos or Yom Tov)

describe("email newsletter", () => {
  it("Off by default; promo consent only to start; 90 a day", async () => {
    expect(SETTING_DEFAULTS.emailBlastOn).toBe(false);
    expect(SETTING_DEFAULTS.emailBlastAudience).toBe("promo_consent");
    expect(SETTING_DEFAULTS.emailBlastPerDay).toBe("90");
    expect(await sendBlast({ subject: "Hi", body: "x" }, { userId: 1 }, WED)).toEqual({ ok: false, error: "off" });
    expect((await blastAudience("promo_consent")).sort()).toEqual(["a@example.com", "b@example.com"]);
    expect((await blastAudience("all_with_email")).length).toBe(3);
  });
  it("sends promotional emails up to the day's limit; the rest later; never twice", async () => {
    await set("emailBlastOn", true);
    await set("emailBlastPerDay", "1");
    const r = await sendBlast({ subject: "Purim", body: "Book early" }, { userId: 1 }, WED);
    expect(r).toMatchObject({ ok: true, sent: 1, left: 1 });
    expect(h.emails).toEqual([expect.objectContaining({ promo: true })]);
    const again = await sendBlast({ id: (r as { id: string }).id }, { userId: 1 }, WED);
    expect(again).toMatchObject({ ok: true, sent: 0, left: 1 }); // the day's limit is used
    await set("emailBlastPerDay", "10");
    expect(await sendBlast({ id: (r as { id: string }).id }, { userId: 1 }, WED)).toMatchObject({ ok: true, sent: 1, left: 0 });
    expect(new Set(h.emails.map((e) => e.to)).size).toBe(2);
  });
  it("never on Shabbos or Yom Tov (audit Dec 3): nothing is sent and the screen says why", async () => {
    const before = h.emails.length;
    expect(await sendBlast({ subject: "Chanukah", body: "Book early" }, { userId: 1 }, new Date("2026-12-05T17:00:00Z"))).toEqual({ ok: false, error: "rest" });
    expect(h.emails.length).toBe(before);
    expect(BLAST_ERRORS.rest).toMatch(/Shabbos or Yom Tov/);
  });
  it("Owner only", () => {
    expect(readFileSync("src/app/admin/(app)/campaigns/email/actions.ts", "utf8")).toContain('s.role !== "owner"');
  });
  it("audit (Dec 4): progress is kept after each email, so a run cut short never emails anyone twice", async () => {
    const seen: number[] = [];
    let id = "";
    h.onSend = async () => {
      const rows = await db.select().from(schema.appSettings);
      const b = rows.map((r) => r.value as { subject?: string; sent?: string[] }).find((v) => v?.subject === "Chanukah");
      seen.push(b?.sent?.length ?? 0);
    };
    await set("emailBlastPerDay", "3000");
    const r = await sendBlast({ subject: "Chanukah", body: "Lights" }, { userId: 1 }, WED);
    h.onSend = null;
    id = (r as { id: string }).id;
    expect(seen).toEqual([0, 1]); // the first address was saved before the second email went
    expect((await getBlast(id))?.sent).toHaveLength(2);
  });
});
