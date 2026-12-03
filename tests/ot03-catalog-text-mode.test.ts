import { beforeAll, describe, expect, it, vi } from "vitest";

/* OT-03 (deep check, Dec 3, 2026): how the catalog goes out by text (catalogTextMode): series = today, one_message,
   first_two. No new words: only the existing first text and picture words are used. */
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Size: async (k: string) => (k.endsWith("p3.jpg") ? 4_000_000 : 1_000_000) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { catalogTextMessages } from "@/lib/catalog-send";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const items = [1, 2, 3].map((i) => ({ photo: `/api/catalog-photo/catalog/text/p${i}.jpg`, text: `Picture ${i}` }));
const mode = async (m: string) => (await saveSetting("catalogTextMode", m), clearSettingsCache());

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("catalogTextItems", JSON.stringify(items));
  clearSettingsCache();
});

describe("catalog text mode", () => {
  it("series (default) = today: first text alone, then every picture with its words", async () => {
    expect(SETTING_DEFAULTS.catalogTextMode).toBe("series");
    const m = await catalogTextMessages("Here is our catalog");
    expect(m).toHaveLength(4);
    expect(m[0]).toEqual({ body: "Here is our catalog", mediaUrls: [] });
    expect(m[3]).toEqual({ body: "Picture 3", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/text/p3.jpg"] });
  });
  it("one_message: the first text with the pictures that fit in 5 MB; the rest follow one by one", async () => {
    await mode("one_message");
    const m = await catalogTextMessages("Here is our catalog");
    expect(m).toHaveLength(2);
    expect(m[0].body).toBe("Here is our catalog");
    expect(m[0].mediaUrls).toHaveLength(2);
    expect(m[1]).toEqual({ body: "Picture 3", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/text/p3.jpg"] });
  });
  it("first_two: the first text, then only 2 pictures", async () => {
    await mode("first_two");
    const m = await catalogTextMessages("Here is our catalog");
    expect(m.map((x) => x.body)).toEqual(["Here is our catalog", "Picture 1", "Picture 2"]);
    await mode("series");
  });
  it("only the three choices are accepted", () => {
    expect(validateConfig(configDef("catalogTextMode")!, "first_two").ok).toBe(true);
    expect(validateConfig(configDef("catalogTextMode")!, "all").ok).toBe(false);
  });
});
