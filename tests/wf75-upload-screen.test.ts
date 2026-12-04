import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* WF-75: basic upload screen (uploadScreenOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { screenBytes, screenUpload } from "@/lib/upload-screen";

const b = (s: string) => Buffer.from(s, "latin1");
const eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

describe("upload screen", () => {
  it("refuses programs, scripts, the test virus, script pages, PDFs that run code and macro files", () => {
    expect(screenBytes(b("MZ\x90\x00rest"))).toBe("a Windows program");
    expect(screenBytes(b("\x7fELF..."))).toBe("a Linux program");
    expect(screenBytes(Buffer.from("cffaedfe00", "hex"))).toBe("a Mac program");
    expect(screenBytes(b("#!/bin/sh\nrm -rf /"))).toBe("a script");
    expect(screenBytes(b(eicar))).toBe("a virus test file");
    expect(screenBytes(b('<svg><script>alert(1)</script></svg>'))).toBe("a page with a script");
    expect(screenBytes(b("%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>"))).toBe("a PDF that runs code");
    expect(screenBytes(b("PK\x03\x04....word/vbaProject.bin"))).toBe("an Office file with macros");
  });
  it("lets real PDFs and photos through; program headers only count at the start of the file", () => {
    expect(screenBytes(b("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj %%EOF"))).toBeNull();
    expect(screenBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBeNull();
    expect(screenBytes(b("MZ in the middle of a later piece"), false)).toBeNull();
  });
  it("Off by default: nothing is refused; On: refused with a reason", async () => {
    expect(SETTING_DEFAULTS.uploadScreenOn).toBe(false);
    expect(await screenUpload(b("MZ"), "test")).toBeNull();
    await saveSetting("uploadScreenOn" as never, true as never);
    clearSettingsCache();
    expect(await screenUpload(b("MZ"), "test")).toMatch(/refused by the upload check \(a Windows program\)/);
  });
  it("runs on Inbox attachments, Books receipts and tax-exempt certificates", () => {
    expect(readFileSync("src/lib/inbox.ts", "utf8")).toContain('screenUpload(data, "Inbox attachment", idx === 0)');
    expect(readFileSync("src/lib/tax-exempt.ts", "utf8")).toContain('screenUpload(file.bytes, "tax-exempt certificate")');
    expect(readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8")).toContain('screenUpload(data, "Books receipt")');
  });
});
