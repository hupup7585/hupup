import { describe, expect, it, vi } from "vitest";

/*
 * Long list item 8 (Abraham, Dec 2, 2026, 8:20 PM ET): /book, /booking, /reserve and /order. Today (and by default)
 * the "temporarily unavailable" page, as the website books by phone; the Admin choice sends them home, to Contact Us or
 * to Our Rentals instead.
 */
const nav = vi.hoisted(() => ({ to: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (h: string) => { nav.to = h; throw new Error("REDIRECT"); },
}));

import { saveSetting } from "@/lib/settings";
import { bookTargetHref, BOOK_PATHS } from "@/lib/book-paths";

const go = async (mod: string) => {
  nav.to = "";
  try {
    await (await import(mod)).default();
  } catch (e) {
    return (e as Error).message === "REDIRECT" ? nav.to : (e as Error).message;
  }
  return "rendered";
};

describe("booking addresses", () => {
  it("default: the temporarily unavailable page on every booking address", async () => {
    expect(bookTargetHref(undefined)).toBeNull();
    for (const p of BOOK_PATHS) expect(await go(`@/app/${p}/page`)).toBe("NOT_FOUND");
  });
  it("each Admin choice sends every booking address there", async () => {
    for (const [choice, href] of [["home", "/#top"], ["contact", "/#contact"], ["rentals", "/#rentals"]] as const) {
      await saveSetting("siteBookPathTarget" as never, choice as never);
      for (const p of BOOK_PATHS) expect(await go(`@/app/${p}/page`)).toBe(href);
    }
    await saveSetting("siteBookPathTarget" as never, "unavailable" as never);
    expect(await go("@/app/book/page")).toBe("NOT_FOUND");
    expect(bookTargetHref("something else")).toBeNull();
  });
  it("is in Admin with an explanation, starting on today's page", async () => {
    const { configDef } = await import("@/lib/config-registry");
    const { configExplanation } = await import("@/lib/config-explanations");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect(configDef("siteBookPathTarget")!.choices).toEqual(["unavailable", "home", "contact", "rentals"]);
    expect(configExplanation("siteBookPathTarget")!.what).toMatch(/reservations are by phone/);
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteBookPathTarget).toBe("unavailable");
  });
});
