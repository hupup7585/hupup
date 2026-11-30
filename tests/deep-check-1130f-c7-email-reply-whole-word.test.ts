import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C7: an email automatic reply fired when its word was only part of another word of the subject
   (RENT answered "Question about my current invoice", TENT "attention", BOOK "Facebook"). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { subjectHas } from "@/lib/email-auto-replies";

describe("C7: the subject word is a whole word", () => {
  it("never a piece of another word", () => {
    expect(subjectHas("Question about my current invoice", "RENT")).toBe(false);
    expect(subjectHas("For your attention", "TENT")).toBe(false);
    expect(subjectHas("Found you on Facebook", "BOOK")).toBe(false);
    expect(subjectHas("Wholesale question", "SALE")).toBe(false);
  });
  it("a whole word, any capitals, or neighbouring words written together", () => {
    expect(subjectHas("Can I rent a bouncer?", "RENT")).toBe(true);
    expect(subjectHas("Re: Price List please", "PRICELIST")).toBe(true);
    expect(subjectHas("pricelist", "PRICELIST")).toBe(true);
    expect(subjectHas("Price-list", "PRICELIST")).toBe(true);
  });
});
