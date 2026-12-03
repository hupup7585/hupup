import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkMediaDetails, mediaLibrary, mediaLine, parseMediaDetails, pictureSize } from "@/lib/media-library";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-16 (Website-First p5 3.3; Dec 3, 2026): the media library; pictures are archived, never deleted. */
const png = (w: number, h: number) => {
  const d = new Uint8Array(24);
  d.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(d.buffer).setUint32(16, w);
  new DataView(d.buffer).setUint32(20, h);
  return d;
};
const jpg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
const A = "/api/catalog-photo/catalog/photos/aaa.jpg";
const B = "/api/catalog-photo/catalog/photos/bbb.png";

describe("media library", () => {
  it("off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteMediaLibraryOn).toBe(false);
  });
  it("reads width and height from PNG and JPG headers", () => {
    expect(pictureSize(png(1200, 800))).toEqual({ width: 1200, height: 800 });
    expect(pictureSize(jpg(640, 480))).toEqual({ width: 640, height: 480 });
    expect(pictureSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it("keeps every detail; a removed photo shows as archived with its page uses", () => {
    const details = [
      mediaLine({ url: A, type: "image/jpeg", bytes: 204800, width: 640, height: 480, uploaded: "2026-12-03", title: "Castle | big" }),
      mediaLine({ url: B, type: "image/png", bytes: 1000, width: null, height: null, uploaded: "2026-12-03", title: "Slide" }),
    ].join("\n");
    expect(checkMediaDetails(details)).toBeNull();
    expect(parseMediaDetails(details)[0]).toMatchObject({ title: "Castle   big", width: 640, height: 480, bytes: 204800 });
    const s = { siteMediaDetails: details, sitePhotos: `${B} | A slide`, sitePages: `party | Party | on | menu\n[Picture: https://x.example${A} | castle]` };
    const lib = mediaLibrary(s);
    expect(lib.map((m) => [m.url, m.archived, m.uses])).toEqual([
      [B, false, ["home"]],
      [A, true, ["page:party"]],
    ]);
  });
  it("Remove never deletes the stored file; Upload Photo keeps the details", () => {
    const src = readFileSync("src/app/admin/(app)/website/logo-actions.ts", "utf8");
    expect(src).not.toMatch(/r2Delete|deleteObject|\.delete\(/);
    expect(src).toContain('saveSetting("siteMediaDetails"');
    expect(checkMediaDetails("hello")).toMatch(/Upload Photo/);
  });
});
