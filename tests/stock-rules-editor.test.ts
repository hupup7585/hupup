import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Catalog > Stock Rules (Dec 3, 2026): the accessories each item needs (accessoryNeeds) and the cleaning days after
 * pickup (rentalBufferDays), edited item by item; the saved text passes the same checks as All Settings. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { getSettings } from "@/lib/settings";
import { parseAccessoryNeeds } from "@/lib/accessory-needs";
import { parseRentalBufferDays } from "@/lib/rental-buffer-days";
import { withAccessory, withBufferDays } from "@/lib/stock-rules-edit";
import { saveAccessoryAction, saveBufferDaysAction } from "@/app/admin/(app)/catalog/stock-rules/actions";

const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("Stock Rules: building the saved text", () => {
  it("adds, changes and takes off an accessory", () => {
    const a = withAccessory("", 12, 30, "2");
    expect(JSON.parse(a)).toEqual({ "12": [{ accessoryProductId: 30, qtyPerUnit: 2 }] });
    const b = withAccessory(a, 12, 31, "1");
    expect(parseAccessoryNeeds(b).get(12)).toHaveLength(2);
    const c = withAccessory(b, 12, 30, "3");
    expect(parseAccessoryNeeds(c).get(12)).toEqual([{ accessoryProductId: 31, qtyPerUnit: 1 }, { accessoryProductId: 30, qtyPerUnit: 3 }]);
    expect(withAccessory(withAccessory(c, 12, 30, "0"), 12, 31, "0")).toBe("");
    expect(() => withAccessory("", 12, 12, "1")).toThrow(/own accessory/);
    expect(() => withAccessory("", 12, 30, "1.5")).toThrow(/whole number/);
  });
  it("sets and clears cleaning days for an item or a category", () => {
    const a = withBufferDays("", "c:3", "2");
    const b = withBufferDays(a, "12", "0");
    const parsed = parseRentalBufferDays(b);
    expect([parsed.categories.get(3), parsed.products.get(12)]).toEqual([2, 0]);
    expect(JSON.parse(withBufferDays(b, "c:3", ""))).toEqual({ "12": 0 });
    expect(() => withBufferDays("", "12", "31")).toThrow(/0 to 30/);
    expect(() => withBufferDays("", "x", "1")).toThrow(/not on the list/);
  });
});

describe("Stock Rules: the page saves the settings", () => {
  it("saves through the actions and refuses bad numbers", async () => {
    expect(await run(() => saveAccessoryAction(fd({ itemId: "5", accessoryId: "6", perUnit: "2" })))).toMatch(/Accessories saved/);
    expect(parseAccessoryNeeds((await getSettings()).accessoryNeeds).get(5)).toEqual([{ accessoryProductId: 6, qtyPerUnit: 2 }]);
    expect(await run(() => saveBufferDaysAction(fd({ key: "c:2", days: "99" })))).toMatch(/Not saved: Cleaning days after pickup: a whole number from 0 to 30/);
    expect(await run(() => saveBufferDaysAction(fd({ key: "c:2", days: "1" })))).toMatch(/Cleaning days saved/);
    expect(parseRentalBufferDays((await getSettings()).rentalBufferDays).categories.get(2)).toBe(1);
  });
  it("Catalog links to it", () => expect(readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8")).toContain('href="/admin/catalog/stock-rules"'));
});

describe("Catalog > Stock Rules: packages (CR-2 follow-up)", () => {
  it("adds, changes and takes off an item in a package; refuses itself and a package in a package", async () => {
    const { withPackageItem } = await import("@/lib/stock-rules-edit");
    const a = withPackageItem("", 40, 12, "1");
    expect(JSON.parse(a)).toEqual({ "40": { "12": 1 } });
    const b = withPackageItem(a, 40, 13, "2");
    expect(JSON.parse(b)).toEqual({ "40": { "12": 1, "13": 2 } });
    expect(withPackageItem(withPackageItem(b, 40, 13, "0"), 40, 12, "0")).toBe("");
    expect(() => withPackageItem(b, 40, 40, "1")).toThrow(/itself/);
    expect(() => withPackageItem(b, 41, 40, "1")).toThrow(/another package/);
    expect(() => withPackageItem(b, 40, 12, "x")).toThrow(/whole number/);
  });
  it("the Stock Rules page has the packages box", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/catalog/stock-rules/page.tsx", "utf8")).toContain("data-stock-rules-packages");
  });
});
