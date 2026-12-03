import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Catalog and answers (Abraham, Nov 17, 2026). In-memory database; R2 and texts are stand-ins. */
const h = vi.hoisted(() => ({ stored: new Map<string, Uint8Array>(), r2Down: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", async (orig) => ({
  ...(await orig<typeof import("@/lib/r2")>()),
  r2Put: async (key: string, data: Uint8Array) => void h.stored.set(key, data),
  r2Get: async (key: string) => (h.r2Down ? Promise.reject(new Error("R2 not reachable")) : h.stored.has(key) ? new Response(new Uint8Array(h.stored.get(key)!)) : new Response("no", { status: 404 })),
}));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: 1, role: "owner", name: "Owner", phone: "+18457777585" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { deliveryPromoActive, zoneFee } from "@/lib/delivery-areas";
import { trashProductAction, uploadCatalogPhotoAction } from "@/app/admin/(app)/catalog/actions";
import { GET as catalogPhoto } from "@/app/api/catalog-photo/[...key]/route";
import { catalogTextMessages } from "@/lib/catalog-send";
import { saveSetting } from "@/lib/settings";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(100).fill(3)]);
let productId = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 15000, quantity: 1, active: true }).returning();
  productId = p.id;
});

describe("free delivery promo counts by the delivery date", () => {
  it("a delivery inside the dates gets it, even if booked before; one after the end does not", () => {
    const on = { deliveryPromoOn: true, deliveryPromoStart: "2026-12-01", deliveryPromoEnd: "2026-12-10" };
    expect(deliveryPromoActive(on, "2026-12-05")).toBe(true);
    expect(zoneFee("local", on, "2026-12-05")).toBe(0);
    expect(zoneFee("local", on, "2026-12-11")).toBe(1000);
    expect(zoneFee("area", on, "2026-11-30")).toBe(1500);
    // the delivery date decides the promo; one delivery charge per booking: the first day's date (flat delivery, Nov 27)
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toContain("bookingFlatDelivery(lines, q.kind ?? \"outside\", s, eventDate)");
    // Payments decisions Y1-Y4 (Dec 3, 2026): the phone checkout uses the same booking delivery step, by the first day's date
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("bookingDeliveryCents(ds.flatMap((o) => o.items.map((i) => ({ productId: i.productId, qty: i.qty, day: o.order.id }))), quote, settings, ds[0].order.eventDate");
  });
});

describe("item added: book another day", () => {
  it("the line is there, after keep shopping", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.another_day.text).toBe("To book another day, press 2.");
    expect(PROMPTS.ocean_700.text).toBe("To add 700 balls for only {price}, press 3."); // decision 29 (Nov 29, 2026): the real price filled in
    expect(PROMPTS.skip_pound.text).toBe("To skip, press pound."); // one shared skip line (Nov 19, 2026)
  });
});

describe("catalog photos and Garbage", () => {
  it("a photo upload is kept in R2 and shown on the website through a public catalog route", async () => {
    const fd = new FormData();
    fd.set("kind", "product");
    fd.set("id", String(productId));
    fd.set("photo", new File([jpeg], "hop.jpg", { type: "image/jpeg" }));
    expect(await uploadCatalogPhotoAction(fd)).toEqual({ ok: true, message: "Photo saved." });
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId));
    expect(p.imageUrl).toMatch(/^\/api\/catalog-photo\/catalog\/products\/\d+-[0-9a-f-]+\.jpg$/);
    const key = p.imageUrl!.replace("/api/catalog-photo/", "").split("/");
    const r = await catalogPhoto(new Request("https://x"), { params: Promise.resolve({ key }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    // only catalog pictures: never a delivery photo or a text file
    expect((await catalogPhoto(new Request("https://x"), { params: Promise.resolve({ key: ["orders", "1", "delivery", "a.jpg"] }) })).status).toBe(404);
    const bad = new FormData();
    bad.set("kind", "product");
    bad.set("id", String(productId));
    bad.set("photo", new File([new TextEncoder().encode("%PDF-1.7")], "x.pdf"));
    expect((await uploadCatalogPhotoAction(bad)).ok).toBe(false);
  });
  it("deep check B6, B7: a refused text picture is never stored; storage not reachable is a 404, not a 500", async () => {
    const before = h.stored.size;
    const fd = new FormData();
    fd.set("kind", "text");
    fd.set("id", "3");
    fd.set("photo", new File([jpeg], "x.jpg", { type: "image/jpeg" }));
    expect(await uploadCatalogPhotoAction(fd)).toEqual({ ok: false, message: "Choose picture 1 or picture 2." });
    expect(h.stored.size).toBe(before);
    // deep check 06:00 M69 (B6 leftover): a photo for an item that doesn't exist is never stored
    const ghost = new FormData();
    ghost.set("kind", "product");
    ghost.set("id", "987654");
    ghost.set("photo", new File([jpeg], "x.jpg", { type: "image/jpeg" }));
    expect((await uploadCatalogPhotoAction(ghost)).ok).toBe(false);
    expect(h.stored.size).toBe(before);
    h.r2Down = true;
    try {
      const r = await catalogPhoto(new Request("https://x"), { params: Promise.resolve({ key: ["catalog", "products", "1-a.jpg"] }) });
      expect(r.status).toBe(404);
    } finally {
      h.r2Down = false;
    }
  });
  it("Garbage takes the item off everything; Restore brings it back", async () => {
    const fd = new FormData();
    fd.set("id", String(productId));
    await expect(trashProductAction(fd)).rejects.toThrow(/REDIRECT/);
    let [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId));
    expect(p.trashedAt).not.toBeNull();
    expect(p.active).toBe(false);
    fd.set("restore", "1");
    await expect(trashProductAction(fd)).rejects.toThrow(/REDIRECT/);
    [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId));
    expect(p.trashedAt).toBeNull();
    expect(p.active).toBe(true);
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain("data-garbage");
    expect(page).toContain("Put in Garbage");
  });
  it("catalog PDF and text pictures are on their own page (Catalog email & text); Catalog keeps categories and items", () => {
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side).toContain('"/admin/catalog-send", FileText, "Catalog email & text", O]');
    const send = readFileSync("src/app/admin/(app)/catalog-send/page.tsx", "utf8");
    expect(send).toContain("await requireOwner()");
    expect(send).toContain("<CatalogPdf");
    expect(send).toContain("data-catalog-text-pictures");
    const cat = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(cat).not.toContain("<CatalogPdf");
    expect(cat).not.toContain("data-catalog-text-pictures");
  });
  it("Offers is its own Owner page in the side menu, under Catalog", () => {
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side.indexOf('"/admin/offers", Percent, "Offers", O]')).toBeGreaterThan(side.indexOf('"/admin/catalog", Package, "Catalog", O]'));
    const page = readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8");
    expect(page).toContain("await requireOwner()");
    expect(page).toContain("data-offers");
    expect(readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8")).not.toContain("data-offers");
    expect(readFileSync("src/app/admin/(app)/offers/actions.ts", "utf8")).toContain("settings.offers_updated");
  });
  it("a mini garbage can next to Active in every item's edit form, asking first", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    const form = page.slice(page.indexOf("function ProductForm"), page.indexOf("export default async function CatalogPage"));
    expect(form).toContain("formAction={trashProductAction}");
    expect(form).toContain("data-trash-in-form");
    expect(form).toContain("Put \"${p.name}\" in Garbage?");
    expect(form.indexOf("Active</label>")).toBeLessThan(form.indexOf("<Trash2"));
    const btn = readFileSync("src/components/ConfirmSubmit.tsx", "utf8");
    expect(btn).toContain("window.confirm(message)");
    expect(btn).toContain("formAction={formAction}");
  });
});

