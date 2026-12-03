import { describe, expect, it, vi } from "vitest";

/* Deep check AD-12 (Abraham, Dec 2, 2026, 8:40 PM ET): a website order's hold, if a website checkout is built. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { saveSetting, websiteHoldMinutes } from "@/lib/settings";

describe("AD-12: website order hold", () => {
  it("phone (default) = the phone link hold; admin = New Booking's; own = its minutes", async () => {
    expect(await websiteHoldMinutes()).toBe(10);
    await saveSetting("phoneLinkHoldMinutes" as never, "12" as never);
    expect(await websiteHoldMinutes()).toBe(12);
    await saveSetting("websiteHoldFrom" as never, "admin" as never);
    expect(await websiteHoldMinutes()).toBe(25);
    await saveSetting("websiteHoldFrom" as never, "own" as never);
    await saveSetting("websiteHoldMinutes" as never, "40" as never);
    expect(await websiteHoldMinutes()).toBe(40);
    await saveSetting("websiteHoldMinutes" as never, "1" as never);
    expect(await websiteHoldMinutes()).toBe(12); // out of range: the phone hold
  });
});
