import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Box 18 check first (Admin's question for Abraham, Dec 4, 2026): an item not free on the chosen date (booked out, or
 * closed by a season rule) said "To book the X for <date>, press 1" before the item taken line. Admin
 * "phoneBox18CheckFirst" (off = today) checks first and goes straight to the item taken screen. Simulated calls.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const SID = "CAbox18first";
const call = (action: string, q: Record<string, string>) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID }, callSid: SID, from: "+18455551818" });
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
const DATE = "2026-12-14"; // a Monday
let none = 0;
let free = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  none = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 0 }).returning())[0].id;
  free = (await db.insert(schema.products).values({ categoryId: c.id, name: "Rainbow", priceCents: 20000, quantity: 3 }).returning())[0].id;
  await call("incoming", {});
});

const bookLine = (item: string) => PROMPTS.box18_book.text.replace("{item}", item).split(" for ")[0];

describe("Box 18: check the item is free first", () => {
  it("is off by default", () => {
    expect(SETTING_DEFAULTS.phoneBox18CheckFirst).toBe(false);
  });

  it("off (today): an item with none free still hears the Box 18 book line", async () => {
    await set("phoneBox18CheckFirst", false);
    const xml = await call("date-ask", { p: String(none), d: DATE });
    expect(xml).toContain(bookLine("Castle"));
    expect(xml).not.toMatch(/\/api\/voice\/booked\?/);
  });

  it("on: an item with none free goes straight to the item taken screen, no book line", async () => {
    await set("phoneBox18CheckFirst", true);
    const xml = await call("date-ask", { p: String(none), d: DATE });
    expect(xml).not.toContain(bookLine("Castle"));
    expect(xml).toMatch(new RegExp(`/api/voice/booked\\?p=${none}&amp;d=${DATE}</Redirect>`));
  });

  it("on: an item that is free still hears Box 18 as today", async () => {
    const xml = await call("date-ask", { p: String(free), d: DATE });
    expect(xml).toContain(bookLine("Rainbow"));
    await set("phoneBox18CheckFirst", false);
  });
});
