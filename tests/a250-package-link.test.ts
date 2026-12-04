import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A250 (Dec 3, 2026): a New Booking link that fills in one party package. Switch packageLinkOn, Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as C from "@/lib/order-copy";

async function product(name: string, active = true) {
  const [cat] = await db.insert(schema.categories).values({ name: `Packages ${name}`, slug: `pk-${name.toLowerCase().replace(/\W+/g, "-")}-${Math.random().toString(36).slice(2, 7)}` } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name, priceCents: 50000, quantity: 2, active } as never).returning();
  return p.id as number;
}

describe("A250 package link", () => {
  it("is Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).packageLinkOn).toBe(false);
    expect(C.packageLinkOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
    expect(C.packageLinkOn({ packageLinkOn: true })).toBe(true);
  });

  it("fills in one package that is listed and active", async () => {
    const pkg = await product("Birthday Package");
    const slide = await product("Wave Slide");
    const contents = JSON.stringify({ [pkg]: { [slide]: 1 } });
    const seed = await C.packagePrefill(pkg, contents);
    expect(seed?.from).toEqual({ kind: "package", id: pkg, label: "Birthday Package" });
    expect(seed?.items).toEqual({ [String(pkg)]: 1 });
    expect(seed?.name).toBe("");
    expect(C.packageLink(pkg)).toBe(`/admin/pos?package=${pkg}`);
  });

  it("gives nothing for an item that is not a package or is not active", async () => {
    const pkg = await product("Old Package", false);
    const slide = await product("Water Slide");
    const contents = { [pkg]: { [slide]: 2 } };
    expect(await C.packagePrefill(pkg, contents)).toBeNull();
    expect(await C.packagePrefill(slide, contents)).toBeNull();
    expect(await C.packagePrefill(pkg, "")).toBeNull();
  });

  it("New Booking and Stock Rules only use the link while the switch is On", () => {
    const pos = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(pos).toContain("packageLinkOn");
    expect(pos).toContain("packagePrefill(packageId");
    const rules = readFileSync("src/app/admin/(app)/catalog/stock-rules/page.tsx", "utf8");
    expect(rules).toContain("packageLinkOn === true");
    expect(rules).toContain("New Booking with This Package");
  });
});
