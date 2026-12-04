import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E13 / E14 (phone): a sold-out ocean balls set was still offered, and choosing it played
 * "Sorry, something went wrong. Let us head back to the main menu." then went to the cart (E13); with every set
 * switched off in Admin, "To add ocean balls, press 9." still played and 9 opened a menu with only the star line (E14).
 * Now only the sets still free that day are offered, and the offer plays only while one is left. No words changed. */
const h = vi.hoisted(() => ({
  fail: false,
  session: { callSid: "CAoc24", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/orders", async (orig) => {
  const o = await orig<typeof import("@/lib/orders")>();
  return { ...o, reserveItem: async (a: Parameters<typeof o.reserveItem>[0]) => (h.fail ? (((h.fail = false), { ok: false, reason: "unavailable" }) as never) : o.reserveItem(a)) };
});
/* PH-24 (Dec 2, 2026): an ocean balls set taken a moment ago (simulated race). Default: today (item 40). */
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAoc24", ...body }, callSid: "CAoc24", from: "+18455550177" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const DAY = "2026-12-16";
let balloon = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  balloon = (await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  await call("add", {}, `p=${balloon}&d=${DAY}&q=1`);
});
beforeEach(async () => {
  await saveSetting("oceanTakenThen" as never, "next" as never);
  await saveSetting("oceanTakenLineOn" as never, false as never); // P13 (Dec 3, 2026) off: the choices before it
});

describe("PH-24: ocean balls taken a moment ago", () => {
  it("default next: the approved just booked line, then on (never went_wrong)", async () => {
    h.fail = true;
    const x = await call("ocean-choice", { Digits: "1" }, `d=${DAY}`);
    expect(said(x).join(" ")).toMatch(/someone just grabbed the last/);
    expect(said(x).join(" ")).not.toMatch(/something went wrong/);
    expect(redirect(x)).toBe("added-menu?n=1");
  });
  it("offer: the just booked line, then the ocean balls menu again", async () => {
    await saveSetting("oceanTakenThen" as never, "offer" as never);
    h.fail = true;
    const x = await call("ocean-choice", { Digits: "1" }, `d=${DAY}`);
    expect(said(x).join(" ")).toMatch(/someone just grabbed the last/);
    expect(redirect(x)).toBe(`ocean?d=${DAY}`);
  });
});
