import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 11: after the catalog was sent, the confirmation screen hung up bare on any
   key but star (the key cut the goodbye off). Now the approved catalog goodbye, then the call ends. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcatdone", fromNumber: "+18455550195", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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

import { handleVoice } from "@/lib/ivr/flow";

const call = (Digits?: string) => handleVoice({ action: "catalog-done", query: new URLSearchParams(), body: { CallSid: "CAcatdone", ...(Digits !== undefined ? { Digits } : {}) }, callSid: "CAcatdone", from: "+18455550195" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

describe("Hotline A item 11: the catalog confirmation screen", () => {
  it("any key but star: the goodbye, then the call ends (never a bare hang-up)", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    for (const d of ["5", "#", "1"]) {
      const xml = await call(d);
      expect(said(xml)).toContain("Thank you for calling Hup Up Attractions!");
      expect(said(xml)).toContain("Bye for now!");
      expect(xml).toMatch(/<Hangup\/><\/Response>$/);
    }
  });
  it("star: the main menu, as before", async () => {
    expect(await call("*")).toContain("/api/voice/menu");
  });
});
