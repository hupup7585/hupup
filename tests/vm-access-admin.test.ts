import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 10 (Abraham, Dec 2, 2026): staff voicemail by phone in Admin. The access code (star 7 4), the seconds
 * between its keys (3), the wrong tries (3, at most 5) and the lock minutes (15, at least 5).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import bcrypt from "bcryptjs";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { ensureSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";
import { vmAccessRules } from "@/lib/vm-access";
import { checkBoxPin } from "@/lib/vm-boxes";

const sid = "CAvmaccess";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550122" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550122");
});

describe("9A item 10: staff voicemail access", () => {
  it("star 7 4 with 3 seconds between keys today; *58 with 5 seconds from Admin (the old code no longer works)", async () => {
    const g = await call("voicemail", {}, { x: "9" });
    expect(g).toMatch(/<Gather [^>]*numDigits="3"[^>]*timeout="3"|<Gather [^>]*timeout="3"[^>]*numDigits="3"/);
    expect(redirect(await call("vm-greeting-key", { Digits: "*74" }, { x: "9" }))).toBe("vm-start");
    await set("phoneVmAccessCode", "*580");
    await set("timerVmAccessGap", "5");
    expect(await call("voicemail", {}, { x: "9" })).toMatch(/numDigits="4"/);
    expect(redirect(await call("vm-greeting-key", { Digits: "*580" }, { x: "9" }))).toBe("vm-start");
    expect(redirect(await call("vm-greeting-key", { Digits: "*74" }, { x: "9" }))).not.toBe("vm-start");
    await set("phoneVmAccessCode", "*74");
    await set("timerVmAccessGap", "3");
  });
  it("a box locks after the Admin number of wrong passwords, for the Admin minutes", async () => {
    const [box] = await db.insert(schema.voicemailBoxes).values({ name: "Test", boxNumber: "77", pinHash: await bcrypt.hash("482915", 4) } as never).returning();
    await set("timerVmPinTries", "2");
    await set("timerVmLockMinutes", "30");
    const now = new Date();
    expect(await checkBoxPin(box, "000000", now)).toBe("wrong");
    expect(await checkBoxPin(box, "000000", now)).toBe("locked");
    const [row] = await db.select().from(schema.voicemailBoxes).where((await import("drizzle-orm")).eq(schema.voicemailBoxes.id, box.id));
    expect(Math.round((row.lockedUntil!.getTime() - now.getTime()) / 60_000)).toBe(30);
    expect(await vmAccessRules()).toMatchObject({ tries: 2, lockMinutes: 30 });
    await set("timerVmPinTries", "3");
    await set("timerVmLockMinutes", "15");
  });
  it("safe limits: tries 1 to 5, lock 5 to 1440 minutes, the code star and 1 to 4 digits", () => {
    expect(configDef("timerVmPinTries")!.rule!("6")).toMatch(/1 to 5/);
    expect(configDef("timerVmLockMinutes")!.rule!("2")).toMatch(/5 to 1440/);
    expect(configDef("phoneVmAccessCode")!.rule!("#74")).toMatch(/Star and 1 to 4 digits/);
    expect(configDef("phoneVmAccessCode")!.rule!("*74")).toBeNull();
  });
});
