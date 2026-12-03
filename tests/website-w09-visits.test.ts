import { describe, expect, it, vi } from "vitest";

/* Deep check W-09 (Dec 2, 2026): cookie-free daily totals; Off by default; previews never counted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { countVisit, visitTotals } from "@/lib/site-visits";
import { saveSetting } from "@/lib/settings";
import { POST } from "@/app/api/visit/route";

const beacon = (k: string) => POST(new Request("http://x/api/visit", { method: "POST", body: JSON.stringify({ k }), headers: { "content-type": "application/json" } }));

describe("W-09: website visit numbers", () => {
  it("Off (default): nothing is counted", async () => {
    expect(await countVisit("view", { live: true })).toBe(false);
    expect((await visitTotals(7)).view).toBe(0);
  });
  it("On: counts per kind and day; previews are not counted; unknown kinds ignored", async () => {
    await saveSetting("siteVisitsOn" as never, true as never);
    expect(await countVisit("view", { live: false })).toBe(false); // a preview
    await countVisit("view", { live: true });
    await countVisit("view", { live: true });
    await countVisit("call", { live: true });
    expect(await countVisit("hack", { live: true })).toBe(false);
    expect(await visitTotals(7)).toEqual({ view: 2, call: 1, text: 0, signup: 0 });
    await saveSetting("siteVisitsOn" as never, false as never);
  });
  it("the beacon sets no cookie and cannot count sign-ups", async () => {
    const r = await beacon("signup");
    expect(r.status).toBe(204);
    expect(r.headers.get("set-cookie")).toBeNull();
    const src = readFileSync("src/components/site/VisitBeacon.tsx", "utf8");
    expect(src).not.toMatch(/document\.cookie|localStorage|sessionStorage/);
    expect(src).toContain('/^\\/(admin|pay|paid|invoice|unsubscribe)(\\/|$)/');
  });
});
