import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan item 61 (Abraham, Dec 2, 2026): card by phone safety (Sola PhonePay). Which failed tries email the Owner
 * (news-only emails can be turned off; "a charge may have gone through" emails always go), the card block window is
 * editable (24 hours as before), and the lookup rules stay locked and say why.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { blockHoursOf, emailsOff, failEmailOn } from "@/lib/phonepay-safety";
import { blockIfTooManyCalls, cardCallsLast24h } from "@/lib/phonepay-watch";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.AUTH_SECRET = "test-secret";
});

const now = new Date("2026-12-02T15:00:00Z");
const hoursAgo = (n: number) => new Date(now.getTime() - n * 3600_000);

describe("item 61: card by phone safety", () => {
  it("with nothing changed: every email on and 24 hours (as before)", async () => {
    const s = (await getSettings()) as never;
    expect(blockHoursOf(s)).toBe(24);
    for (const k of ["blocked", "checkFailed", "oneTryLeft", "allTriesFailed"] as const) expect(failEmailOn(s, k)).toBe(true);
    expect(blockHoursOf({ phonePayBlockHours: "0" })).toBe(24);
    expect(blockHoursOf({ phonePayBlockHours: "500" })).toBe(24);
    expect([...emailsOff("blocked,nonsense, oneTryLeft")]).toEqual(["blocked", "oneTryLeft"]);
  });

  it("the card block window counts back the Admin hours", async () => {
    const phone = "+18455550161";
    await db.insert(schema.phonepayAttempts).values({ callSid: "CAold", amountCents: 100, callerPhone: phone, startedAt: hoursAgo(30) });
    await db.insert(schema.phonepayAttempts).values({ callSid: "CAnew", amountCents: 100, callerPhone: phone, startedAt: hoursAgo(2) });
    expect(await cardCallsLast24h(phone, "CAnow", now)).toBe(1);
    await saveSetting("phonePayBlockHours" as never, "48" as never);
    expect(await cardCallsLast24h(phone, "CAnow", now)).toBe(2);
    await saveSetting("phonePayBlockHours" as never, "24" as never);
  });

  it("the blocked-number email can be turned off; the block itself still happens", async () => {
    const phone = "+18455550162";
    for (let i = 0; i < 2; i++) await db.insert(schema.phonepayAttempts).values({ callSid: `CA62-${i}`, amountCents: 100, callerPhone: phone });
    await saveSetting("phonePayEmailsOff" as never, "blocked" as never);
    h.emails.length = 0;
    expect(await blockIfTooManyCalls(phone, "CAnow", 2, "order #1042")).toBe(true);
    expect(h.emails).toEqual([]);
    await saveSetting("phonePayEmailsOff" as never, "" as never);
    const phone2 = "+18455550163";
    for (let i = 0; i < 2; i++) await db.insert(schema.phonepayAttempts).values({ callSid: `CA63-${i}`, amountCents: 100, callerPhone: phone2 });
    expect(await blockIfTooManyCalls(phone2, "CAnow", 2, "order #1042")).toBe(true);
    expect(h.emails[0]).toContain("card payment by phone blocked");
  });

  it("the switchable emails are gated; the could-not-be-confirmed and wrong-amount emails are not; the page shows the locked rules", async () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain('(maybeCharged || (await failEmailOnNow("allTriesFailed")))');
    expect(flow).toContain('!nc && (await failEmailOnNow("oneTryLeft"))');
    const sola = readFileSync("src/lib/sola-phonepay.ts", "utf8");
    expect(sola).toContain('failEmailOnNow("checkFailed")');
    expect(sola).not.toMatch(/failEmailOnNow\("(unclear|wrongAmount)"\)/);
    const page = readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8");
    for (const x of ["data-phonepay-safety", "data-phonepay-locked", "undoPhonePaySafetyAction", "LOCKED_LOOKUP_RULES"]) expect(page).toContain(x);
    // audit (Dec 4, 2026): the Sola listening helper's money rules are shown as locked too (R7)
    const { LOCKED_LOOKUP_RULES } = await import("@/lib/phonepay-safety");
    expect(LOCKED_LOOKUP_RULES.join(" ")).toContain("hears only Sola's side of the call");
    expect(LOCKED_LOOKUP_RULES.join(" ")).toContain("this check never voids, refunds or charges");
    expect(LOCKED_LOOKUP_RULES.join(" ")).toContain("The silence check never hangs up a call.");
    const actions = readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8");
    expect(actions.match(/requireOwner\("[^"]+"\)/g)?.length).toBe(actions.match(/export async function/g)?.length);
    expect(actions).toContain('pageSaveTag("Card by phone safety")');
  });
});

describe("payments audit: the minutes with no result from Sola are editable (3 as before)", () => {
  it("the watcher uses the Admin minutes", async () => {
    const { solaNoResultMs, watchDecision, SOLA_NO_RESULT_MS } = await import("@/lib/phonepay-watch");
    expect(solaNoResultMs({})).toBe(SOLA_NO_RESULT_MS);
    expect(solaNoResultMs({ phonePaySolaNoResultMinutes: "3" })).toBe(180_000);
    expect(solaNoResultMs({ phonePaySolaNoResultMinutes: "5" })).toBe(300_000);
    expect(solaNoResultMs({ phonePaySolaNoResultMinutes: "0" })).toBe(SOLA_NO_RESULT_MS);
    const a = { startedAt: new Date(now.getTime() - 4 * 60_000), endedAt: null, amountCents: 100, result: null };
    expect(watchDecision(a, [], now)).toBe("silence");
    expect(watchDecision(a, [], now, new Set(), false, 300_000)).toBe("wait");
    const src = readFileSync("src/lib/phonepay-watch.ts", "utf8");
    expect(src).toContain("const silenceMs = solaNoResultMs(settings as never);");
    expect(src).toContain("await sameAmountElsewhere(a), silenceMs); // HS1");
  });
});

describe("payments audit: Card Blocks shows the Admin hours, not a fixed 24", () => {
  it("reads the card block window", () => {
    const src = readFileSync("src/app/admin/(app)/phone/card-blocks/page.tsx", "utf8");
    expect(src).toContain("blockHoursOf(settings)");
    expect(src).not.toMatch(/card tries in 24 hours( \(|, with)/);
  });
});
