import { describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): Upload Photo keeps the picture's details for the media library (P1-16); Remove keeps the
   stored file and the details, and the library shows it as Archived. */
const h = vi.hoisted(() => ({ stored: new Map<string, Uint8Array>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ role: "owner", userId: null }) }));
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Put: async (key: string, data: Uint8Array) => void h.stored.set(key, data) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { getBaseSettings, saveSetting } from "@/lib/settings";
import { removePhotoAction, uploadPhotoAction } from "@/app/admin/(app)/website/logo-actions";
import { mediaLibrary } from "@/lib/media-library";

const png = (w: number, hh: number) => {
  const d = new Uint8Array(64);
  d.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(d.buffer).setUint32(16, w);
  new DataView(d.buffer).setUint32(20, hh);
  return d;
};
const run = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};

describe("Upload Photo and the media library", () => {
  it("upload keeps type, size, width and height, date and title; remove archives, never deletes", async () => {
    const f = new FormData();
    f.set("alt", "A castle bounce house");
    f.set("title", "Castle");
    f.set("photo", new File([png(1200, 800)], "c.png", { type: "image/png" }));
    expect(await run(() => uploadPhotoAction(f))).toMatch(/REDIRECT .*logoOk/);
    expect(h.stored.size).toBe(1);
    await saveSetting("siteMediaLibraryOn" as never, true as never);
    const s = (await getBaseSettings()) as Record<string, unknown>;
    const [m] = mediaLibrary(s);
    expect(m).toMatchObject({ type: "image/png", bytes: 64, width: 1200, height: 800, title: "Castle", archived: false, uses: ["home"] });
    const r = new FormData();
    r.set("url", m.url);
    expect(await run(() => removePhotoAction(r))).toMatch(/REDIRECT/);
    const after = mediaLibrary((await getBaseSettings()) as Record<string, unknown>);
    expect(after[0]).toMatchObject({ url: m.url, archived: true, uses: [] });
    expect(h.stored.size).toBe(1); // the stored file stays
  });
});
