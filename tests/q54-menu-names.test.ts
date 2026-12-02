import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q54 (Abraham, Dec 1, 2026, 10:36 PM ET): every phone menu step has a plain name; the call log shows, per call, the
   menus the caller went through in order. The Owner can rename any menu (Phone System > Menu Names), Owner only by
   default, grantable. Names are stored by fixed ID and shown at their current name, so a rename shows on past calls
   too; the call record never holds the name text. Admin only: never spoken, no recordings change. */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), requireOwner: me, requireAdmin: me };
});

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { journeyLines } from "@/lib/journey-labels";
import { loadMenuNames, menuGroups, menusInOrder, stepNames } from "@/lib/menu-names";
import { saveMenuNamesAction } from "@/app/admin/(app)/phone/menu-names/actions";

const call = (sid: string) => [
  { id: 1, at: new Date().toISOString(), kind: "step", step: "menu", label: "menu", detail: null },
  { id: 2, at: new Date().toISOString(), kind: "step", step: "book", label: "book", detail: null },
  { id: 3, at: new Date().toISOString(), kind: "step", step: "book-choice", label: "book-choice", detail: { key: "1" } },
].map((e) => ({ ...e, callSid: sid }));

async function save(names: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(names)) fd.set(`name:${k}`, v);
  return saveMenuNamesAction(fd);
}

async function shown(sid: string) {
  const names = stepNames(await loadMenuNames());
  const ev = call(sid) as never[];
  return { menus: menusInOrder(ev, names), lines: journeyLines(ev, {}, names).map((l) => l.text) };
}

describe("Q54: phone menu names in the call log", () => {
  it("gives every menu step a plain name with a fixed ID", () => {
    const g = menuGroups();
    const book = g.find((x) => x.id === "book")!;
    expect(book.name).toBe("Bookings menu");
    expect(book.steps).toEqual(expect.arrayContaining(["book", "book-choice"]));
    expect(new Set(g.map((x) => x.id)).size).toBe(g.length);
  });
  it("shows a rename on a past call and a new call, and back again", async () => {
    who.role = "owner";
    const past = await shown("CA-past");
    expect(past.menus).toEqual(["Main menu", "Bookings menu"]);
    expect((await save({ book: "Test Bookings Name" })).ok).toBe(true);
    // the same stored past call (step IDs only) and a new one both show the new name
    expect((await shown("CA-past")).menus).toEqual(["Main menu", "Test Bookings Name"]);
    expect((await shown("CA-new")).menus).toEqual(["Main menu", "Test Bookings Name"]);
    expect((await shown("CA-new")).lines).toContain("Test Bookings Name: 1");
    expect((await save({ book: "Bookings menu" })).ok).toBe(true);
    expect((await shown("CA-past")).menus).toEqual(["Main menu", "Bookings menu"]);
    expect((await shown("CA-new")).menus).toEqual(["Main menu", "Bookings menu"]);
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "phone.menu_names_saved"));
    expect(logs.length).toBe(2);
  });
  it("refuses someone other than the Owner without the permission", async () => {
    const [{ id }] = await db.insert(schema.adminUsers).values({ name: "Leah Mn", phone: "+18455550501", role: "secretary" }).returning();
    Object.assign(who, { userId: id, role: "secretary", name: "Leah" });
    expect((await save({ book: "Nope" })).ok).toBe(false);
    expect((await loadMenuNames()).book).toBeUndefined();
    Object.assign(who, { userId: null, role: "owner", name: "Owner" });
  });
  it("never saves the name text on a call, and changes nothing spoken", () => {
    const page = readFileSync("src/app/admin/(app)/calls/page.tsx", "utf8");
    expect(page).toContain("menusInOrder(ev, names)");
    const recorder = readFileSync("src/lib/menu-names.ts", "utf8");
    expect(recorder).not.toMatch(/insert\(/);
    expect(readFileSync("src/app/admin/(app)/phone/menu-names/actions.ts", "utf8")).not.toMatch(/schema\.callEvents|schema\.prompt|@\/lib\/prompts/);
  });
});
