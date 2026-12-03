import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-14 (Dec 3, 2026): business profile on the accountant's reports; empty to start (today's reports). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { profileLine } from "@/lib/books-basis";
import { BOOKS_OPTIONS } from "@/lib/books-options";

describe("Books Spec P1-14: business profile", () => {
  it("empty to start: Hup Up Attractions only, as today", async () => {
    expect(await profileLine()).toBe("Hup Up Attractions");
  });
  it("legal name, doing business as and address", async () => {
    await saveSetting("booksLegalName", "Example Rentals LLC");
    expect(await profileLine()).toBe("Example Rentals LLC, doing business as Hup Up Attractions");
    await saveSetting("booksDba", "Hup Up Attractions");
    await saveSetting("booksBusinessAddress", "1 Main Street\nMonroe, NY 10950");
    expect(await profileLine()).toBe("Example Rentals LLC, doing business as Hup Up Attractions. 1 Main Street, Monroe, NY 10950");
  });
  it("text boxes are checked for length", () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksLegalName")!;
    expect(o.text!.check("x".repeat(201))).toMatch(/under 200/);
    expect(o.text!.check("ok")).toBeNull();
  });
  it("print view and Excel About sheet use it; the website never does", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/print/page.tsx", "utf8")).toMatch(/profileLine\(\)/);
    expect(readFileSync("src/app/api/admin/books/export/route.ts", "utf8")).toMatch(/profileLine\(\)/);
    const { execSync } = await import("node:child_process");
    expect(execSync("grep -rl 'booksBusinessAddress\\|profileLine' src/app --include=*.tsx | grep -v '/admin/' || true").toString().trim()).toBe("");
  });
});
