import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D13: /catalog/<file> had no guard: with the database or file storage down, the visitor
   got a bare 500 error instead of the link's own "Not found" (as for no catalog). */
vi.mock("@/lib/catalog-pdf", () => ({
  currentCatalog: async () => {
    throw new Error("database down");
  },
  catalogPdfBytes: async () => {
    throw new Error("storage down");
  },
}));
import { GET } from "@/app/catalog/[file]/route";

describe("D13 catalog link with the database down", () => {
  it("answers 404 Not found, never throws", async () => {
    const r = await GET(new Request("https://x/catalog/1.pdf"), { params: Promise.resolve({ file: "1.pdf" }) });
    expect(r.status).toBe(404);
    expect(r.headers.get("X-Robots-Tag")).toBe("noindex");
  });
});
