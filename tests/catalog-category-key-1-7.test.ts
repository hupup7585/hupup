import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Phone Line (Dec 2, 2026): the phone menu reads categories on keys 1 to 7 (8 is schools, corporate events and
   organizations), so Catalog takes 1 to 7 and warns on a category already set to 8. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const redirects: string[] = [];
vi.mock("next/navigation", () => ({ redirect: (u: string) => { redirects.push(u); throw new Error("NEXT_REDIRECT"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { saveCategoryAction } from "@/app/admin/(app)/catalog/actions";

const form = (key: string) => {
  const f = new FormData();
  f.set("name", `Test ${key}`);
  f.set("ivrDigit", key);
  return f;
};

describe("Catalog category phone key", () => {
  it("refuses key 8 and takes key 7", async () => {
    await expect(saveCategoryAction(form("8"))).rejects.toThrow("NEXT_REDIRECT");
    expect(decodeURIComponent(redirects.at(-1)!)).toMatch(/error=Phone key must be 1-7/);
    await expect(saveCategoryAction(form("7"))).rejects.toThrow("NEXT_REDIRECT");
    expect(redirects.at(-1)).toMatch(/\?ok=/);
  });
  it("the page offers 1 to 7 and warns on a category on key 8", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain('max={7}');
    expect(page).toContain("data-category-key-unreachable");
  });
});
