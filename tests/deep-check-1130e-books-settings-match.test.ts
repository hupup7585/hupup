import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A32: Books settings with a wrong opening balance saved the Sola rate anyway while saying
   "Nothing was saved"; Match on a statement line already matched (or added to the books) overwrote its link. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, clearSettingsCache } from "@/lib/settings";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const act = (p: Promise<unknown>) => p.catch((e: { url?: string }) => decodeURIComponent(String(e.url)));

describe("A32", () => {
  it("a wrong opening balance saves nothing", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    const before = String((await getSettings()).solaFeePercent);
    const msg = await act(A.saveBookSettingsAction(form({ solaFeePercent: "3.5", solaFeeFixed: "0.30", bookReminderDays: "7", openingCash: "abc", openingDate: "" })));
    expect(msg).toMatch(/opening cash balance/);
    clearSettingsCache?.();
    expect(String((await getSettings()).solaFeePercent)).toBe(before);
  });
  it("a statement line already matched is not matched again", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    const [l] = await db.insert(schema.bookBankLines).values({ lineDate: "2027-02-01", description: "DEPOSIT", amountCents: 10000, status: "matched", matchedEntryIds: [41], matchNote: "Added to the books as number 41" } as never).returning();
    const msg = await act(A.matchLineAction(form({ id: String(l.id), entryIds: "99" })));
    expect(msg).toMatch(/already matched/);
    const [after] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, l.id));
    expect(after.matchedEntryIds).toEqual([41]);
  });
});
