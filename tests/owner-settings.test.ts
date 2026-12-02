import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/* Settings (Abraham, Nov 28, 2026, 11:41 to 11:51 PM): one Owner-only entry, every settings page reachable, and
   "Undo last change" (steps back) and "Reset to original" on every setting. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { NAV_BOTTOM, NAV_GROUPS } from "@/components/Sidebar";
import { SETTINGS_TILES } from "@/lib/settings-tiles";
import { publishDraft, resetToOriginal, saveDraft, undoLast } from "@/lib/config-versions";
import { getSettings } from "@/lib/settings";

describe("the Settings entry", () => {
  it("at the end of the menu, right above My account, Owner only", () => {
    expect(NAV_BOTTOM.map(([h, , l, r]) => [h, l, r])).toEqual([
      ["/admin/owner-settings", "Settings", ["owner"]],
      ["/admin/account", "My account", ["owner", "secretary"]],
    ]);
    expect(NAV_GROUPS.some((g) => g.title === "Settings")).toBe(false);
    expect(readFileSync("src/app/admin/(app)/owner-settings/page.tsx", "utf8")).toContain("await requireOwner();");
  });
  it("every settings page of Admin is reachable from a Settings tile", () => {
    const linked = new Set(SETTINGS_TILES.flatMap((t) => t.links.map(([h]) => h.split("?")[0])));
    for (const p of ["/admin/hours", "/admin/holidays", "/admin/settings", "/admin/config", "/admin/status", "/admin/keys", "/admin/design", "/admin/offers", "/admin/discounts", "/admin/catalog", "/admin/catalog-send", "/admin/delivery-settings", "/admin/phone/settings", "/admin/phone/timing", "/admin/phone/prompts", "/admin/phone/screens", "/admin/phone/library", "/admin/phone/menu-order", "/admin/phone/music", "/admin/phone/phonepay", "/admin/staff", "/admin/bookkeeping"]) expect(linked.has(p), p).toBe(true);
    // every Admin page folder named like a settings page is in the list
    const dirs: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (f === "page.tsx") dirs.push(d.replace(/^src\/app\/admin\/\(app\)/, "/admin").replace(/\/$/, ""));
      }
    };
    walk("src/app/admin/(app)");
    for (const d of dirs.filter((x) => /settings|timing|hours|holidays|config|keys/.test(x) && !x.includes("owner-settings") && !x.includes("["))) expect(linked.has(d), d).toBe(true);
  });
});

describe("Undo last change and Reset to original", () => {
  const set = async (v: string, u = "test") => {
    const d = await saveDraft("promosPerYear", v, null, u);
    await publishDraft("promosPerYear", d.id, null);
  };
  it("undo steps back one change at a time, twice", async () => {
    // New plan item 36 (Dec 2, 2026): the limit can never be above the SMS Terms' 5, so the steps go down
    await set("3");
    await set("4");
    // undo 1: back to 3
    let d = await undoLast("promosPerYear", null);
    await publishDraft("promosPerYear", d.id, null);
    expect(String((await getSettings()).promosPerYear)).toBe("3");
    // undo 2: back to the original 5 (not forward to 4 again)
    d = await undoLast("promosPerYear", null);
    await publishDraft("promosPerYear", d.id, null);
    expect(String((await getSettings()).promosPerYear)).toBe("5");
  });
  it("reset to original: from any value, as a draft to publish; refused when it already is", async () => {
    await set("2"); // new plan item 36: at most the SMS Terms' 5
    const d = await resetToOriginal("promosPerYear", null);
    await publishDraft("promosPerYear", d.id, null);
    expect(String((await getSettings()).promosPerYear)).toBe("5");
    await expect(resetToOriginal("promosPerYear", null)).rejects.toThrow(/already the original/);
  });
  it("both buttons on All settings ask first", () => {
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    expect(page).toContain(">Undo Last Change</ConfirmSubmit>");
    expect(page).toContain(">Reset to Original</ConfirmSubmit>");
  });
});
