import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9A item 4 (Abraham, Dec 2, 2026): the most digits for a house number and a unit, editable in Admin; today 6 and 7. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { ensureSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";

const sid = "CAdigits1";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550188" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const numDigits = (xml: string) => xml.match(/<Gather [^>]*numDigits="(\d+)"/)?.[1];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550188");
});

describe("9A item 4: the most digits typed", () => {
  it("today: a house number up to 6 digits (7 collected to catch a longer one), a unit up to 7", async () => {
    expect(numDigits(await call("addr-house"))).toBe("7");
    expect(numDigits(await call("addr-unit"))).toBe("7");
    expect(redirect(await call("addr-house-heard", { Digits: "123456" }))).not.toMatch(/^addr-house/);
    expect(redirect(await call("addr-house-heard", { Digits: "1234567" }))).toMatch(/^addr-house/);
  });
  it("changed in Admin: house 3 (4 collected; 4 digits refused), unit 2", async () => {
    await saveSetting("timerHouseDigitsMax" as never, "3" as never, null, "test");
    await saveSetting("timerUnitDigitsMax" as never, "2" as never, null, "test");
    expect(numDigits(await call("addr-house"))).toBe("4");
    expect(numDigits(await call("addr-unit"))).toBe("2");
    expect(redirect(await call("addr-house-heard", { Digits: "1234" }))).toMatch(/^addr-house/);
    expect(redirect(await call("addr-house-heard", { Digits: "123" }))).not.toMatch(/^addr-house/);
  });
  it("both are on All settings, Phone: timing, with limits", () => {
    for (const k of ["timerHouseDigitsMax", "timerUnitDigitsMax"]) {
      const d = configDef(k)!;
      expect(d.mode).toBe("edit");
      expect(d.rule!("11")).toMatch(/1 to 10/);
    }
  });
});
