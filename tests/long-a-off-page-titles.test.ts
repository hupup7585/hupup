import { describe, expect, it, vi } from "vitest";

/* Website audit (Dec 3, 2026): a form or questions page that is off shows "Page Unavailable" in the tab, never its (draft) words. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

describe("off pages: the tab title", () => {
  it("contact and organization forms that are off", async () => {
    const { inquiryMetadata } = await import("@/app/contact/InquiryPage");
    for (const kind of ["contact", "organization"] as const) {
      const m = await inquiryMetadata(kind);
      expect(m.title).toBe("Page Unavailable | Hup Up Attractions");
      expect(m.robots).toEqual({ index: false, follow: true });
    }
  });
  it("the questions page that is off", async () => {
    const { generateMetadata } = await import("@/app/faq/page");
    expect((await generateMetadata()).title).toBe("Page Unavailable | Hup Up Attractions");
  });
});
