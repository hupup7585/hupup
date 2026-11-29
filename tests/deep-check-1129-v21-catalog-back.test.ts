import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V21 (T32 rest): the catalog reached from the bookings menu (key 8) forgot where it
   came from after the text or email step: bookings 8, then 1 (text), then star, then star put the caller on the main
   menu. Now the call remembers it; the main menu's key 8 clears it. */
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

const SID = "CAv21";
const call = (action: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550721" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let paddle = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true });
  await db.insert(schema.categories).values({ name: "Laser Tag", ivrDigit: 2, sortOrder: 2, active: false }); // off for the season
  paddle = (await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning())[0].id;
  await call("incoming");
});

const q = (action: string, query: string, Digits?: string) => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: SID, ...(Digits ? { Digits } : {}) }, callSid: SID, from: "+18455550721" });

describe("V21 bookings-menu catalog keeps its way back", () => {
  it("bookings 8, 1 (text), star, star: back to the bookings menu", async () => {
    expect(redirect(await call("book-choice", { Digits: "8" }))).toBe("catalog?f=book");
    expect(redirect(await q("catalog-choice", "f=book", "1"))).toBe("tx-which?p=cat");
    expect(redirect(await q("tx-which-choice", "p=cat", "*"))).toBe("catalog");
    expect(await q("catalog", "")).toContain("catalog-choice?f=book");
    expect(redirect(await q("catalog-choice", "", "*"))).toBe("book");
  });
  it("bookings 8, 2 (email), star, star: back to the bookings menu", async () => {
    expect(redirect(await call("book-choice", { Digits: "8" }))).toBe("catalog?f=book");
    expect(redirect(await q("catalog-choice", "f=book", "2"))).toBe("catalog-email?p=cat");
    expect(redirect(await q("catalog-choice", "", "*"))).toBe("book");
  });
  it("then the main menu's key 8: star goes to the main menu", async () => {
    expect(redirect(await call("menu-choice", { Digits: "8" }))).toBe("catalog");
    expect(redirect(await q("catalog-choice", "", "*"))).toBe("menu");
  });
});
