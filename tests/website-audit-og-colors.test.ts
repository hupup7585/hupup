import { beforeAll, describe, expect, it, vi } from "vitest";

/* Website audit (Dec 2, 2026): the share picture follows the brand colors and phone published in Admin (item 68). */
const h = vi.hoisted(() => ({ og: null as unknown }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/og", () => ({ ImageResponse: class { constructor(el: unknown) { h.og = el; } } }));

import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("the share picture", () => {
  it("uses today's colors with nothing published, and refreshes hourly", async () => {
    const mod = await import("@/app/opengraph-image");
    expect(mod.revalidate).toBe(3600);
    await mod.default();
    const html = renderToStaticMarkup(h.og as never).toLowerCase();
    expect(html).toContain("#8ccbff");
    expect(html).toContain("#ffd84d");
  });

  it("follows published colors", async () => {
    const { COLORS_DEFAULT_TEXT } = await import("@/lib/site-colors");
    const v = COLORS_DEFAULT_TEXT.replace(/#8ccbff/i, "#a0d4ff");
    const { checkColors } = await import("@/lib/site-colors");
    expect(checkColors(v)).toBeNull();
    await saveSetting("siteColors" as never, v as never);
    await (await import("@/app/opengraph-image")).default();
    expect(renderToStaticMarkup(h.og as never).toLowerCase()).toContain("#a0d4ff");
  });
});

describe("/terms while the Terms are off", () => {
  it("says noindex only; with the switch on, it follows the site", async () => {
    const prev = { v: process.env.VERCEL_ENV };
    process.env.VERCEL_ENV = "production";
    const { termsLiveNow } = await import("@/lib/legal-pages");
    const { generateMetadata } = await import("@/app/terms/page");
    if (!(await termsLiveNow())) expect((await generateMetadata()).robots).toEqual({ index: false, follow: true });
    await saveSetting("termsLiveOn" as never, true as never);
    expect(await termsLiveNow()).toBe(true);
    expect((await generateMetadata()).robots).toBeUndefined();
    process.env.VERCEL_ENV = prev.v;
  });
});
