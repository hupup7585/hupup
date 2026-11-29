import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T12: the bookings menu keys follow each category's phone key in Admin (the
   recording says "balloons 1, laser tag 2, paddle boats 3"), never its place in the list: with laser tag switched off
   for the season, key 3 still opens paddle boats and key 2 is "not valid" (before: 3 was not valid, 2 opened paddle boats). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const SID = "CAt12";
const call = (action: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550612" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let paddle = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true });
  await db.insert(schema.categories).values({ name: "Laser Tag", ivrDigit: 2, sortOrder: 2, active: false }); // off for the season
  paddle = (await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning())[0].id;
  await call("incoming");
});

describe("deep check Nov 29 T12: bookings menu keys", () => {
  it("key 3 opens paddle boats; key 2 (switched off) is not valid", async () => {
    expect(redirect(await call("book-choice", { Digits: "3" }))).toBe(`category?c=${paddle}`);
    expect(redirect(await call("book-choice", { Digits: "2" }))).toBe("book");
    expect(redirect(await call("cats-choice", { Digits: "3" }))).toBe(`category?c=${paddle}`);
    expect(redirect(await call("cats-choice", { Digits: "2" }))).toBe("cats");
  });
  it("deep check Nov 29 T32: bookings key 8 (catalog), then star: back to the bookings menu; from the main menu's key 8, star still goes to the main menu", async () => {
    const toCat = redirect(await call("book-choice", { Digits: "8" }))!;
    expect(toCat).toBe("catalog?f=book");
    const cat = await handleVoice({ action: "catalog", query: new URLSearchParams("f=book"), body: { CallSid: SID }, callSid: SID, from: "+18455550612" });
    expect(cat).toContain("catalog-choice?f=book");
    const star = await handleVoice({ action: "catalog-choice", query: new URLSearchParams("f=book"), body: { CallSid: SID, Digits: "*" }, callSid: SID, from: "+18455550612" });
    expect(redirect(star)).toBe("book");
    // from the main menu's key 8 (deep check 14:58 V21: pressing it clears the bookings-menu mark)
    expect(redirect(await call("menu-choice", { Digits: "8" }))).toBe("catalog");
    expect(redirect(await call("catalog-choice", { Digits: "*" }))).toBe("menu");
  });
});
