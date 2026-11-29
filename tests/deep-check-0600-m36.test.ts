import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { nyStamp } from "@/lib/reports";

/* Deep check 0600 M36: dates in New York time (they showed tomorrow after 7-8 PM Eastern). */
describe("M36: New York dates", () => {
  it("Payments 'Last updated' in New York time", () => {
    expect(nyStamp("2026-11-30 02:05:00.123+00")).toBe("2026-11-29 21:05");
    expect(nyStamp(new Date("2026-07-01T01:30:00Z"))).toBe("2026-06-30 21:30");
    expect(nyStamp(null)).toBe("");
  });
  it("Stripe tab ranges, export and download file names use New York days", () => {
    expect(readFileSync("src/lib/stripe-ops.ts", "utf8")).toContain("AT TIME ZONE 'America/New_York'");
    for (const f of ["src/app/api/admin/export/[report]/route.ts", "src/app/api/admin/directory/export/route.ts"]) expect(readFileSync(f, "utf8")).toContain("todayISO()");
    expect(readFileSync("src/app/api/admin/voicemail/[id]/audio/route.ts", "utf8")).toContain('timeZone: "America/New_York"');
  });
});

import { vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

describe("M36: the Stripe tab's days are New York days", () => {
  it("a payout at 9 PM Eastern on Nov 29 is in Nov 29, not Nov 30", async () => {
    const { db, schema } = await import("@/lib/db");
    const { stripeBooks } = await import("@/lib/stripe-ops");
    await db.insert(schema.stripePayouts).values({ id: "po_ny", amountCents: 1000, status: "paid", arrivalDate: new Date("2026-11-30T02:00:00Z"), createdAt: new Date("2026-11-30T02:00:00Z") } as never);
    expect((await stripeBooks("2026-11-29", "2026-11-29")).payouts.map((p) => p.id)).toEqual(["po_ny"]);
    expect((await stripeBooks("2026-11-30", "2026-11-30")).payouts).toHaveLength(0);
  });
});
