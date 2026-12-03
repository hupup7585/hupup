import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { BG_REMOVE_URL, bgRemoveReady, removeBackground } from "@/lib/photo-bg-remove";

/* Coverage A219 (Appendix A p31): photo background removal, a money item built ready behind a switch, Off; nothing bought. */
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const reply = (body: Uint8Array, status = 200) => (async () => new Response(new Uint8Array(body), { status })) as unknown as typeof fetch;

describe("A219 photo background removal (remove.bg, paid)", () => {
  it("Off by default; the cost is in the label; the key is never an Admin setting", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).catalogPhotoBgRemoveOn).toBe(false);
    expect(configDef("catalogPhotoBgRemoveOn")?.label).toMatch(/paid service.*\$9 a month/);
    expect(Object.keys(SETTING_DEFAULTS).some((k) => /removebg|bgkey/i.test(k))).toBe(false);
    expect(bgRemoveReady({ catalogPhotoBgRemoveOn: false }, { REMOVE_BG_API_KEY: "k" })).toBe(false);
    expect(bgRemoveReady({ catalogPhotoBgRemoveOn: true }, {})).toBe(false);
    expect(bgRemoveReady({ catalogPhotoBgRemoveOn: true }, { REMOVE_BG_API_KEY: "k" })).toBe(true);
  });
  it("sends the photo with the key and keeps the PNG it returns", async () => {
    let seen: { url: string; key: string | null } | null = null;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, key: new Headers(init.headers).get("x-api-key") };
      return new Response(new Uint8Array(PNG));
    }) as unknown as typeof fetch;
    expect(await removeBackground(JPG, "image/jpeg", { env: { REMOVE_BG_API_KEY: "k1" }, fetcher: f })).toEqual({ data: PNG, type: "image/png" });
    expect(seen).toEqual({ url: BG_REMOVE_URL, key: "k1" });
  });
  it("no key, a refusal, a non-PNG answer, too big, or a failure: null (the original is kept)", async () => {
    expect(await removeBackground(JPG, "image/jpeg", { env: {}, fetcher: reply(PNG) })).toBeNull();
    expect(await removeBackground(JPG, "image/jpeg", { env: { REMOVE_BG_API_KEY: "k" }, fetcher: reply(PNG, 402) })).toBeNull();
    expect(await removeBackground(JPG, "image/jpeg", { env: { REMOVE_BG_API_KEY: "k" }, fetcher: reply(JPG) })).toBeNull();
    expect(await removeBackground(JPG, "image/jpeg", { env: { REMOVE_BG_API_KEY: "k" }, fetcher: reply(PNG), maxBytes: 4 })).toBeNull();
    expect(await removeBackground(JPG, "image/jpeg", { env: { REMOVE_BG_API_KEY: "k" }, fetcher: (async () => { throw new Error("down"); }) as unknown as typeof fetch })).toBeNull();
  });
  it("the Catalog upload uses it only for items and categories, and says when the original was kept", () => {
    const a = readFileSync("src/app/admin/(app)/catalog/actions.ts", "utf8");
    expect(a).toContain("bg.bgRemoveReady(");
    expect(a).toContain('if (kind !== "text")');
    expect(a).toContain("The background could not be removed, so the photo was kept as it was.");
  });
});
