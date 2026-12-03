import { describe, expect, it, vi } from "vitest";

/* Deep check W-14 (Dec 2, 2026): a business-wide daily cap on texts the website can trigger; 0 = none (today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent = vi.hoisted(() => ({ alerts: 0 }));
vi.mock("@/lib/ops-alerts", () => ({ alertOwner: async () => { sent.alerts++; return true; } }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { websiteTextCapReached } from "@/lib/website-text-cap";

describe("website daily text limit", () => {
  it("0 (default) never stops anything", async () => {
    for (let i = 0; i < 30; i++) await db.insert(schema.auditLog).values({ action: "sms.web_signup_code", entityType: "phone", entityId: `+1845555${String(i).padStart(4, "0")}` });
    expect(await websiteTextCapReached()).toBe(false);
    expect(sent.alerts).toBe(0);
  });
  it("at the limit: stopped, and the Owner is alerted once that day", async () => {
    await saveSetting("siteTextsPerDayMax" as never, "30" as never);
    expect(await websiteTextCapReached()).toBe(true);
    expect(await websiteTextCapReached()).toBe(true);
    expect(sent.alerts).toBe(1);
    await saveSetting("siteTextsPerDayMax" as never, "50" as never);
    expect(await websiteTextCapReached()).toBe(false);
  });
  it("older than 24 hours does not count", async () => {
    await saveSetting("siteTextsPerDayMax" as never, "30" as never);
    expect(await websiteTextCapReached(new Date(Date.now() + 25 * 3600 * 1000))).toBe(false);
  });
  it("the sign-up and catalog forms check it", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/text-alerts/actions.ts", "utf8")).toContain("websiteTextCapReached()");
    expect(readFileSync("src/app/catalog-actions.ts", "utf8")).toContain("websiteTextCapReached()");
  });
});
