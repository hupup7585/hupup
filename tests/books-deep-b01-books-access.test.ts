import { beforeAll, describe, expect, it, vi } from "vitest";

/* Books deep check B-01 (Dec 3, 2026): the "Books (Bookkeeping)" tick in Staff > Roles opens Books, read only;
   "Books: add and correct entries" lets the person change the books; "Books: download reports" lets them download.
   Nobody but the Owner has any of them until ticked; the old "bookkeeping" override still gives full access. */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), currentStaff: me, requireOwner: me, requireAdmin: me };
});

import { db, schema } from "@/lib/db";
import { canExportBooks, canUseBooks, canWriteBooks } from "@/lib/books";
import { ACTIONS } from "@/lib/permissions";

let reader = 0;
let writer = 0;
let old = 0;
let plain = 0;
const as = (userId: number | null, role = "secretary") => Object.assign(who, { userId, role, name: "x" });
const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  try {
    await fn(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

beforeAll(async () => {
  const mk = async (name: string, phone: string) => (await db.insert(schema.adminUsers).values({ name, phone, role: "secretary" }).returning())[0].id;
  reader = await mk("Reader Bk", "+18455550401");
  writer = await mk("Writer Bk", "+18455550402");
  old = await mk("Old Bk", "+18455550403");
  plain = await mk("Plain Bk", "+18455550404");
  await db.insert(schema.userPermissionOverrides).values([
    { userId: reader, permission: "/admin/bookkeeping", allowed: true },
    { userId: writer, permission: "/admin/bookkeeping", allowed: true },
    { userId: writer, permission: "action:booksWrite", allowed: true },
    { userId: writer, permission: "action:booksExport", allowed: true },
    { userId: old, permission: "bookkeeping", allowed: true },
  ] as never);
});

describe("Books for people the Owner allowed", () => {
  it("the two new ticks are on the Roles list", () => {
    expect(ACTIONS.map((a) => a.key)).toEqual(expect.arrayContaining(["action:booksWrite", "action:booksExport"]));
  });
  it("the Owner: everything; nobody else until ticked", async () => {
    const owner = { userId: null, role: "owner" };
    expect([await canUseBooks(owner), await canWriteBooks(owner), await canExportBooks(owner)]).toEqual([true, true, true]);
    const p = { userId: plain, role: "secretary" };
    expect([await canUseBooks(p), await canWriteBooks(p), await canExportBooks(p)]).toEqual([false, false, false]);
    expect(await canUseBooks({ userId: null, role: "delivery" })).toBe(false);
  });
  it("Books ticked: opens Books, read only, no downloads; with both ticks: changes and downloads", async () => {
    const r = { userId: reader, role: "secretary" };
    expect([await canUseBooks(r), await canWriteBooks(r), await canExportBooks(r)]).toEqual([true, false, false]);
    const w = { userId: writer, role: "secretary" };
    expect([await canUseBooks(w), await canWriteBooks(w), await canExportBooks(w)]).toEqual([true, true, true]);
    const o = { userId: old, role: "secretary" };
    expect([await canUseBooks(o), await canWriteBooks(o), await canExportBooks(o)]).toEqual([true, true, true]);
  });
  it("a read-only person's change is refused with the message; the writer's is saved; the export answers 403 without the tick", async () => {
    const { addEntryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    as(reader);
    expect(await call(addEntryAction, { kind: "income", date: "2027-01-05", amount: "10", method: "cash" })).toContain("Only the Owner, or someone the Owner allowed (Staff > Roles: Books: add and correct entries), can change the books.");
    expect(await db.select().from(schema.bookEntries)).toHaveLength(0);
    const { GET } = await import("@/app/api/admin/books/export/route");
    expect((await GET(new Request("http://x/api/admin/books/export?report=ledger&from=2027-01-01&to=2027-01-31&format=csv"))).status).toBe(403);
    as(writer);
    expect(await call(addEntryAction, { kind: "income", date: "2027-01-05", amount: "10", method: "cash" })).toContain("Saved entry number");
    expect((await GET(new Request("http://x/api/admin/books/export?report=ledger&from=2027-01-01&to=2027-01-31&format=csv"))).status).toBe(200);
    as(plain);
    expect(await call(addEntryAction, { kind: "income", date: "2027-01-05", amount: "10", method: "cash" })).toContain("REDIRECT /admin");
  });
});
