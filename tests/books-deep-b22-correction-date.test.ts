import { describe, expect, it, vi } from "vitest";

/* Books deep check B-22 (Dec 3, 2026): "Corrections May Use the Original Date" (Off to start). Off: a correction is
   dated today whatever is asked. On: the original date when its month is open; a locked month is refused. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { todayISO } from "@/lib/dates";
import { saveSetting } from "@/lib/settings";

const fix = async (id: number, when: string) => {
  const { reverseEntryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
  const f = new FormData();
  f.set("id", String(id));
  f.set("reason", "wrong amount");
  f.set("when", when);
  try {
    await reverseEntryAction(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};
const correctionOf = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.correctsId, id)))[0];

describe("the date of a correction", () => {
  it("Off (today): dated today even when the original date is asked", async () => {
    const e = await B.addEntry({ entryDate: "2026-11-10", kind: "income", amountCents: 10_813, taxCents: 813, method: "cash" }, null);
    expect(await fix(e.id, "original")).toContain("Correction number");
    expect((await correctionOf(e.id)).entryDate).toBe(todayISO());
  });

  it("On: the original date in an open month; a locked month is refused with the lock message", async () => {
    await saveSetting("booksCorrectionDate", "choose");
    const e = await B.addEntry({ entryDate: "2026-11-12", kind: "income", amountCents: 5000, method: "cash" }, null);
    expect(await fix(e.id, "original")).toContain("Correction number");
    expect((await correctionOf(e.id)).entryDate).toBe("2026-11-12");
    const t = await B.addEntry({ entryDate: "2026-10-05", kind: "income", amountCents: 7000, method: "cash" }, null);
    expect(await fix(t.id, "today")).toContain("Correction number");
    expect((await correctionOf(t.id)).entryDate).toBe(todayISO());
    const l = await B.addEntry({ entryDate: "2026-09-05", kind: "income", amountCents: 7000, method: "cash" }, null);
    await db.insert(schema.bookLocks).values({ month: "2026-09" } as never);
    expect(await fix(l.id, "original")).toMatch(/locked/i);
    expect(await correctionOf(l.id)).toBeUndefined();
  });

  it("each date says whose sales tax it changes", () => {
    expect(B.taxPeriodOf("2026-11-12")).toBe("Sep - Nov 2026");
    expect(B.taxPeriodOf("2027-01-04")).toBe("Dec 2026 - Feb 2027");
    expect(B.taxPeriodOf("2026-12-03")).toBe("Dec 2026 - Feb 2027");
    expect(B.taxPeriodOf("2027-01-04", "annual")).toBe("Mar 2026 - Feb 2027");
  });
});
