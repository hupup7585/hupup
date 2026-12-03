import { describe, expect, it, vi } from "vitest";

/* New plan WF-3.3-6 (Dec 3, 2026): an uploaded certificate is checked by its first bytes, not its name. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { fileKindFromBytes } from "@/lib/tax-exempt";

const b = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("WF-3.3-6 file kind from bytes", () => {
  it("knows PDF, JPEG, PNG, WebP and HEIC", () => {
    expect(fileKindFromBytes(b("%PDF-1.7"))).toBe("application/pdf");
    expect(fileKindFromBytes(b([0xff, 0xd8, 0xff, 0xe1]))).toBe("image/jpeg");
    expect(fileKindFromBytes(b([0x89], "PNG", [13, 10, 26, 10]))).toBe("image/png");
    expect(fileKindFromBytes(b("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(fileKindFromBytes(b([0, 0, 0, 24], "ftypheic"))).toBe("image/heic");
  });
  it("refuses anything else, whatever its name", () => {
    expect(fileKindFromBytes(b("<html>"))).toBeNull();
    expect(fileKindFromBytes(b("PK", [3, 4]))).toBeNull(); // a Word or zip file
    expect(fileKindFromBytes(b([0, 0, 0, 24], "ftypmp42"))).toBeNull(); // a video
    expect(fileKindFromBytes(new Uint8Array())).toBeNull();
  });
});
