import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { key8RingList } from "../scripts/key8-ring-list";

/* The key 8 live ring-list check script (Dec 4, 2026): read-only, the same list the phone rings, last four digits only. */
describe("key 8 ring-list check script", () => {
  it("prints key 8's phones in order with only their last four digits", async () => {
    await saveSetting("ringTargets8" as never, "Ann | +18455550111 | 20\nBen | +18455550122 | 20" as never);
    const r = await key8RingList();
    expect(r.targets.join("\n")).toContain("•••0111");
    expect(r.targets.join("\n")).not.toContain("8455550111");
    expect(r.targets[0]).toMatch(/^1\. /);
  });
});
