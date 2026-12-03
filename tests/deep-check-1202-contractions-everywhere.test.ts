import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026:
   21: the contraction check runs on every Admin field the phone speaks (category spoken names, item names and spoken
       descriptions, holiday day names), with the screens page's "Approved exception" tick and Activity line.
   22: Admin allowLetsInPrompts (default on, today): off refuses "Let's" like any contraction. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const redirects: string[] = [];
vi.mock("next/navigation", () => ({ redirect: (u: string) => { redirects.push(decodeURIComponent(u)); throw new Error("NEXT_REDIRECT"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveCategoryAction, saveProductAction } from "@/app/admin/(app)/catalog/actions";
import { saveHolidayRowsAction } from "@/app/admin/(app)/holidays/actions";
import { hasContraction, spokenContraction } from "@/lib/no-contractions";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const cat = (spokenName: string, tick = false) => {
  const f = new FormData();
  f.set("name", spokenName);
  f.set("spokenName", spokenName);
  if (tick) f.set("allowContraction", "on");
  return saveCategoryAction(f).catch(() => redirects.at(-1)!);
};

describe("item 21: contractions in every spoken Admin field", () => {
  it("a category spoken name: a possessive passes, a contraction is refused", async () => {
    expect(await cat("Kids' Fun")).toMatch(/\?ok=/);
    expect(await cat("Don't Miss")).toMatch(/error=Not saved\. No contractions/);
  });
  it("the approved exception tick saves it and writes the Activity line", async () => {
    expect(await cat("Don't Miss", true)).toMatch(/\?ok=/);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "phone.spoken_words_contraction_allowed"));
    expect(log.length).toBe(1);
  });
  it("an item name or its spoken description", async () => {
    const [c] = await db.select().from(schema.categories).limit(1);
    const f = new FormData();
    f.set("name", "Soft Hop");
    f.set("price", "100");
    f.set("quantity", "2");
    f.set("categoryId", String(c.id));
    f.set("spokenDescription", "It's a soft bounce house.");
    await saveProductAction(f).catch(() => undefined);
    expect(redirects.at(-1)).toMatch(/error=Not saved\. No contractions/);
  });
  it("a holiday day name", async () => {
    const r = await saveHolidayRowsAction([{ date: "2026-12-24", choice: "default", hours: "", note: "", name: "We're Closed Day", lines: [] }] as never);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/No contractions/);
    expect((await saveHolidayRowsAction([{ date: "2026-12-24", choice: "default", hours: "", note: "", name: "We're Closed Day", lines: [] }] as never, true)).ok).toBe(true);
  });
});

describe("item 22: Let's", () => {
  it("default on (today): allowed", async () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).allowLetsInPrompts).toBe(true);
    expect(hasContraction("Let's go")).toBe(false);
    expect(await spokenContraction("Let's go")).toBe(false);
  });
  it("off: refused, everywhere the phone words are saved", async () => {
    await saveSetting("allowLetsInPrompts", false);
    expect(await spokenContraction("Let's go")).toBe(true);
    expect(await spokenContraction("Let us go")).toBe(false);
    expect(await cat("Let's Party")).toMatch(/error=Not saved/);
    await saveSetting("allowLetsInPrompts", true);
  });
});
