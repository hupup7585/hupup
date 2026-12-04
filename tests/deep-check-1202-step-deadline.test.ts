import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 4 (H): a phone step slower than Twilio's 15 seconds dropped the call. Admin setting
   phoneStepDeadlineSeconds (0 = off, today): a slow step answers on its own (a pause and the same step once more; a cart
   or payment step goes to the cart); a second slow answer plays the system error lines. Simulated calls. */
const h = vi.hoisted(() => ({ slowMs: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({
  ...(await orig<typeof import("@/lib/ivr/prompts")>()),
  loadPromptOverrides: async () => (h.slowMs ? await new Promise((r) => setTimeout(r, h.slowMs)) : null, {}),
}));

import { saveSetting, getSettings } from "@/lib/settings";
import { handleVoiceWithDeadline } from "@/lib/ivr/flow";

const run = (action: string, q = "", keep?: (p: Promise<unknown>) => void) =>
  handleVoiceWithDeadline({ action, query: new URLSearchParams(q), body: { CallSid: "CAdl" }, callSid: "CAdl", from: "+18455550782" }, keep);
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("deep check Dec 2 item 4: the step time limit", () => {
  it("off by default (0): a slow step is waited for, as today", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    expect((await getSettings()).phoneStepDeadlineSeconds).toBe("0");
    h.slowMs = 1300;
    const xml = await run("menu");
    h.slowMs = 0;
    expect(xml).not.toContain("rt=1");
  });
  it("set to 1: a slow step answers after 1 second with a pause and the same step once more; the slow run is kept", async () => {
    await saveSetting("phoneStepDeadlineSeconds" as never, "1" as never);
    h.slowMs = 2500;
    const kept: Promise<unknown>[] = [];
    const t = Date.now();
    const xml = await run("cats", "x=2", (p) => kept.push(p));
    expect(Date.now() - t).toBeLessThan(2400);
    expect(xml).toContain("<Pause length=\"1\"/>");
    expect(redirect(xml)).toBe("cats?x=2&rt=1");
    expect(kept).toHaveLength(1);
    await kept[0];
    h.slowMs = 0;
  });
  it("a cart-add or payment step never repeats: it goes to the cart", async () => {
    h.slowMs = 2500;
    expect(redirect(await run("add", "p=1&d=2026-12-20&q=1"))).toBe("cart?rt=1");
    expect(redirect(await run("phonepay-go", "o=5"))).toBe("cart?rt=1");
    h.slowMs = 0;
  });
  it("slow again on the second try: the system error lines and the call ends", async () => {
    h.slowMs = 2500;
    const xml = await run("cats", "rt=1");
    h.slowMs = 0;
    expect(xml).toContain("Our phone system is having a technical problem right now."); // tech_error, Abraham's words (Dec 3, 2026)
    expect(xml).toContain("<Hangup/>");
  });
  it("a fast step is not touched", async () => {
    expect(await run("cats")).not.toContain("rt=1");
    await saveSetting("phoneStepDeadlineSeconds" as never, "0" as never);
  });
});
