import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 W: a Chol Hamoed Friday (Apr 14, 2028) when the Owner closed the Sunday after (Apr 16) in Business
 * hours & holidays: box 150 (Friday plus Mutze Shabbes, pickup Sunday) is not offered, and the Saturday-night pickup
 * sentence keeps its Mutze Shabbes time (it said 9:00 AM, on Shabbes itself).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { ensureSession } from "@/lib/ivr/session";
import { calendarDefaults } from "@/lib/jewish-calendar";
import { pickupDateFor } from "@/lib/availability";
import { mutzePickupTime, pickupSentence } from "@/lib/pay-breakdown";

const gatherTo = (xml: string) => xml.match(/<Gather[^>]*action="([^"]+)"/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let castle = 0;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.setSystemTime(new Date("2028-04-10T16:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2028-04-10T16:00:00Z";
  const [b] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 20000, quantity: 20 }).returning())[0].id;
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("Deep check Nov 30 W: Chol Hamoed Friday with the Sunday after closed by the Owner", () => {
  const call = (n: string, q: string) => handleVoice({ action: "date-ask", query: new URLSearchParams(q), body: { CallSid: n }, callSid: n, from: "+18455550931" });
  it("box 150 is offered while Sunday is open, and not once the Owner closes it", async () => {
    await ensureSession("CAcs1", "+18455550931");
    expect(gatherTo(await call("CAcs1", `p=${castle}&d=2028-04-14`))).toBe(`date-confirm?p=${castle}&d=2028-04-14&f=1`);
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("calendarOverrides", "2028-04-16 closed Day off", null);
    await ensureSession("CAcs2", "+18455550931");
    expect(gatherTo(await call("CAcs2", `p=${castle}&d=2028-04-14`))).not.toBe(`date-confirm?p=${castle}&d=2028-04-14&f=1`);
    await saveSetting("calendarOverrides", "", null);
  });
  it("the Saturday-night pickup sentence keeps the Mutze Shabbes time", () => {
    const s = { ...calendarDefaults(), calendarOverrides: "2028-04-16 closed Day off" } as never;
    expect(pickupDateFor("2028-04-14", s)).toBe("2028-04-15");
    expect(mutzePickupTime("2028-04-15", s)).not.toBeNull();
    expect(pickupSentence([{ pickupDate: "2028-04-15" }], s)).toMatch(/Mutze Shabbes/);
  });
});
