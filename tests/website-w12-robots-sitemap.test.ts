import { describe, expect, it, vi } from "vitest";

/* Deep check W-12 (Dec 2, 2026): robots keeps /invoice and /unsubscribe out; the sitemap dates pages by their last publish. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";

describe("robots and sitemap", () => {
  it("robots on the live site keeps the private pages out", async () => {
    const prev = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    const r = (await import("@/app/robots")).default();
    process.env.VERCEL_ENV = prev;
    const dis = (r.rules as { disallow: string[] }[])[0].disallow;
    for (const p of ["/admin", "/api", "/pay", "/paid", "/invoice", "/unsubscribe"]) expect(dis).toContain(p);
  });
  it("a page with nothing published has no date; after a publish it has that date", async () => {
    const { pageKeys, lastPublished } = await import("@/lib/sitemap-dates");
    const { SITE_WORD_KEYS } = await import("@/lib/site-words");
    expect(await lastPublished(pageKeys("/privacy", SITE_WORD_KEYS))).toBeNull();
    const at = new Date("2026-12-01T15:00:00Z");
    await db.insert(schema.configVersions).values({ key: "legalPrivacyDate", value: "December 1, 2026", status: "live", publishedAt: at } as never);
    expect((await lastPublished(pageKeys("/privacy", SITE_WORD_KEYS)))?.toISOString()).toBe(at.toISOString());
    expect(await lastPublished(pageKeys("/sms-terms", SITE_WORD_KEYS))).toBeNull();
    expect(pageKeys("", SITE_WORD_KEYS)).toContain("siteHomeSections");
    expect(pageKeys("/p/tips", SITE_WORD_KEYS)).toEqual(["sitePages"]);
  });
});
