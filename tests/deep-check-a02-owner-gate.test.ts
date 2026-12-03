import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/* Deep check A-02 (Abraham, Dec 2, 2026, 8:40 PM ET): an Owner-only button was judged by the page a post came from
   (the x-admin-path header), so someone ticked for ONE Owner screen (for example Catalog) could run every Owner-only
   button (discounts, holidays, settings) by posting from the Catalog address. Now each page and button names its own
   Admin address and is judged by that, never by the header. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { pathAllowed } from "@/lib/staff-perms";

const APP = "src/app/admin/(app)";
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(p)) files.push(p);
  }
};
walk(APP);
const ownAddress = (f: string) => f.replace(APP, "/admin").split("/").slice(0, -1).map((p) => (p.startsWith("[") ? "x" : p)).join("/");

describe("A-02: every Owner-only page and button names its own address", () => {
  it("no requireOwner() without an address anywhere in Admin", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toContain("requireOwner()");
  });
  it("the address given is the file's own place in Admin (the shared sensitive-switch code button is the Owner's alone)", () => {
    let n = 0;
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/requireOwner\("([^"]*)"\)/g)) {
        n++;
        expect(m[1], f).toBe(f.endsWith(`${APP}/switch-actions.ts`) ? "Owner only" : ownAddress(f));
      }
    }
    expect(n).toBeGreaterThan(300);
  });
  it("requireOwner judges by that address, not by the page the post came from", () => {
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    expect(auth).toMatch(/export async function requireOwner\(at: string\)/);
    expect(auth).toMatch(/sectionGate\(s, true, at\)/);
    expect(auth).toMatch(/pathAllowed\(s, at \?\? \(await adminPath\(\)\), ownerPage\)/);
  });
});

describe("A-02: a role ticked for Catalog only", () => {
  let id = 0;
  beforeAll(async () => {
    const [r] = await db.insert(schema.staffRoles).values({ name: "Catalog Helper", perms: ["/admin/catalog", "/admin/orders"] }).returning();
    [{ id }] = await db.insert(schema.adminUsers).values({ name: "Helper A02", phone: "+18455550402", role: "secretary", roleId: r.id }).returning();
  });
  const me = () => ({ userId: id, role: "secretary" as const });
  it("may use Catalog's own buttons", async () => {
    expect(await pathAllowed(me(), "/admin/catalog", true)).toBe(true);
    expect(await pathAllowed(me(), "/admin/catalog/types", true)).toBe(true);
  });
  it("is refused the discounts, holidays, settings and Books buttons, wherever the post comes from", async () => {
    for (const at of ["/admin/discounts", "/admin/holidays", "/admin/owner-settings", "/admin/settings", "/admin/bookkeeping", "/admin/staff"]) expect(await pathAllowed(me(), at, true), at).toBe(false);
  });
  it("is refused Owner-only buttons inside a shared screen it has (Orders: hand price, Stripe) and the Owner-only code button", async () => {
    expect(await pathAllowed(me(), "/admin/orders/x", true)).toBe(false);
    // not a ticked section: pathAllowed gives null, and requireOwner lets only the Owner through
    expect(await pathAllowed(me(), "Owner only", true)).toBeNull();
    expect(await pathAllowed(me(), "/admin/message-triggers", true)).toBeNull();
  });
  it("the Owner is never judged by ticks", async () => {
    expect(await pathAllowed({ userId: null, role: "owner" }, "/admin/discounts", true)).toBeNull();
  });
});
