import { describe, expect, it, vi } from "vitest";

/* WB-49 (deep check website, Dec 2, 2026): what the Terms switch controls; each channel per option, on the live site. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { saveSetting, getSettings } from "@/lib/settings";
import { termsOnFor, termsSwitchOn, termsToRecord, TERMS_CHANNEL_KEY } from "@/lib/terms-scope";
import { TERMS_TEXT } from "@/lib/terms-content";

const LIVE = { VERCEL_ENV: "production" };
const CH = ["website", "pay", "booking", "phone"] as const;
const states = async () => Object.fromEntries(await Promise.all(CH.map(async (c) => [c, await termsOnFor(c, LIVE)])));

describe("WB-49: Terms switch scope", () => {
  it("off the live site, every channel keeps today's rule (on)", async () => {
    for (const c of CH) expect(await termsOnFor(c, {})).toBe(true);
  });
  it("(a) default website scope: all off; the switch turns on the website only", async () => {
    expect(await states()).toEqual({ website: false, pay: false, booking: false, phone: false });
    await saveSetting("termsLiveOn" as never, true as never);
    expect(await states()).toEqual({ website: true, pay: false, booking: false, phone: false });
  });
  it("(b) all: the one switch covers all four", async () => {
    await saveSetting("termsSwitchScope" as never, "all" as never);
    expect(await states()).toEqual({ website: true, pay: true, booking: true, phone: true });
  });
  it("(c) separate: one switch each", async () => {
    await saveSetting("termsSwitchScope" as never, "separate" as never);
    await saveSetting("termsLiveOn" as never, false as never);
    await saveSetting("termsLivePhoneOn" as never, true as never);
    expect(await states()).toEqual({ website: false, pay: false, booking: false, phone: true });
    for (const k of Object.values(TERMS_CHANNEL_KEY)) await saveSetting(k as never, true as never);
    const s = (await getSettings()) as Record<string, unknown>;
    expect(CH.every((c) => termsSwitchOn(c, s))).toBe(true);
  });
  it("records the Owner's published text when on by switch; the code's text under today's rule", async () => {
    expect((await termsToRecord({})).text).toBe(TERMS_TEXT);
    await saveSetting("legalTermsText" as never, "## Rentals\nOur own words." as never);
    const r = await termsToRecord(LIVE);
    expect(r.text).toBe("## Rentals\nOur own words.");
    expect(r.version).toMatch(/^terms-owner-/);
  });
  it("every channel reads its own switch", () => {
    expect(readFileSync("src/app/pay/[orderId]/actions.ts", "utf8")).toContain('termsOnFor("pay")');
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain('termsOnFor("pay")');
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain('termsOnFor("booking")');
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain('termsOnFor("booking")');
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain('termsOnFor("phone")');
    expect(readFileSync("src/lib/legal-pages.ts", "utf8")).toContain('termsOnFor("website")');
  });
});
