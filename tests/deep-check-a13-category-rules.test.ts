import { describe, expect, it, vi } from "vitest";

/* Deep check A-13 (Abraham, Dec 2, 2026, 8:40 PM ET): pricing finds laser tag and paddle boats by the word in the
   category name, so renaming a category could silently turn off the laser third-set half price or the paddle boat tiers
   (and a new category with "laser" in its name got laser rules by accident). The Catalog now stops such a save and says
   what would change; a tick saves it anyway. Prices are unchanged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { categoryRuleKind } from "@/lib/orders";
import { saveCategoryAction } from "@/app/admin/(app)/catalog/actions";

const save = async (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries({ active: "on", sortOrder: "1", ...v })) f.set(k, x);
  return saveCategoryAction(f).then(() => "", (e: Error) => e.message);
};

describe("A-13: a category name that changes its price rules", () => {
  it("knows which rules a name gets", () => {
    expect(categoryRuleKind("Laser Tag")).toBe("laser");
    expect(categoryRuleKind("Paddle Boats")).toBe("paddle");
    expect(categoryRuleKind("Pedal Boats")).toBe("other");
  });
  it("a rename that keeps the rules saves as before; one that drops them is stopped until ticked", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 1, active: true }).returning();
    expect(await save({ id: String(c.id), name: "Laser Games" })).toContain("ok=Category saved");
    expect(await save({ id: String(c.id), name: "Tag Games" })).toContain('error=Not saved. With this name the category gets no special price rules instead of laser tag rules');
    expect((await db.select().from(schema.categories).where(eq(schema.categories.id, c.id)))[0].name).toBe("Laser Games");
    expect(await save({ id: String(c.id), name: "Tag Games", ruleKindOk: "on" })).toContain("ok=Category saved");
  });
  it("a new category with paddle in its name asks first", async () => {
    expect(await save({ name: "Paddle Fun" })).toContain("paddle boat rules (tier prices) instead of no special price rules");
    expect(await save({ name: "Paddle Fun", ruleKindOk: "on" })).toContain("ok=Category added");
    expect(await save({ name: "Bounce Houses" })).toContain("ok=Category added");
  });
});
