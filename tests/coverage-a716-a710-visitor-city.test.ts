import { describe, expect, it, vi } from "vitest";

/* Coverage A716 (visitor's town) and A710 (out-of-area guidance), Appendix A p47, as a switch (Off = today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { DRAFT_CITY_WORDS, checkCityWords, cityLine, visitorCityWords } from "@/lib/site-visitor-city";
import { GET } from "@/app/api/visitor-city/route";

const towns = ["Kiryas Joel", "Monroe and Chester", "Harriman"];

describe("A716 / A710 visitor's town line", () => {
  it("Off by default; words are customer wording (draft, live site needs the Owner's)", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteVisitorCityOn, d.siteVisitorCityWords]).toEqual([false, ""]);
    expect(configDef("siteVisitorCityWords")?.wording).toBe(true);
    expect(visitorCityWords({}, {})).toBeNull();
    expect(visitorCityWords({ siteVisitorCityOn: true }, { VERCEL_ENV: "preview" })).toEqual(DRAFT_CITY_WORDS);
    expect(visitorCityWords({ siteVisitorCityOn: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(checkCityWords("inArea: We come to you")).toMatch(/\{town\}/);
    expect(checkCityWords("inArea: We deliver to {town}.\noutArea: We deliver nearby.")).toBeNull();
  });
  it("a served town is named; another town gets the guidance; Middletown and unknown get nothing", () => {
    expect(cityLine("Monroe", towns, DRAFT_CITY_WORDS)).toBe("Good news: we deliver to Monroe.");
    expect(cityLine("kiryas joel", towns, DRAFT_CITY_WORDS)).toBe("Good news: we deliver to Kiryas Joel.");
    expect(cityLine("Brooklyn", towns, DRAFT_CITY_WORDS)).toBe(DRAFT_CITY_WORDS.outArea);
    expect(cityLine("Middletown", towns, DRAFT_CITY_WORDS)).toBeNull();
    expect(cityLine("", towns, DRAFT_CITY_WORDS)).toBeNull();
    expect(cityLine("Monroe", towns, null)).toBeNull();
  });
  it("the address: Off = 404; on = one line from the town header; nothing saved", async () => {
    const ask = (city?: string) => GET(new Request("https://x.test/api/visitor-city", { headers: city ? { "x-vercel-ip-city": city } : {} }));
    expect((await ask("Monroe")).status).toBe(404);
    const env = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    await saveSetting("siteVisitorCityOn" as never, true as never);
    const r = await ask("Los%20Angeles");
    expect(r.status).toBe(200);
    expect((await r.json()).line).toBe(DRAFT_CITY_WORDS.outArea);
    expect((await (await ask()).json()).line).toBeNull();
    process.env.VERCEL_ENV = env;
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("visitorCityWords(settings as unknown as Record<string, unknown>) && <VisitorCityLine />"); // audit Dec 4: no request unless the line can show
  });
});
