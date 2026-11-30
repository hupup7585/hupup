import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: which kinds of results the Search page shows, a tick per kind (Owner only). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "owner" as string };
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("Owner only");
    return { userId: 1, role: "owner", name: "T" };
  },
}));
const went: string[] = [];
vi.mock("next/navigation", () => ({ redirect: (u: string) => void went.push(u), notFound: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { readFileSync } from "node:fs";
import { SEARCH_KINDS, searchKindsOff, withoutOffKinds } from "@/lib/search-kinds";
import { searchHits } from "@/lib/search";
import { clearSettingsCache, getSettings } from "@/lib/settings";
import { saveSearchKindsAction } from "@/app/admin/(app)/search/kinds-actions";

describe("Search: kinds of results", () => {
  it("all five kinds are on to start; an unticked kind is saved as off and its results neither show nor count", async () => {
    expect(searchKindsOff("")).toEqual(new Set());
    const f = new FormData();
    f.set("q", "cohen");
    for (const k of SEARCH_KINDS) if (k !== "calls") f.append("kind", k);
    await saveSearchKindsAction(f);
    expect(went.pop()).toBe("/admin/search?q=cohen&kindsSaved=1");
    clearSettingsCache();
    const off = searchKindsOff((await getSettings()).searchKindsOff);
    expect(off).toEqual(new Set(["calls"]));
    const r = { orders: [], customers: [], emails: [], voicemails: [], calls: [{ callSid: "x" }] };
    expect(searchHits(withoutOffKinds(r, off) as never)).toBe(0);
    expect(searchHits(r as never)).toBe(1);
    expect(searchKindsOff("calls\nnope\nemails")).toEqual(new Set(["calls", "emails"]));
  });

  it("only the Owner can change them; the box shows only to the Owner", async () => {
    who.role = "manager";
    await expect(saveSearchKindsAction(new FormData())).rejects.toThrow();
    who.role = "owner";
    const page = readFileSync("src/app/admin/(app)/search/page.tsx", "utf8");
    expect(page).toContain('staff.role === "owner" && (');
    expect(page).toContain("data-search-kinds");
    expect(page).toContain("withoutOffKinds(");
  });
});
