import { beforeAll, describe, expect, it, vi } from "vitest";

/* Dec 4, 2026 open question (Admin "termsLinkFailGo"; simulated call): the Terms link cannot be texted. Default
   "menu": the went wrong line and the main menu, as today. "terms": once its words are approved, the please try again
   line and the Terms step again, once per call; a second failure goes to the main menu. */
const h = vi.hoisted(() => ({ ov: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.ov }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, _b: string, o?: { event?: string }) => ({ sent: o?.event !== "terms_link" }), // the Terms link text fails
  sendEmail: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
}));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { saveSetting } from "@/lib/settings";

const KEYS = ["1", "1", "1", null, "1", "0119", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "1", "1"];
let n = 0;
const run = () => simulateCall({ sid: `CAd04t${++n}`, from: `+1845555044${n}`, keys: KEYS, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

describe("Dec 4: the Terms link could not be texted", () => {
  const after = (r: Awaited<ReturnType<typeof run>>, i: number) => r.steps[r.steps.findIndex((s, j) => s.action === "terms-answer" && r.steps.slice(0, j).filter((x) => x.action === "terms-answer").length === i) + 1]?.action;

  it("default (menu): the went wrong line and the main menu, as today", async () => {
    const r = await run();
    expect(r.problems).toEqual([]);
    expect(r.steps.find((s) => s.action === "terms-answer")!.said.join(" ")).toContain("Let us head back to the main menu");
    expect(after(r, 0)).toBe("menu");
  });

  it("terms chosen, words still waiting: as today", async () => {
    await saveSetting("termsLinkFailGo" as never, "terms" as never);
    expect(after(await run(), 0)).toBe("menu");
  });

  it("terms chosen and approved: the try again line and the Terms step again, once; a second failure goes to the main menu", async () => {
    h.ov = { went_wrong_try: { text: "Sorry, something went wrong. Please try again.", approvedAt: new Date() } };
    const r = await run();
    expect(r.problems).toEqual([]);
    expect(r.steps.find((s) => s.action === "terms-answer")!.said.join(" ")).toContain("Please try again.");
    expect(after(r, 0)).toBe("terms");
    expect(after(r, 1)).toBe("menu");
    await saveSetting("termsLinkFailGo" as never, "menu" as never);
    h.ov = {};
  });
});
