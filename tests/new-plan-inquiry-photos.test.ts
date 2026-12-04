import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan, future phase (D1 #320: customer file upload), as a switch (Abraham, Dec 3, 2026, 1:39 PM). Off = the
   contact form takes no files (today). Photos go to the free photo storage under its 9 GB stop; staff only. */
const h = vi.hoisted(() => ({ put: [] as string[], used: 0, fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.91" }) }));
vi.mock("@/lib/r2", async (orig) => {
  const real = await orig<typeof import("@/lib/r2")>();
  return {
    ...real,
    r2Ready: () => true,
    r2Used: async () => h.used,
    r2Put: async (key: string) => {
      if (h.fail) throw new Error("storage down");
      h.put.push(key);
    },
  };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { sendContactInquiry } from "@/app/contact/actions";
import { DRAFT_PHOTO_WORDS, MAX_PHOTO_BYTES_TOTAL, PHOTO_KEY, checkPhotoWords, checkPhotos, inquiryPhotos, photoKeysIn, photoType } from "@/lib/inquiry-photos";
import { saveInquiryPhotos } from "@/lib/inquiry-photos-save";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const TXT = new TextEncoder().encode("hello, this is not a photo");
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  h.put = [];
  h.used = 0;
  h.fail = false;
});
const form = (phone: string, files: [Uint8Array, string][] = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: "A", phone, interest: "Bounce house" })) f.set(k, v);
  for (const [d, n] of files) f.append("xPhotos", new File([d as Uint8Array<ArrayBuffer>], n));
  return f;
};
const last = async () => (await db.select().from(schema.websiteInquiries).orderBy(schema.websiteInquiries.id)).at(-1)!;

describe("contact form photos", () => {
  it("Off by default; live site only with every word the Owner's and the photo storage set up", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteInquiryPhotosOn, d.siteInquiryPhotoWords]).toEqual([false, ""]);
    expect(inquiryPhotos({}, {})).toBeNull();
    expect(inquiryPhotos({ siteInquiryPhotosOn: true }, { VERCEL_ENV: "preview" })).toEqual(DRAFT_PHOTO_WORDS);
    const all = Object.entries(DRAFT_PHOTO_WORDS).map(([k, v]) => `${k}: ${v}`).join("\n");
    const prod = { VERCEL_ENV: "production" };
    expect(inquiryPhotos({ siteInquiryPhotosOn: true, siteInquiryPhotoWords: "label: Photos" }, prod)).toBeNull();
    expect(inquiryPhotos({ siteInquiryPhotosOn: true, siteInquiryPhotoWords: all }, prod, false)).toBeNull();
    expect(inquiryPhotos({ siteInquiryPhotosOn: true, siteInquiryPhotoWords: all }, prod, true)).toEqual(DRAFT_PHOTO_WORDS);
    expect(checkPhotoWords("color: red")).toMatch(/Names/);
    expect(checkPhotoWords("label: <b>x</b>")).toMatch(/Plain words/);
  });
  it("checks the files: photos only, up to 3, 4 MB together", () => {
    expect(photoType(JPG)).toBe("jpg");
    expect(photoType(PNG)).toBe("png");
    expect(photoType(TXT)).toBeNull();
    expect(checkPhotos([{ size: 10, head: JPG }, { size: 10, head: PNG }], DRAFT_PHOTO_WORDS)).toEqual({ ok: true, types: ["jpg", "png"] });
    expect(checkPhotos([{ size: 10, head: TXT }], DRAFT_PHOTO_WORDS)).toEqual({ ok: false, error: DRAFT_PHOTO_WORDS.notPhoto });
    expect(checkPhotos(Array(4).fill({ size: 10, head: JPG }), DRAFT_PHOTO_WORDS)).toEqual({ ok: false, error: DRAFT_PHOTO_WORDS.tooBig });
    expect(checkPhotos([{ size: 5 * 1024 * 1024, head: JPG }], DRAFT_PHOTO_WORDS)).toEqual({ ok: false, error: DRAFT_PHOTO_WORDS.tooBig });
  });
  it("Off: files are ignored and nothing is stored", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteInquiryFormOn" as never, true as never);
    expect(await sendContactInquiry({}, form("8455550601", [[JPG, "a.jpg"]]))).toEqual({ done: true });
    expect(h.put).toEqual([]);
    expect((await last()).message ?? "").not.toContain("Photo:");
  });
  it("On: a refused file keeps nothing; good photos are stored after the inquiry and linked for staff", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteInquiryFormOn" as never, true as never);
    await saveSetting("siteInquiryPhotosOn" as never, true as never);
    const before = (await db.select().from(schema.websiteInquiries)).length;
    expect(await sendContactInquiry({}, form("8455550602", [[TXT, "a.txt"]]))).toEqual({ error: DRAFT_PHOTO_WORDS.notPhoto, field: "xPhotos" });
    expect((await db.select().from(schema.websiteInquiries)).length).toBe(before);
    expect(h.put).toEqual([]);
    expect(await sendContactInquiry({}, form("8455550603", [[JPG, "a.jpg"], [PNG, "b.png"]]))).toEqual({ done: true });
    const row = await last();
    expect(h.put).toHaveLength(2);
    for (const k of h.put) expect(k).toMatch(PHOTO_KEY);
    expect(h.put[0]).toContain(`inquiries/${row.id}/`);
    expect(photoKeysIn(row.message)).toEqual(h.put);
  });
  it("storage down or at the free limit: the inquiry stays, staff get a note, nothing is charged", async () => {
    const [row] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "B", phone: "8455550604", message: "Hi" }).returning();
    h.used = 9 * 1024 * 1024 * 1024;
    expect(await saveInquiryPhotos(row.id, [{ data: JPG, type: "jpg" }])).toBe(0);
    expect(h.put).toEqual([]);
    h.used = 0;
    h.fail = true;
    expect(await saveInquiryPhotos(row.id, [{ data: JPG, type: "jpg" }])).toBe(0);
    const [after] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, row.id));
    expect(after.message).toMatch(/^Hi\n\n\(The customer sent 1 photo; they could not be kept/);
  });
  it("staff only: the photo address needs a sign-in and the Website Inquiries tick; the free-limit count includes them", () => {
    const route = readFileSync("src/app/api/admin/inquiry-photo/route.ts", "utf8");
    expect(route).toContain("currentStaff()");
    expect(route).toContain('canAny(staff, ["/admin/inquiries"])');
    expect(route).toContain("PHOTO_KEY.test(key)");
    expect(PHOTO_KEY.test("orders/1/delivery/x.jpg")).toBe(false);
    expect(PHOTO_KEY.test("inquiries/1/../../x.jpg")).toBe(false);
    expect(readFileSync("src/lib/r2.ts", "utf8")).toContain("%Photo: /api/admin/inquiry-photo?k=%");
    expect(readFileSync("src/app/admin/(app)/inquiries/page.tsx", "utf8")).toContain("photoKeysIn(r.message)");
  });
});

