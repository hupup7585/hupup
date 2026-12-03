import { describe, expect, it, vi } from "vitest";

/* Q19 (built behind a Books Options choice; today stays): who may change the Sola rate and reminders. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "secretary", name: "Office", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));
// a Secretary allowed to add and correct Books entries (Staff > Roles)
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => me, canWriteBooks: async () => true }));

import { getSettings, saveSetting } from "@/lib/settings";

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
const values = { solaFeePercent: "3.1", solaFeeFixed: "0.30", bookReminderDays: "5", invoiceTermsDays: "", openingCash: "0", openingDate: "" };

describe("Q19: who may change Sola Rate and Reminders", () => {
  it("empty (today): the Secretary can save", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    await said(A.saveBookSettingsAction(form(values)));
    expect(String((await getSettings()).solaFeePercent)).toBe("3.1");
  });
  it("Owner only: the Secretary is refused and nothing changes; the Owner can save", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    await saveSetting("booksSettingsWho", "owner");
    expect(await said(A.saveBookSettingsAction(form({ ...values, solaFeePercent: "4.5" })))).toMatch(/Only the Owner/);
    expect(String((await getSettings()).solaFeePercent)).toBe("3.1");
    me.role = "owner";
    await said(A.saveBookSettingsAction(form({ ...values, solaFeePercent: "4.5" })));
    expect(String((await getSettings()).solaFeePercent)).toBe("4.5");
  });
});
