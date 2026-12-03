import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-14 (Dec 3, 2026): when the customer opened the invoice link; Off to start, never throws. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { saveSetting } from "@/lib/settings";
import { createDoc } from "@/lib/invoices";
import { recordView, timeline, trackingOn, viewsFor } from "@/lib/invoice-tracking";

const invoice = () => createDoc({ kind: "invoice", customerName: "Shul", issueDate: "2026-12-01", termsDays: 14, lines: [{ description: "Bounce", qty: 1, unitCents: 20000 }], issue: true } as never, null);

describe("Books Spec P2-14: invoice tracking", () => {
  it("off to start: nothing is recorded", async () => {
    const d = await invoice();
    expect(await trackingOn()).toBe(false);
    expect(await recordView(d.id)).toBe(false);
    expect((await viewsFor([d.id])).size).toBe(0);
  });

  it("on: the first opening is kept, again within the hour is not, later is", async () => {
    await saveSetting("booksInvoiceTracking", "views");
    const d = await invoice();
    // Main, Dec 3, 2026: a day after now (it was fixed at 15:00 today, so after 15:00 the view sorted before "Made", which
    // is stamped with the real time the invoice was made)
    const t0 = new Date(Math.floor(Date.now() / 1000) * 1000 + 24 * 60 * 60_000);
    expect(await recordView(d.id, t0)).toBe(true);
    expect(await recordView(d.id, new Date(t0.getTime() + 30 * 60_000))).toBe(false);
    expect(await recordView(d.id, new Date(t0.getTime() + 2 * 60 * 60_000))).toBe(true);
    const v = (await viewsFor([d.id])).get(d.id)!;
    expect(v.count).toBe(2);
    expect(v.first.toISOString()).toBe(t0.toISOString());
    expect(v.last.getTime()).toBe(t0.getTime() + 2 * 60 * 60_000);
    const steps = (await timeline(d.id)).map((s) => s.what);
    expect(steps).toContain("Viewed by the customer");
    expect(steps[0]).toBe("Made");
  });

  it("the customer page calls it only after the link and status checks", () => {
    const src = readFileSync("src/app/invoice/[id]/page.tsx", "utf8");
    const check = src.indexOf('d.doc.status === "void") notFound();');
    const call = src.indexOf("recordView(id)");
    expect(check).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(check);
  });
});
