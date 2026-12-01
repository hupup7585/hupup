import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 6: a spoken address the map could not find played nothing (its own line,
   address_not_found, still waits for Abraham's OK) and the caller was asked again in silence. Until it is approved, the
   approved address-steps line plays: "We are sorry, we could not find that address. Please try again." Simulated call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAnotfound", fromNumber: "+18455550192", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: false, reason: "not_found" }) }));

import { handleVoice } from "@/lib/ivr/flow";

const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

describe("Hotline A item 6: address not found on the map", () => {
  it("the caller confirms a spoken address the map cannot find: the approved line, then the address is asked again", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    h.session.data = { heard: "12 Nowhere Lane, Monroe, NY 10950" };
    const xml = await handleVoice({ action: "confirm", query: new URLSearchParams("f=address"), body: { CallSid: "CAnotfound", Digits: "1" }, callSid: "CAnotfound", from: "+18455550192" });
    expect(said(xml)).toBe("We are sorry, we could not find that address. Please try again.");
    expect(xml).toContain("/api/voice/ask?f=address");
    expect(h.session.data.heard).toBeUndefined();
  });
});
