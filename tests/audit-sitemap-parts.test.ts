import { afterEach, describe, expect, it, vi } from "vitest";

/* Audit Dec 4: each optional part of the live sitemap is guarded on its own, so one failing feature (here the
   collections) never drops the category, item or town pages. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/site-groups", () => ({
  collectionsShown: () => {
    throw new Error("broken collections setting");
  },
  collectionsWithItems: () => [],
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("live sitemap parts", () => {
  it("a failing collections part leaves the category pages and the home page in", async () => {
    Object.assign(process.env, { VERCEL_ENV: "production" });
    await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true });
    await saveSetting("siteCategoryPagesOn" as never, true as never);
    const u = (await (await import("@/app/sitemap")).default()).map((e) => new URL(e.url).pathname);
    expect(u).toContain("/");
    expect(u).toContain("/categories/jumping-balloons");
    expect(u.some((p) => p.startsWith("/collections/"))).toBe(false);
  });
});
