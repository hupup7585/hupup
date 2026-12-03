import { beforeAll, describe, expect, it, vi } from "vitest";

/* Decided items P64 (the lookup reads the name it found: on, decided; off = the address only) and P70 (Box 49 asks only
   callers not yet signed up: decided; always; never). Simulated calls. */
const h = vi.hoisted(() => ({ optedIn: false, session: { callSid: "CAp64", fromNumber: "+18455550301", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
vi.mock("@/lib/sms-consent", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms-consent")>()),
  numberStopped: async () => false,
  consentState: async () => (h.optedIn ? { transactional: { action: "opt_in" } } : { transactional: null }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp64" }, callSid: "CAp64", from: "+18455550301" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.directoryEntries).values({ lastName: "Schwartz", firstName: "Avram", house: "12", street: "FOREST RD", town: "Monroe", zip: "10950", phone: "+18455550301" });
});

describe("P64: the lookup reads the name", () => {
  it("on (decided): the name, then the address", async () => {
    h.session.data = { dirPhone: "+18455550301" };
    expect(await call("addr-found")).toContain("Schwartz, Avram");
  });
  it("off: only the address", async () => {
    await saveSetting("lookupSayName" as never, false as never);
    h.session.data = { dirPhone: "+18455550301" };
    const x = await call("addr-found");
    expect(x).not.toContain("Schwartz");
    expect(x).toMatch(/Forest Road/i);
    await saveSetting("lookupSayName" as never, true as never);
  });
});

describe("P70: who hears the order texts question (Box 49)", () => {
  it("decided: a caller already signed up skips it; others are asked", async () => {
    h.session.data = {};
    h.optedIn = true;
    const skip = await call("sms-consent");
    expect(skip).not.toContain("sms-consent-answer?");
    h.optedIn = false;
    expect(await call("sms-consent")).toContain("sms-consent-answer?");
  });
  it("always: also a caller already signed up is asked", async () => {
    await saveSetting("smsConsentAsk" as never, "always" as never);
    h.optedIn = true;
    expect(await call("sms-consent")).toContain("sms-consent-answer?");
  });
  it("never: nobody is asked on the phone", async () => {
    await saveSetting("smsConsentAsk" as never, "never" as never);
    h.optedIn = false;
    expect(await call("sms-consent")).not.toContain("sms-consent-answer?");
    await saveSetting("smsConsentAsk" as never, "not_opted" as never);
  });
});
