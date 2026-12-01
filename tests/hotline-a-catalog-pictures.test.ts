import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 5: with no catalog pictures set in Admin, one key 8 text request sent the
   words plus up to 30 item photos (31 picture texts) inside the call. Now at most 10 pictures, and on the phone the
   pictures after the first text go out after the step has answered. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { MAX_CATALOG_PICTURES, catalogPhotos, sendCatalogMessages } from "@/lib/catalog-send";

describe("Hotline A item 5: catalog pictures by text", () => {
  it("30 item photos and no Admin catalog pictures: at most 10 pictures", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const [c] = await db.insert(schema.categories).values({ name: "Balloons", sortOrder: 1, active: true }).returning();
    for (let i = 1; i <= 30; i++) await db.insert(schema.products).values({ categoryId: c.id, name: `Item ${i}`, priceCents: 100, quantity: 1, active: true, sortOrder: i, imageUrl: `/api/catalog-photo/items/item-${i}.jpg` });
    const photos = await catalogPhotos({});
    expect(MAX_CATALOG_PICTURES).toBe(10);
    expect(photos).toHaveLength(10);
    expect(photos[0].photo).toBe("/api/catalog-photo/items/item-1.jpg");
  });
  it("on the phone (later given): only the first text is sent before the step answers; the pictures after it", async () => {
    const sent: string[] = [];
    let queued: (() => Promise<unknown>) | null = null;
    const r = await sendCatalogMessages("Here is our catalog!", async (body, media) => (sent.push(media[0] ?? body), { sent: true }), { later: (fn) => void (queued = fn) });
    expect(r.sent).toBe(true);
    expect(sent).toEqual(["Here is our catalog!"]); // the caller waits for one text only
    expect(queued).not.toBeNull();
    await queued!();
    expect(sent).toHaveLength(11); // the words, then 10 pictures
  });
  it("without later (texts and the website): every message in order, as before", async () => {
    const sent: string[] = [];
    await sendCatalogMessages("Here is our catalog!", async (body, media) => (sent.push(media[0] ?? body), { sent: true }));
    expect(sent).toHaveLength(11);
  });
});