describe("catalog by text: two messages", () => {
  it("no catalog-by-text photos: the photo of each item in Catalog, in order, after the first text (Abraham, Nov 18, 2026)", async () => {
    const msgs = await catalogTextMessages("Words");
    expect(msgs[0]).toEqual({ body: "Words", mediaUrls: [] });
    expect(msgs.slice(1).every((m) => m.body === "" && /\/api\/catalog-photo\/catalog\/products\//.test(m.mediaUrls[0]))).toBe(true);
    expect(msgs.length).toBeGreaterThan(1);
  });
  it("the first text alone (catalog name filled in), then picture 1, then picture 2, each its own message", async () => {
    const one = new FormData();
    one.set("kind", "text");
    one.set("id", "1");
    one.set("photo", new File([jpeg], "p1.jpg"));
    expect((await uploadCatalogPhotoAction(one)).ok).toBe(true);
    const two = new FormData();
    two.set("kind", "text");
    two.set("id", "2");
    two.set("photo", new File([jpeg], "p2.jpg"));
    expect((await uploadCatalogPhotoAction(two)).ok).toBe(true);
    await saveSetting("catalogName", "Chanukah Catalog 2026");
    const msgs = await catalogTextMessages("Hup Up Attractions: Here is our {Catalog Name}! You can call us anytime to book with our automated system at (845) 777-7585 Ext. 1.");
    expect(msgs).toHaveLength(3);
    expect(msgs[0]).toEqual({ body: "Hup Up Attractions: Here is our Chanukah Catalog 2026! You can call us anytime to book with our automated system at (845) 777-7585 Ext. 1.", mediaUrls: [] });
    expect(msgs[1].mediaUrls[0]).toMatch(/^https:\/\/hupup\.example\/api\/catalog-photo\/catalog\/text\/1-/);
    expect(msgs[2].mediaUrls[0]).toMatch(/\/catalog\/text\/2-/);
    await saveSetting("catalogTextPicture2", "");
    expect(await catalogTextMessages("W")).toHaveLength(2);
    await saveSetting("catalogName", "");
  });
});

describe("item dimensions (Abraham, Nov 17, 2026)", () => {
  it("each catalog item has a Dimensions field in Admin, saved with the item", async () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain('name="dimensions"');
    expect(readFileSync("src/app/admin/(app)/catalog/actions.ts", "utf8")).toContain('dimensions: s(fd, "dimensions")');
    await db.update(schema.products).set({ dimensions: "15 by 15 feet" }).where(eq(schema.products.id, productId));
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId));
    expect(p.dimensions).toBe("15 by 15 feet");
  });
});

describe("catalog by text: photos, each with its own text, in order (Abraham, Nov 17, 2026, item 14)", () => {
  it("each photo in its own message with its own text; only saved catalog photos; the words alone without photos", async () => {
    await saveSetting(
      "catalogTextItems",
      JSON.stringify([
        { photo: "/api/catalog-photo/catalog/text/aaa.jpg", text: "Jumping balloons" },
        { photo: "/api/catalog-photo/catalog/text/bbb.png", text: "Laser tag" },
        { photo: "https://evil.example/x.jpg", text: "not ours" },
      ]),
    );
    const msgs = await catalogTextMessages("Hup Up Attractions: Here is our catalog");
    expect(msgs).toEqual([
      { body: "Hup Up Attractions: Here is our catalog", mediaUrls: [] },
      { body: "Jumping balloons", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/text/aaa.jpg"] },
      { body: "Laser tag", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/text/bbb.png"] },
    ]);
    await saveSetting("catalogTextItems", "");
    expect((await catalogTextMessages("W"))[0].body).toBe("W");
  });
});
