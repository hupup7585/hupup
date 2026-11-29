import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 29 14:58 V1: the website catalog boxes' limit per internet address (10 a day) and the once-a-day
 * email check held only one request at a time: 30 at once from one address texted 30 numbers, and the same email twice
 * at once got the catalog twice. Now both are claimed under a lock before anything is sent.
 */
const h = vi.hoisted(() => ({ sent: [] as string[], ip: "203.0.113.9", tick: () => new Promise((r) => setTimeout(r, 5)) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "UA", referer: "https://hupupattractions.com/" }),
}));
vi.mock("@/lib/catalog-send", async (orig) => ({
  ...(await orig<typeof import("@/lib/catalog-send")>()),
  sendCatalogEmail: async (to: string) => (await h.tick(), h.sent.push(to), { sent: true }),
  recordCatalogRequest: async () => null,
  replyToCatalogText: async (to: string) => (await h.tick(), h.sent.push(`text:${to}`), { replied: true, reason: null }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requestCatalogAction, textCatalogAction } from "@/app/catalog-actions";
import { CATALOG_FORM_DRAFT } from "@/lib/catalog-request";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("V1 catalog boxes under requests at once", () => {
  // load the mocked modules once, so 30 requests at once do not race the mock's own loading
  beforeAll(async () => {
    await import("@/lib/catalog-send");
    await import("@/lib/sms");
    await import("@/lib/settings");
  });
  it("30 text requests at once from one address send at most 10", async () => {
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => textCatalogAction(null, form({ phone: `84555510${String(i).padStart(2, "0")}`, consent: "yes" }))));
    expect(new Set(h.sent.filter((s) => s.startsWith("text:"))).size).toBe(10);
    expect(rs.filter((r) => r.ok)).toHaveLength(10);
    expect(rs.filter((r) => !r.ok).every((r) => r.message === CATALOG_FORM_DRAFT.failed)).toBe(true);
    // each sent text left its result on its request row (no row left pending)
    const rows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.website_text_request"));
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => (r.after as { replied?: boolean }).replied === true)).toBe(true);
  });

  it("the same email twice at once gets one catalog; the second sees 'already sent'", async () => {
    h.ip = "198.51.100.9";
    h.sent.length = 0;
    const rs = await Promise.all([requestCatalogAction(null, form({ email: "same@example.com" })), requestCatalogAction(null, form({ email: "same@example.com" }))]);
    expect(h.sent).toEqual(["same@example.com"]);
    expect(rs.map((r) => r.message).sort()).toEqual([CATALOG_FORM_DRAFT.again, CATALOG_FORM_DRAFT.sent].sort());
    // later the same day: still "already sent"
    expect(await requestCatalogAction(null, form({ email: "same@example.com" }))).toEqual({ ok: true, message: CATALOG_FORM_DRAFT.again });
  });

  it("30 email requests at once from one address send at most 10", async () => {
    h.ip = "192.0.2.50";
    h.sent.length = 0;
    await Promise.all(Array.from({ length: 30 }, (_, i) => requestCatalogAction(null, form({ email: `r${i}@example.com` }))));
    expect(h.sent).toHaveLength(10);
  });
});
