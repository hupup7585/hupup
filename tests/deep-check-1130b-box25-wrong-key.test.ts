import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B14: a wrong key on the keep-shopping-only version of box 25 (n=1, reached from the
   cart with star) went back to box 25 without n, so the caller heard "Successfully added to your cart: ..." though
   nothing was added. The same version comes back now. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { ensureSession } from "@/lib/ivr/session";

const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("deep check 11:58 B14", () => {
  it("wrong key on box 25 (keep shopping only) comes back to the same version", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    await ensureSession("CAb14", "+18455550914");
    const xml = await handleVoice({ action: "after-add", query: new URLSearchParams("n=1"), body: { CallSid: "CAb14", Digits: "5" }, callSid: "CAb14", from: "+18455550914" });
    expect(xml).toContain("not a valid");
    expect(redirect(xml)).toMatch(/^added-menu\?.*n=1/);
  });
});
