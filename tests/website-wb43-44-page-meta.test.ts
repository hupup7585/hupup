import { describe, expect, it, vi } from "vitest";

/* WB-43 / WB-44 (Dec 2, 2026): invoice page title style and descriptions for never-indexed pages; defaults = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { pageMeta } from "@/lib/page-meta";
import { saveSetting } from "@/lib/settings";

describe("WB-43 / WB-44", () => {
  it("defaults: today's titles, no descriptions", async () => {
    expect(await pageMeta("invoice")).toMatchObject({ title: "Your Invoice · Hup Up Attractions", description: null });
    expect(await pageMeta("pay")).toMatchObject({ title: "Review and Pay | Hup Up Attractions", description: null });
  });
  it("bar and number styles; a description once filled in", async () => {
    await saveSetting("siteInvoiceTitleStyle" as never, "bar" as never);
    expect((await pageMeta("invoice")).title).toBe("Your Invoice | Hup Up Attractions");
    await saveSetting("siteInvoiceTitleStyle" as never, "number" as never);
    expect((await pageMeta("invoice", { invoiceNumber: "INV-1001" })).title).toBe("Invoice INV-1001 | Hup Up Attractions");
    expect((await pageMeta("invoice")).title).toBe("Your Invoice | Hup Up Attractions"); // no real link: no number
    await saveSetting("siteInvoiceDescription" as never, "Your invoice from Hup Up Attractions. View or print it here." as never);
    expect((await pageMeta("invoice")).description).toBe("Your invoice from Hup Up Attractions. View or print it here.");
  });
});
