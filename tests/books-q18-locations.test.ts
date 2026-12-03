import { describe, expect, it, vi } from "vitest";

/* Q18 (built behind a Books Options list; today stays): reports by location. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { reverseEntry } from "@/lib/books";
import { byLocation, locationFromForm } from "@/lib/books-locations";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};
const add = async (o: Record<string, string>) => said((await import("@/app/admin/(app)/bookkeeping/actions")).addEntryAction(form({ tab: "income", date: "2026-11-10", method: "cash", ...o })));

describe("Q18: by location", () => {
  it("empty (today): no location asked, no report, entries saved without one", async () => {
    expect(await byLocation("2026-11-01", "2026-11-30")).toBeNull();
    expect(await locationFromForm("")).toBeNull();
    await add({ kind: "income", amount: "100.00", party: "Cohen" });
    expect((await db.select().from(schema.bookEntries))[0].location).toBeNull();
  });

  it("listed: each entry keeps its location; a correction keeps it; not on the list is refused; report per location with the combined total", async () => {
    await saveSetting("booksLocations", "Monroe\nSecond storage");
    await add({ kind: "income", amount: "200.00", party: "Weiss", location: "monroe" });
    await add({ kind: "expense", category: "Fuel", amount: "50.00", party: "Shell", location: "Second storage", tab: "expenses" });
    expect(await add({ kind: "income", amount: "1.00", party: "X", location: "Brooklyn" })).toMatch(/Choose a location from the list/);
    const rows = await db.select().from(schema.bookEntries);
    expect(rows.find((r) => r.party === "Weiss")!.location).toBe("Monroe");
    const fix = await reverseEntry(rows.find((r) => r.party === "Shell")!.id, "typo", null, "2026-11-11");
    expect(fix.location).toBe("Second storage");
    expect(await byLocation("2026-11-01", "2026-11-30")).toEqual([
      { location: "Monroe", inCents: 20000, outCents: 0 },
      { location: "Second storage", inCents: 0, outCents: 0 },
      { location: "Not Chosen", inCents: 10000, outCents: 0 },
      { location: "Combined", inCents: 30000, outCents: 0 },
    ]);
  });
});
