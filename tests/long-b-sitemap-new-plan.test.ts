import { afterEach, describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): the live sitemap and the new plan pages: each address only while it is shown. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { todayISO } from "@/lib/dates";
import { addDaysISO } from "@/lib/jewish-calendar";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const urls = async () => (await (await import("@/app/sitemap")).default()).map((e) => new URL(e.url).pathname);
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);

describe("live sitemap", () => {
  it("lists category pages, FAQ and Owner pages only while shown; never a noindex or future page", async () => {
    Object.assign(process.env, { VERCEL_ENV: "production" });
    await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true });
    let u = await urls();
    for (const p of ["/categories/jumping-balloons", "/faq", "/contact", "/p/party-tips"]) expect(u, p).not.toContain(p);
    await set("siteCategoryPagesOn", true);
    await set("sitePages", "party-tips | Party Tips | on | menu\nPlan early.\n---\nhidden | Hidden Page | on | no menu\nNot for Google.\n---\nsoon | Coming Soon | on | no menu\nLater.");
    await set("sitePageSeoOn", true);
    await set("sitePageSeo", "hidden | noindex | -");
    await set("sitePageScheduleOn", true);
    await set("sitePageSchedule", `soon | ${addDaysISO(todayISO(), 5)} | -`);
    u = await urls();
    expect(u).toContain("/categories/jumping-balloons");
    expect(u).toContain("/p/party-tips");
    expect(u).not.toContain("/p/hidden");
    expect(u).not.toContain("/p/soon");
    expect(u).not.toContain("/faq"); // the FAQ page needs the Owner's words on the live site
  });
  it("a preview site lists nothing", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    expect(await urls()).toEqual([]);
  });
});
