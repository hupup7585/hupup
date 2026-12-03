import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-3.3-2 (Dec 3, 2026), migration 0159: Save as Draft / Publish Draft / Discard Draft for a live Catalog
 * item, behind catalogDraftsOn (default Off). The live item is not changed until the draft is published. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { draftChanges, openDraft } from "@/lib/catalog-drafts";
import { discardDraftAction, publishDraftAction, saveProductDraftAction } from "@/app/admin/(app)/catalog/actions";

let cat = 0;
let item = 0;
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};
const form = (extra: Record<string, string> = {}) => {
  const f = new FormData();
  const v = { id: String(item), name: "Castle Dr", price: "300.00", quantity: "2", categoryId: String(cat), description: "New words", active: "on", ...extra };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};
const product = async () => (await db.select().from(schema.products).where(eq(schema.products.id, item)))[0];

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Castles Dr" }).returning())[0].id;
  item = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle Dr", priceCents: 25000, quantity: 2, active: true, description: "Old words" }).returning())[0].id;
});

describe("WF-3.3-2 Catalog drafts", () => {
  it("Off by default; refused while off", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).catalogDraftsOn).toBe(false);
    expect(await run(() => saveProductDraftAction(form()))).toMatch(/turned off in Settings/);
  });
  it("save keeps the live item as it is, a second save replaces the draft, publish puts it live", async () => {
    await saveSetting("catalogDraftsOn" as never, true as never);
    try {
      expect(await run(() => saveProductDraftAction(form()))).toMatch(/ok=Draft saved for "Castle Dr"/);
      expect(await run(() => saveProductDraftAction(form({ price: "310.00" })))).toMatch(/Draft saved/);
      expect([(await product()).priceCents, (await product()).description]).toEqual([25000, "Old words"]);
      const d = (await openDraft(item))!;
      expect((await db.select().from(schema.catalogDrafts)).length).toBe(1);
      const p = await product();
      expect(draftChanges(p, d.fields as Record<string, unknown>, () => "Castles Dr")).toEqual([
        { field: "Price", live: "250.00", draft: "310.00" },
        { field: "Description", live: "Old words", draft: "New words" },
      ]);
      const f = new FormData();
      f.set("draftId", String(d.id));
      expect(await run(() => publishDraftAction(f))).toMatch(/ok=/);
      expect([(await product()).priceCents, (await product()).description]).toEqual([31000, "New words"]);
      expect(await openDraft(item)).toBeNull();
      expect(await run(() => publishDraftAction(f))).toMatch(/already published or discarded/);
    } finally {
      await saveSetting("catalogDraftsOn" as never, false as never);
    }
  });
  it("a draft that Save Item refuses stays open; discard keeps the live item", async () => {
    await saveSetting("catalogDraftsOn" as never, true as never);
    try {
      await run(() => saveProductDraftAction(form({ price: "abc" })));
      const d = (await openDraft(item))!;
      const f = new FormData();
      f.set("draftId", String(d.id));
      expect(await run(() => publishDraftAction(f))).toMatch(/error=Name, category, price and units owned are required/);
      expect(await openDraft(item)).not.toBeNull();
      expect(await run(() => discardDraftAction(f))).toMatch(/ok=Draft discarded/);
      expect(await openDraft(item)).toBeNull();
      expect((await product()).priceCents).toBe(31000);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(item)));
      expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["catalog.draft_saved", "catalog.draft_published", "catalog.draft_discarded"]));
    } finally {
      await saveSetting("catalogDraftsOn" as never, false as never);
    }
  });
  it("Catalog shows Save as Draft and the draft box only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain("draftsOn && p && (");
    expect(page).toContain("data-catalog-draft");
  });
  it("a draft of an item put in Garbage since is not published", async () => {
    await saveSetting("catalogDraftsOn" as never, true as never);
    try {
      await run(() => saveProductDraftAction(form({ price: "320.00" })));
      const d = (await openDraft(item))!;
      await db.update(schema.products).set({ trashedAt: new Date() }).where(eq(schema.products.id, item));
      const f = new FormData();
      f.set("draftId", String(d.id));
      expect(await run(() => publishDraftAction(f))).toMatch(/in Garbage/);
      expect((await product()).priceCents).toBe(31000);
      await db.update(schema.products).set({ trashedAt: null }).where(eq(schema.products.id, item));
    } finally {
      await saveSetting("catalogDraftsOn" as never, false as never);
    }
  });
  it("audit: a draft is not published over a later live change; an approved contraction is kept", async () => {
    await saveSetting("catalogDraftsOn" as never, true as never);
    try {
      await run(() => saveProductDraftAction(form({ price: "330.00", allowContraction: "on" })));
      const d = (await openDraft(item))!;
      expect((d.fields as Record<string, unknown>).allowContraction).toBe("on");
      await db.update(schema.products).set({ priceCents: 34000 }).where(eq(schema.products.id, item)); // Save Item meanwhile
      const f = new FormData();
      f.set("draftId", String(d.id));
      expect(await run(() => publishDraftAction(f))).toMatch(/Not published: Price changed on the live item/);
      expect((await product()).priceCents).toBe(34000);
      await run(() => saveProductDraftAction(form({ price: "330.00" }))); // saved again from the live item
      const f2 = new FormData();
      f2.set("draftId", String((await openDraft(item))!.id));
      expect(await run(() => publishDraftAction(f2))).toMatch(/ok=/);
      expect((await product()).priceCents).toBe(33000);
    } finally {
      await saveSetting("catalogDraftsOn" as never, false as never);
    }
  });
});
