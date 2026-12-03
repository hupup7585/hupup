import { afterEach, describe, expect, it, vi } from "vitest";

/* OT-14: no promotional email without the mailing address (law). OT-15: Google Maps only when the Owner turns it on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { sendEmail } from "@/lib/notify";
import { lookupAddress } from "@/lib/delivery-areas";

afterEach(() => vi.unstubAllEnvs());

describe("OT-14 promotional email mailing address", () => {
  it("empty (default): a promotional email is not sent, and says why", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect(SETTING_DEFAULTS.emailMailingAddress).toBe("");
    const r = await sendEmail("sara@example.org", "Offer", "Hello", [], { promo: true, record: false } as never);
    expect(r).toMatchObject({ sent: false });
    expect(String((r as { error?: string }).error)).toMatch(/mailing address/);
  });
});

describe("OT-15 Google Maps", () => {
  it("off by default; with a key and the switch off, Google is not asked", async () => {
    expect(SETTING_DEFAULTS.geoGoogleOn).toBe(false);
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "k");
    const urls: string[] = [];
    await lookupAddress("1 Test St, Monroe, NY", (async (u: string) => (urls.push(u), new Response(JSON.stringify({ result: { addressMatches: [] } })))) as unknown as typeof fetch, { osm: false, google: false });
    expect(urls.some((u) => u.includes("googleapis"))).toBe(false);
  });
  it("the settings-driven lookups pass the switch", () => {
    expect(readFileSync("src/lib/address-checks.ts", "utf8")).toMatch(/geoGoogleOn ===? true|(?:scopedValue|settingHere)\("geoGoogleOn"[^)]*\)\) === true/);
    expect(readFileSync("src/lib/delivery-areas.ts", "utf8")).toMatch(/geoGoogleOn ===? true|(?:scopedValue|settingHere)\("geoGoogleOn"[^)]*\)\) === true/);
  });
});
