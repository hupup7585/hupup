import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { contentDisposition } from "@/lib/content-disposition";

/* Deep check Nov 29, 2026 S31: a download whose file name has Hebrew or Yiddish letters answered a server error (HTTP
 * headers carry Latin-1 only). The customer's 30-day file link and the Owner's music downloads use one safe header. */
describe("deep check Nov 29 S31: file names in download headers", () => {
  it("a Hebrew / Yiddish name: the response is made (no error) and the real name is in filename*", () => {
    const name = "קאַטאַלאָג 2026.pdf";
    const h = contentDisposition("attachment", name);
    expect(() => new Response("x", { headers: { "content-disposition": h } })).not.toThrow();
    expect(/^[\x20-\x7e]*$/.test(h)).toBe(true);
    expect(h).toContain(`filename*=UTF-8''${encodeURIComponent(name)}`);
    expect(h).toMatch(/^attachment; filename="[_ ]+2026\.pdf"/);
  });
  it("quotes, backslashes and line breaks can't break the header; a plain name is unchanged", () => {
    expect(() => new Response("x", { headers: { "content-disposition": contentDisposition("inline", 'a"b\\c\r\nd.mp3') } })).not.toThrow();
    expect(contentDisposition("inline", "Song.mp3")).toBe(`inline; filename="Song.mp3"; filename*=UTF-8''Song.mp3`);
  });
  it("the old header with a Hebrew name fails, so both routes use the safe one", () => {
    expect(() => new Response("x", { headers: { "content-disposition": `attachment; filename="קאַטאַלאָג.pdf"` } })).toThrow();
    for (const f of ["src/app/api/files/[id]/route.ts", "src/app/api/admin/music/[id]/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("contentDisposition(");
      expect(src).not.toMatch(/content-disposition":\s*`/);
    }
  });
});
