import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Abraham's final decisions (Hark, Dec 3, 2026), items P5 and P7. Simulated calls on an in-memory database; Sola is a
 * stand-in: nothing is dialed, charged, refunded or voided.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp5", fromNumber: "+18457990926", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sola: [] as { xRefNum: string; xAmount: string; xEnteredDate: string }[],
  emails: [] as string[],
  saveFails: false,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }) }));
vi.mock("@/lib/sola-phonepay", async (orig) => {
  const real = await orig<typeof import("@/lib/sola-phonepay")>();
  return {
    ...real,
    endPayLeg: async () => undefined,
    endMainPayLeg: async () => undefined,
    // our save fails (a database error while recording the payment)
    checkPhonePayTry: async (o: number, a: number, due: number) => {
      if (h.saveFails) throw new Error("database write failed");
      return real.checkPhonePayTry(o, a, due, { fetcher: (async () => new Response(JSON.stringify({ xResult: "S", xReportData: h.sola }))) as unknown as typeof fetch, waitMs: 0 });
    },
    solaApprovedBetween: async () => [],
  };
});

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp5" }, callSid: "CAp5", from: "+18457990926" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let orderId = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "k";
  process.env.ADMIN_EMAIL = "owner@example.com";
  Object.assign(process.env, { SOLA_PHONEPAY_PIN: "4321", AUTH_SECRET: "test-secret-card-plan-0123456789" });
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-20", subtotalCents: 50000, totalCents: 50000 }).returning();
  orderId = o.id;
});

describe("P5 (Abraham, Dec 3, 2026): Sola approved but our save failed", () => {
  it("the caller hears the approved payment-confirmed line, then the goodbye (never the error line); the Owner is emailed", async () => {
    h.saveFails = true;
    h.emails = [];
    const [t] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAp5", orderId, amountCents: 50000, solaSeen: "approved" }).returning();
    const x = await call("phonepay-done", `o=${orderId}&a=${t.id}`);
    expect(said(x).join(" ")).toMatch(/^Thank you! Your payment was approved, and your booking is confirmed\. Your order number is /);
    expect(redirect(x)).toBe("goodbye");
    expect(said(x).join(" ")).not.toMatch(/sorry|error|problem/i);
    expect(h.emails.some((e) => /approved by Sola but not saved/.test(e))).toBe(true);
    // nothing is recorded as paid by this path (the Owner records it)
    const [o] = await db.select().from(schema.orders).where((await import("drizzle-orm")).eq(schema.orders.id, orderId));
    expect(o.paidCents).toBe(0);
  });

  it("when Sola does not show it approved, the approved line never plays", async () => {
    h.saveFails = true;
    h.emails = [];
    const [t] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAp5", orderId, amountCents: 50000 }).returning();
    const x = await call("phonepay-done", `o=${orderId}&a=${t.id}`).catch(() => "");
    expect(said(x).join(" ")).not.toContain("Your payment was approved");
    expect(h.emails.some((e) => /approved by Sola but not saved/.test(e))).toBe(false);
  });

  it("audit: a try that belongs to another order never plays the approved line here", async () => {
    h.saveFails = true;
    h.emails = [];
    const [other] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-21", pickupDate: "2026-12-21", subtotalCents: 9000, totalCents: 9000 }).returning();
    const [t] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAp5", orderId: other.id, amountCents: 9000, solaSeen: "approved" }).returning();
    const x = await call("phonepay-done", `o=${orderId}&a=${t.id}`).catch(() => "");
    expect(said(x).join(" ")).not.toContain("Your payment was approved");
    expect(h.emails.some((e) => /approved by Sola but not saved/.test(e))).toBe(false);
  });

  it("both places that check a try use it (the paid step and the wait for Sola's record)", () => {
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f.match(/return approvedButNotSaved\(ctx, vr, o, a, e\);/g)?.length).toBe(2);
  });
});

describe("P7 (Abraham, Dec 3, 2026): 'We just sent a text' is skipped when the YES text fails", () => {
  it("both offer paths play promo_final only when the text went out", () => {
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).toContain('else if (r.sent || r.reason === "already_pending") sp(vr, ctx, "promo_final");');
    expect(f).toContain('if (!res.sent && phonePromoMode() === "live") return back(vr, "goodbye");');
  });
});
