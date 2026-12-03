import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-10-3 (Dec 3, 2026): a PDF copy of each terms acceptance, staff with Orders only, switch default Off. */
const h = vi.hoisted(() => ({ staff: { userId: null as number | null, role: "owner" } as { userId: number | null; role: string } | null }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => h.staff }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { recordTermsAcceptance } from "@/lib/rental-terms";
import { acceptancesFor, signedCopyLines, signedCopyPdf, wrap } from "@/lib/signed-copy";
import { GET } from "@/app/api/admin/terms-copy/[id]/route";

let orderId = 0;
let acc = 0;
const get = (id: number | string) => GET(new Request(`https://x/api/admin/terms-copy/${id}`), { params: Promise.resolve({ id: String(id) }) });

beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Terms Customer", phone: "+18455550901" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-07-19", pickupDate: "2027-07-20", subtotalCents: 10000 }).returning();
  orderId = o.id;
  acc = await recordTermsAcceptance({ orderId, customerId: c.id, phone: "+18455550901", termsVersion: "2026-11-test", termsText: "1. The renter keeps the equipment safe.\n2. ".concat("Long words ".repeat(30)), method: "web_checkbox", acceptanceStatement: "I agree to the rental terms.", amountCents: 10825 });
});

describe("WF-10-3 the copy", () => {
  it("says who, how, when, the version, the fingerprint and the exact terms", async () => {
    const [r] = await db.select().from(schema.termsAcceptances).where(eq(schema.termsAcceptances.id, acc));
    const lines = await signedCopyLines(r);
    const all = lines.join("\n");
    expect(all).toContain("How: Ticked the box on the payment page");
    expect(all).toContain("Customer phone: +18455550901");
    expect(all).toContain("Amount: $108.25");
    expect(all).toContain("Terms version: 2026-11-test");
    expect(all).toContain(`Fingerprint (SHA-256): ${r.termsHash}`);
    expect(all).toContain("The terms below match the fingerprint.");
    expect(all).toContain("1. The renter keeps the equipment safe.");
    expect(lines.every((l) => l.length <= 120)).toBe(true);
    const changed = await signedCopyLines({ ...r, termsText: r.termsText + " extra" });
    expect(changed.join("\n")).toContain("WARNING: the terms below do not match the fingerprint.");
  });
  it("is a real PDF, the same on every download", async () => {
    const a = await signedCopyPdf(acc);
    const b = await signedCopyPdf(acc);
    expect(a?.pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(a?.pdf.equals(b!.pdf)).toBe(true);
    expect(await signedCopyPdf(999999)).toBeNull();
    expect((await acceptancesFor(orderId)).map((x) => x.id)).toEqual([acc]);
  });
  it("wraps long lines at spaces", () => {
    expect(wrap("aa bb cc", 5)).toEqual(["aa bb", "cc"]);
    expect(wrap("x".repeat(12), 5)).toEqual(["xxxxx", "xxxxx", "xx"]);
  });
});

describe("WF-10-4 changes after booking", () => {
  it("lists every Edit Order change with when and who; a save without changes is left out", async () => {
    const { amendmentLines, amendmentPdf, orderChanges } = await import("@/lib/signed-copy");
    expect(await amendmentLines(orderId)).toContain("No changes were saved with Edit Order.");
    const [u] = await db.insert(schema.adminUsers).values({ name: "Leah Changes", phone: "+18455550902", role: "secretary" }).returning();
    await db.insert(schema.auditLog).values({ userId: u.id, action: "order.edited", entityType: "order", entityId: String(orderId), after: { changes: ["Event date 2027-07-19 to 2027-07-26", "Castle: 1 to 2"] } });
    await db.insert(schema.auditLog).values({ userId: u.id, action: "order.edited", entityType: "order", entityId: String(orderId), after: { changes: [] } });
    expect(await orderChanges(orderId)).toHaveLength(1);
    const lines = (await amendmentLines(orderId)).join("\n");
    expect(lines).toMatch(/Change 1: .* by Leah Changes/);
    expect(lines).toContain("- Event date 2027-07-19 to 2027-07-26");
    expect(lines).toContain("- Castle: 1 to 2");
    expect((await amendmentPdf(orderId))?.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(await amendmentPdf(999999)).toBeNull();
  });
  it("the download: Off = not found; On = staff with Orders only", async () => {
    const { GET: changes } = await import("@/app/api/admin/order-changes/[id]/route");
    const call = () => changes(new Request("https://x"), { params: Promise.resolve({ id: String(orderId) }) });
    h.staff = { userId: null, role: "owner" };
    expect((await call()).status).toBe(404);
    await saveSetting("amendmentPdfOn" as never, true as never);
    try {
      expect((await call()).status).toBe(200);
      h.staff = { userId: null, role: "delivery" };
      expect((await call()).status).toBe(403);
    } finally {
      await saveSetting("amendmentPdfOn" as never, false as never);
      h.staff = { userId: null, role: "owner" };
    }
  });
});

describe("WF-10-3 the download", () => {
  it("Off by default: not found", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).signedCopyPdfOn).toBe(false);
    h.staff = { userId: null, role: "owner" };
    expect((await get(acc)).status).toBe(404);
  });
  it("On: staff with Orders get the PDF (logged); others and signed-out people do not", async () => {
    await saveSetting("signedCopyPdfOn" as never, true as never);
    try {
      h.staff = { userId: null, role: "owner" };
      const r = await get(acc);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/pdf");
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.terms_copy_downloaded"));
      expect(log.some((l) => l.entityId === String(orderId))).toBe(true);
      expect((await get("abc")).status).toBe(404);
      h.staff = { userId: null, role: "delivery" };
      expect((await get(acc)).status).toBe(403);
      h.staff = null;
      expect((await get(acc)).status).toBe(401);
    } finally {
      await saveSetting("signedCopyPdfOn" as never, false as never);
      h.staff = { userId: null, role: "owner" };
    }
  });
});
