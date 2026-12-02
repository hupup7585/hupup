import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 40 (new plan, Abraham, Dec 2, 2026): Catalog > Item types is a list. Each category picks its type; each type has
   spoken names (one and many), a Box 56 clip, add-ons and whether offers cover it. A new type with special phone
   behavior shows "Needs Claude to Connect" and works like Other until then. With nothing changed, everything works as
   today (R5); Owner only, logged, with Undo the Last Change (R6). */
const who = vi.hoisted(() => ({ owner: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (!who.owner) throw new Error("NEXT_REDIRECT");
    return { userId: null, role: "owner", name: "Owner", phone: "" };
  },
}));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { getSettings } from "@/lib/settings";
import { BUILTIN_TYPES, box56ClipFor, categoryKind, categoryTypeId, itemTypesToSave, offersCoverFor, parseItemTypes, typeDefs } from "@/lib/item-types";
import { saveItemTypesAction, saveTypeListAction, undoItemTypesAction } from "@/app/admin/(app)/catalog/types/actions";

const load = async () => parseItemTypes(((await getSettings()) as { itemTypes?: unknown }).itemTypes);

describe("Item 40: the Item types list", () => {
  it("with nothing changed, the list is today's six types and every category works as before", async () => {
    const t = await load();
    expect(typeDefs(t).map((d) => d.id)).toEqual(["jumping_balloon", "laser_tag", "laser_addons", "paddle_boat", "ocean_balls", "other"]);
    expect(typeDefs(t)).toEqual(BUILTIN_TYPES);
    const balloons = { id: 1, name: "Jumping Balloons" };
    expect(categoryTypeId(balloons, t)).toBe("jumping_balloon");
    expect(offersCoverFor(balloons, t)).toBe(true);
    expect(offersCoverFor({ id: 2, name: "Ocean balls" }, t)).toBe(false);
    expect(box56ClipFor({ id: 3, name: "Laser tag add-ons" }, t)).toBe("laser_tag_set");
  });

  it("adds, renames, reorders and turns off types, logged in Activity", async () => {
    const list = typeDefs(await load());
    expect((await saveTypeListAction(list, "Water slides")).ok).toBe(true);
    let defs = typeDefs(await load());
    const slides = defs.find((d) => d.name === "Water slides")!;
    expect(slides).toMatchObject({ id: "t_water_slides", worksLike: "other", on: true, offers: false });
    expect((await saveTypeListAction(list, "water slides")).ok).toBe(true); // the earlier list (without it) plus the same name again
    defs = typeDefs(await load());
    expect((await saveTypeListAction(defs, "Water Slides")).ok).toBe(false); // already in the list
    const moved = [defs.find((d) => d.id === "t_water_slides")!, ...defs.filter((d) => d.id !== "t_water_slides")].map((d) =>
      d.id === "t_water_slides" ? { ...d, name: "Water slides", worksLike: "laser_tag" as const, spokenOne: "water slide", spokenMany: "water slides", offers: true } : d.id === "paddle_boat" ? { ...d, on: false, name: "Boats" } : d,
    );
    expect((await saveTypeListAction(moved)).ok).toBe(true);
    defs = typeDefs(await load());
    expect(defs[0]).toMatchObject({ id: "t_water_slides", worksLike: "laser_tag", spokenMany: "water slides", offers: true });
    expect(defs.find((d) => d.id === "paddle_boat")).toMatchObject({ name: "Boats", on: false, worksLike: "paddle_boat" });
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.item_type_list_saved"));
    expect(logs.length).toBeGreaterThanOrEqual(3);
  });

  it("a built-in type keeps what it works like; Other can't be turned off; an empty name is refused", async () => {
    const defs = typeDefs(await load()).map((d) => (d.id === "laser_tag" ? { ...d, worksLike: "paddle_boat" as const } : d.id === "other" ? { ...d, on: false } : d));
    expect((await saveTypeListAction(defs)).ok).toBe(true);
    const after = typeDefs(await load());
    expect(after.find((d) => d.id === "laser_tag")!.worksLike).toBe("laser_tag");
    expect(after.find((d) => d.id === "other")!.on).toBe(true);
    expect((await saveTypeListAction(after.map((d) => (d.id === "other" ? { ...d, name: " " } : d)))).ok).toBe(false);
  });

  it("a category picking a new type works like what the type works like; a new way works like Other", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Big fun", slug: "big-fun-40" } as never).returning();
    const defs = typeDefs(await load());
    const f = new FormData();
    f.set(`cat:${cat.id}`, "t_water_slides");
    expect((await saveItemTypesAction(f)).ok).toBe(true);
    let t = await load();
    expect(categoryTypeId(cat, t)).toBe("t_water_slides");
    expect(categoryKind(cat, t)).toBe("laser_tag"); // what the phone, stock and prices read
    expect(offersCoverFor(cat, t)).toBe(true);
    // the list is kept when the category picks are saved
    expect(typeDefs(t).map((d) => d.id)).toEqual(defs.map((d) => d.id));
    // a type with a new way: Needs Claude to Connect, works like Other
    expect((await saveTypeListAction(defs.map((d) => (d.id === "t_water_slides" ? { ...d, worksLike: "new" as const } : d)))).ok).toBe(true);
    t = await load();
    const out = itemTypesToSave([cat], [], { [String(cat.id)]: "t_water_slides" }, {}, typeDefs(t));
    expect(out.categories[String(cat.id)]).toBeUndefined(); // Other is what its name gives, so nothing to keep
    expect(categoryKind(cat, out)).toBe("other");
    expect(out.categoryType).toEqual({ [String(cat.id)]: "t_water_slides" });
  });

  it("Undo the Last Change puts the list back", async () => {
    const before = (await load()).defs;
    const defs = typeDefs(await load()).map((d) => (d.id === "ocean_balls" ? { ...d, name: "Ball pits" } : d));
    await saveTypeListAction(defs);
    expect(typeDefs(await load()).find((d) => d.id === "ocean_balls")!.name).toBe("Ball pits");
    expect((await undoItemTypesAction()).ok).toBe(true);
    expect((await load()).defs).toEqual(before);
  });

  it("is the Owner's only", async () => {
    who.owner = false;
    await expect(saveTypeListAction(BUILTIN_TYPES)).rejects.toThrow();
    await expect(undoItemTypesAction()).rejects.toThrow();
    who.owner = true;
  });

  it("the page shows the list editor, Needs Claude to Connect, and Undo the Last Change", () => {
    const ui = readFileSync("src/app/admin/(app)/catalog/types/TypeListEditor.tsx", "utf8");
    for (const s of ["Needs Claude to Connect", "Undo the Last Change", "Move Up", "Move Down", "Add Type", "Spoken Name (One)", "Box 56 Clip", "Offers Cover It"]) expect(ui).toContain(s);
    const page = readFileSync("src/app/admin/(app)/catalog/types/page.tsx", "utf8");
    expect(page).toContain("<TypeListEditor");
    expect(page).toContain("defaultValue={picked}");
  });
});

describe("R6: every Owner settings form in this section has Undo the Last Change", () => {
  it("the forms of items 40-48, 64, 65, 70-73 each offer it", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["catalog/types/TypeListEditor.tsx", "catalog/types/TypesForm.tsx", "catalog/types/BookingWindowForm.tsx", "owner-settings/statuses/StatusListsEditor.tsx", "phone/pronunciation/PronunciationForm.tsx", "owner-settings/order-number/OrderNumberForm.tsx", "owner-settings/business-numbers/NumbersForm.tsx", "delivery-settings/RentalDaysForm.tsx", "reports/CustomReportsEditor.tsx", "bookkeeping/BooksNumbersForm.tsx", "staff/SignInRulesForm.tsx", "owner-settings/DraftWordsForm.tsx"]) {
      expect(readFileSync(`src/app/admin/(app)/${f}`, "utf8"), f).toContain("Undo the Last Change");
    }
  });
});