describe("extra questions and a long message", () => {
  it("the customer is told how much room is left, instead of a refusal they cannot explain", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteInquiryFormOn" as never, true as never);
    await saveSetting("siteInquiryExtraOn" as never, true as never);
    const f = form("8455550605");
    f.set("message", "x".repeat(1990));
    f.set("xAck", "on");
    const r = await sendContactInquiry({}, f);
    expect(r.field).toBe("message");
    expect(r.error).toMatch(/^Please keep this to \d+ characters\.$/);
    const room = Number(/(\d+)/.exec(r.error!)![1]);
    f.set("message", "x".repeat(room));
    expect(await sendContactInquiry({}, f)).toEqual({ done: true });
    await saveSetting("siteInquiryExtraOn" as never, false as never);
  });
});

describe("customer photos: shrunk in the browser before sending (audit Dec 3)", () => {
  it("the form uses the shrinking field; too many or too big clears the box and shows the Owner's too-big words", () => {
    const form = readFileSync("src/app/contact/InquiryForm.tsx", "utf8");
    expect(form).toContain('<InquiryPhotoField className={box} invalid={state.field === "xPhotos"} tooBig={photos.tooBig} />');
    const f = readFileSync("src/components/site/InquiryPhotoField.tsx", "utf8");
    expect(f).toContain("MAX_PHOTOS, MAX_PHOTO_BYTES_TOTAL");
    expect(f).toMatch(/1600 \/ Math\.max/);
    expect(f).toMatch(/total > MAX_PHOTO_BYTES_TOTAL\) \{\s*input\.value = "";/);
    expect(f).toContain("{tooBig}");
    // audit Dec 4: a slow earlier pick never overwrites a newer one
    expect(f).toMatch(/const mine = \+\+pick\.current;[\s\S]*await Promise\.all\(picked\.map\(shrink\)\);\s*if \(mine !== pick\.current\) return;/);
  });
  it("the server limit leaves room for the form (photos 4 MB, body 4.5 MB)", () => {
    expect(readFileSync("next.config.ts", "utf8")).toMatch(/bodySizeLimit: "4\.5mb"/);
    expect(MAX_PHOTO_BYTES_TOTAL).toBe(4 * 1024 * 1024);
  });
});
