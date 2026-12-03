import { beforeAll, describe, expect, it, vi } from "vitest";

/* WB-37 (deep check website, Dec 2, 2026): section breaks with the logo, at the Owner's spots (none by default). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));

import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { breakAfter, checkSectionBreaks, parseSectionBreaks } from "@/lib/section-breaks";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
const home = async () => renderToStaticMarkup(await (await import("@/app/page")).default());
const breaks = (html: string) => (html.match(/data-section-break/g) ?? []).length;
/** The section ids in page order, with a | where a break sits. */
const order = (html: string) => [...html.matchAll(/data-section-break|<section id="([a-z-]+)"/g)].map((m) => (m[1] ? m[1] : "|")).join(" ");

describe("WB-37: section break with the logo", () => {
  it("spots: 1 to 9, comma separated; anything else is refused", () => {
    expect(parseSectionBreaks("")).toEqual({ spots: [], error: null });
    expect(parseSectionBreaks("5, 2,2").spots).toEqual([2, 5]);
    expect(checkSectionBreaks("0")).toMatch(/1 to 9/);
    expect(checkSectionBreaks("two")).toMatch(/1 to 9/);
    expect(breakAfter([3], 2, 3)).toBe(false); // never after the last section
  });
  it("(a) default: no break", async () => {
    expect(breaks(await home())).toBe(0);
  });
  it("(b) spot 2: one break between Our Rentals and Why Choose Hup Up Attractions, decorative (no alt words)", async () => {
    await saveSetting("siteSectionBreaks" as never, "2" as never);
    const html = await home();
    expect(breaks(html)).toBe(1);
    expect(order(html)).toMatch(/rentals \| /);
    expect(html).toMatch(/aria-hidden="true" data-section-break="true"><div[^>]*><span[^>]*><\/span><img src="[^"]+"[^>]*alt=""/);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
  it("(c/d) several spots", async () => {
    await saveSetting("siteSectionBreaks" as never, "1, 2, 5" as never);
    expect(breaks(await home())).toBe(3);
    await saveSetting("siteSectionBreaks" as never, "" as never);
  });
});
