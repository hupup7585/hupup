import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkItemVideos, itemVideo, parseItemVideos, videoEmbed } from "@/lib/site-videos";

/* Coverage A218 (Complete Rental System, Appendix A p31): videos per item, as a switch (Off = photos only, today). */
describe("A218 item videos", () => {
  it("Off by default; editable in Admin", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteItemVideosOn, d.siteItemVideos]).toEqual([false, ""]);
    expect(configDef("siteItemVideosOn")?.mode).toBe("edit");
    expect(configDef("siteItemVideos")?.mode).toBe("edit");
    expect(itemVideo({ siteItemVideos: "Castle | https://youtu.be/abc123XYZ" }, "Castle")).toBeNull();
  });
  it("YouTube and Vimeo links become privacy-friendly players; anything else is refused", () => {
    expect(videoEmbed("https://www.youtube.com/watch?v=abc123XYZ")).toBe("https://www.youtube-nocookie.com/embed/abc123XYZ");
    expect(videoEmbed("https://youtu.be/abc123XYZ")).toBe("https://www.youtube-nocookie.com/embed/abc123XYZ");
    expect(videoEmbed("https://youtube.com/shorts/abc123XYZ")).toBe("https://www.youtube-nocookie.com/embed/abc123XYZ");
    expect(videoEmbed("https://vimeo.com/123456789")).toBe("https://player.vimeo.com/video/123456789");
    for (const bad of ["http://youtu.be/abc123XYZ", "https://evil.example/watch?v=abc123XYZ", "javascript:alert(1)", "https://youtu.be/a\"><script>", "not a link"]) expect(videoEmbed(bad)).toBeNull();
    expect(checkItemVideos("")).toBeNull();
    expect(checkItemVideos("Castle | https://youtu.be/abc123XYZ")).toBeNull();
    expect(checkItemVideos("Castle https://youtu.be/abc123XYZ")).toMatch(/item name \|/);
    expect(checkItemVideos("Castle | https://example.com/v.mp4")).toMatch(/YouTube or Vimeo/);
    expect(parseItemVideos("Castle | https://youtu.be/abc123XYZ\nBad | nope")).toHaveLength(1);
  });
  it("On: the item's own video by its name (any capitals); others get none", () => {
    const s = { siteItemVideosOn: true, siteItemVideos: "Castle Bounce | https://youtu.be/abc123XYZ" };
    expect(itemVideo(s, "castle bounce")).toBe("https://www.youtube-nocookie.com/embed/abc123XYZ");
    expect(itemVideo(s, "Slide")).toBeNull();
    const page = readFileSync("src/app/rentals/[item]/page.tsx", "utf8");
    expect(page).toContain("itemVideo(s as Record<string, unknown>, item.name)");
    expect(page).toContain('loading="lazy"');
    expect(page).toContain("title={item.name}");
  });
});

describe("A218: unlisted Vimeo links keep their privacy code (audit Dec 3)", () => {
  it("vimeo.com/<id>/<hash> and ?h= keep the hash; public links unchanged", async () => {
    const { videoEmbed } = await import("@/lib/site-videos");
    expect(videoEmbed("https://vimeo.com/123456789")).toBe("https://player.vimeo.com/video/123456789");
    expect(videoEmbed("https://vimeo.com/123456789/abcdef1234")).toBe("https://player.vimeo.com/video/123456789?h=abcdef1234");
    expect(videoEmbed("https://player.vimeo.com/video/123456789?h=abcdef1234")).toBe("https://player.vimeo.com/video/123456789?h=abcdef1234");
    expect(videoEmbed("https://player.vimeo.com/video/123456789?h=<bad>")).toBe("https://player.vimeo.com/video/123456789");
  });
});
