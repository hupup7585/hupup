import { beforeAll, describe, expect, it, vi } from "vitest";

/* Roles and permissions (Abraham, Dec 1, 2026, 10:31 PM ET) and Q53 (10:42 PM ET): the Owner creates, renames and
   removes roles, ticks what each can see and do, and gives or takes away single items per person. Nothing is hard-coded
   except Owner = everything. Secretary and Delivery are editable presets; Leah's default (Q61) approves items but has no
   money, refunds, prices or staff changes until ticked. The Staff page, Tasks and Activity cards follow the same ticks. */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => {
  const me = async () => ({ userId: who.userId, role: who.role, name: who.name, phone: "" });
  return { ...(await orig<typeof import("@/lib/auth")>()), requireOwner: me, requireAdmin: me, revokeSessions: async () => undefined };
});

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { PRESET_PERMS, baseFor, effective, ownerOnlyBefore, sectionFor } from "@/lib/permissions";
import { can, homeOf, pathAllowed, permsFor } from "@/lib/staff-perms";
import { navFor } from "@/components/Sidebar";
import { createRoleAction, removeRoleAction, renameRoleAction, saveRolePermsAction, saveStaffContactAction, setPersonOverrideAction, setPersonRoleAction } from "@/app/admin/(app)/staff/roles-actions";
import { recordPaymentAction } from "@/app/admin/(app)/orders/actions";

let leah = 0;
let driver = 0;
const asOwner = () => Object.assign(who, { userId: null, role: "owner", name: "Owner" });
const asLeah = () => Object.assign(who, { userId: leah, role: "secretary", name: "Leah" });
const roleId = async (preset: string) => (await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.preset, preset)))[0].id;
const navHrefs = (role: "secretary" | "delivery", sections: string[] | null) => navFor(role, sections).flatMap((g) => g.items.map(([h]) => h));

beforeAll(async () => {
  [{ id: leah }] = await db.insert(schema.adminUsers).values({ name: "Leah Rp", phone: "+18455550301", role: "secretary" }).returning();
  [{ id: driver }] = await db.insert(schema.adminUsers).values({ name: "Driver Rp", phone: "+18455550302", role: "delivery" }).returning();
});

describe("the permission list", () => {
  it("knows each Admin address's section", () => {
    expect(sectionFor("/admin/orders/12")).toBe("/admin/orders");
    expect(sectionFor("/admin/customers/directory")).toBe("/admin/customers/directory");
    expect(sectionFor("/admin/bookkeeping?tab=reports")).toBe("/admin/bookkeeping");
    expect(sectionFor("/admin/hours")).toBe("/admin/owner-settings");
    expect(sectionFor("/admin")).toBe("/admin");
    expect(sectionFor("/admin/account")).toBeNull();
    expect(sectionFor("/api/admin/x")).toBeNull();
    expect(ownerOnlyBefore("/admin/bookkeeping")).toBe(true);
    expect(ownerOnlyBefore("/admin/orders")).toBe(false);
  });
  it("starts Secretary with approvals but no money, refunds, prices or staff changes (Q61)", () => {
    expect(PRESET_PERMS.secretary).toEqual(expect.arrayContaining(["action:approveOrders", "action:approveWording", "action:approveSettings", "action:editOrderAdd", "/admin/orders"]));
    for (const k of ["action:charge", "refunds", "action:prices", "action:manageStaff", "action:manageRoles", "action:editOrderFull", "/admin/bookkeeping", "/admin/staff"]) expect(PRESET_PERMS.secretary).not.toContain(k);
    expect(PRESET_PERMS.delivery).toEqual(["/admin/deliveries", "/admin/tasks", "action:driver"]); // A-06: Delivery can be given stops
  });
  it("puts a person's own changes on top of the role", () => {
    const p = effective(["/admin/orders", "/admin/calendar"], [{ permission: "/admin/calendar", allowed: false }, { permission: "refunds", allowed: true }, { permission: "made-up", allowed: true }]);
    expect([...p].sort()).toEqual(["/admin/orders", "refunds"]);
    expect(baseFor(["/admin/deliveries"])).toBe("delivery");
    expect(baseFor(["/admin/orders"])).toBe("secretary");
  });
});

describe("who can see and do what", () => {
  it("gives the Owner everything", async () => {
    expect(await permsFor({ userId: null, role: "owner" })).toBeNull();
    expect(await can({ userId: null, role: "owner" }, "action:charge")).toBe(true);
    expect(await pathAllowed({ userId: null, role: "owner" }, "/admin/bookkeeping", true)).toBeNull();
  });
  it("gives the presets what they had before", async () => {
    const s = { userId: leah, role: "secretary" as const };
    expect(await pathAllowed(s, "/admin/orders/5", false)).toBe(true);
    expect(await pathAllowed(s, "/admin/bookkeeping", true)).toBe(false);
    expect(await pathAllowed(s, "/admin/account", false)).toBeNull();
    expect(await can(s, "action:charge")).toBe(false);
    expect(await can(s, "action:approveOrders")).toBe(true);
    expect(await homeOf(s)).toBe("/admin/calendar");
    const d = { userId: driver, role: "delivery" as const };
    expect(await pathAllowed(d, "/admin/deliveries", false)).toBe(true);
    expect(await pathAllowed(d, "/admin/orders", false)).toBe(false);
    expect(await homeOf(d)).toBe("/admin/deliveries");
  });
  it("opens an Owner-only screen only when ticked, and never Owner-only buttons in shared screens", async () => {
    asOwner();
    expect((await setPersonOverrideAction(leah, "/admin/bookkeeping", "allow")).ok).toBe(true);
    const s = { userId: leah, role: "secretary" as const };
    expect(await pathAllowed(s, "/admin/bookkeeping", true)).toBe(true);
    expect(await pathAllowed(s, "/admin/orders", true)).toBe(false);
    expect((await setPersonOverrideAction(leah, "/admin/bookkeeping", "role")).ok).toBe(true);
    expect(await pathAllowed(s, "/admin/bookkeeping", true)).toBe(false);
  });
});

describe("new plan WF-13-2 / WF-13-4: Manager and Bookkeeping starting ticks", () => {
  it("start a new role with ready-made ticks, without any money power ticked", async () => {
    asOwner();
    expect((await createRoleAction("Office Manager", "manager")).ok).toBe(true);
    expect((await createRoleAction("Books Person", "bookkeeping")).ok).toBe(true);
    const [m] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.name, "Office Manager"));
    const [b] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.name, "Books Person"));
    expect(m.perms).toEqual(expect.arrayContaining([...PRESET_PERMS.secretary, "/admin", "/admin/catalog", "/admin/activity"]));
    expect(b.perms).toEqual(expect.arrayContaining(["/admin/bookkeeping", "action:booksWrite", "action:booksExport", "/admin/orders"]));
    for (const money of ["action:charge", "refunds", "action:prices", "action:correctPayment", "action:dashboardMoney", "action:manageStaff", "action:manageRoles"]) {
      expect(m.perms).not.toContain(money);
      expect(b.perms).not.toContain(money);
    }
    expect(b.perms).not.toContain("/admin/owner-settings");
    expect(m.preset).toBeNull();
    expect((await removeRoleAction(m.id)).ok).toBe(true);
    expect((await removeRoleAction(b.id)).ok).toBe(true);
  });
});

describe("the Owner manages roles", () => {
  it("creates, renames, ticks, assigns and removes a role with any name", async () => {
    asOwner();
    expect((await createRoleAction("Bookkeeper", "none")).ok).toBe(true);
    expect((await createRoleAction("bookkeeper", "none")).message).toBe("A role with this name already exists.");
    expect((await createRoleAction("Owner", "none")).ok).toBe(false);
    const [r] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.name, "Bookkeeper"));
    expect(r.perms).toEqual([]);
    expect((await renameRoleAction(r.id, "Books Helper")).ok).toBe(true);
    expect((await saveRolePermsAction(r.id, ["/admin/bookkeeping", "action:charge", "not-a-perm"])).ok).toBe(true);
    expect((await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, r.id)))[0]).toMatchObject({ name: "Books Helper", perms: ["/admin/bookkeeping", "action:charge"] });
    const [{ id: helper }] = await db.insert(schema.adminUsers).values({ name: "Helper Rp", phone: "+18455550303", role: "secretary" }).returning();
    expect((await setPersonRoleAction(helper, r.id)).ok).toBe(true);
    const h = { userId: helper, role: "secretary" as const };
    expect(await pathAllowed(h, "/admin/bookkeeping", true)).toBe(true);
    expect(await pathAllowed(h, "/admin/orders", false)).toBe(false);
    expect(await can(h, "action:charge")).toBe(true);
    expect((await removeRoleAction(r.id)).ok).toBe(true);
    expect((await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, helper)))[0].roleId).toBeNull();
    expect(await pathAllowed(h, "/admin/bookkeeping", true)).toBe(false); // back to the Secretary preset
    expect((await removeRoleAction(await roleId("secretary"))).ok).toBe(false); // presets stay
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "staff_role"));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["role.created", "role.renamed", "role.permissions_changed", "role.removed"]));
  });
  it("lets the Owner edit a preset's ticks", async () => {
    asOwner();
    const sec = await roleId("secretary");
    const before = (await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, sec)))[0].perms;
    expect((await saveRolePermsAction(sec, [...before, "refunds"])).ok).toBe(true);
    expect(await can({ userId: leah, role: "secretary" }, "refunds")).toBe(true);
    expect((await saveRolePermsAction(sec, before)).ok).toBe(true);
    expect(await can({ userId: leah, role: "secretary" }, "refunds")).toBe(false);
  });
  it("keeps roles, permissions and staff records the Owner's unless he ticks them", async () => {
    asLeah();
    expect(await createRoleAction("Nope", "none")).toEqual({ ok: false, message: "Only the Owner, or someone the Owner allowed, can do this." });
    expect((await setPersonOverrideAction(driver, "/admin/orders", "allow")).ok).toBe(false);
    expect((await saveStaffContactAction(driver, "d@example.com", "1234")).ok).toBe(false);
    asOwner();
    await setPersonOverrideAction(leah, "action:manageRoles", "allow");
    asLeah();
    expect((await setPersonOverrideAction(driver, "/admin/tasks", "deny")).ok).toBe(true);
    expect((await setPersonOverrideAction(leah, "action:charge", "allow")).message).toBe("Your own permissions are changed by the Owner.");
    asOwner();
    await setPersonOverrideAction(leah, "action:manageRoles", "role");
    await setPersonOverrideAction(driver, "/admin/tasks", "role");
  });
  it("saves a staff record's email and PIN (the PIN only as a hash)", async () => {
    asOwner();
    expect((await saveStaffContactAction(driver, "bad", "")).ok).toBe(false);
    expect((await saveStaffContactAction(driver, "", "12")).message).toBe("A PIN has 4 to 8 digits.");
    expect((await saveStaffContactAction(driver, "Driver@Example.com", "4821")).ok).toBe(true);
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, driver));
    expect(u.email).toBe("driver@example.com");
    expect(u.pinHash).toBeTruthy();
    expect(u.pinHash).not.toContain("4821");
    expect((await saveStaffContactAction(driver, "driver@example.com", "", true)).ok).toBe(true);
    expect((await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, driver)))[0].pinHash).toBeNull();
  });
});

describe("Q53: the Staff page, Tasks and Activity cards follow the ticks", () => {
  for (const [label, key] of [["Staff page", "/admin/staff"], ["Tasks", "/admin/tasks"], ["Activity", "/admin/activity"]] as const) {
    it(`turns the ${label} card off and on for a staff login`, async () => {
      asOwner();
      const sec = await roleId("secretary");
      const start = (await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, sec)))[0].perms;
      const s = { userId: leah, role: "secretary" as const };
      // on
      await saveRolePermsAction(sec, [...new Set([...start, key])]);
      expect(await pathAllowed(s, key, key !== "/admin/tasks")).toBe(true);
      expect(navHrefs("secretary", (await permsFor(s)) ? [...(await permsFor(s))!].filter((k) => k.startsWith("/admin")) : null)).toContain(key);
      // off
      await saveRolePermsAction(sec, start.filter((k) => k !== key));
      expect(await pathAllowed(s, key, key !== "/admin/tasks")).toBe(false);
      expect(navHrefs("secretary", [...(await permsFor(s))!].filter((k) => k.startsWith("/admin")))).not.toContain(key);
      // per person: on for this one person only
      await setPersonOverrideAction(leah, key, "allow");
      expect(await pathAllowed(s, key, key !== "/admin/tasks")).toBe(true);
      await setPersonOverrideAction(leah, key, "role");
      await saveRolePermsAction(sec, start);
      // the Owner always sees it
      expect(navFor("owner", null).flatMap((g) => g.items.map(([h]) => h))).toContain(key);
    });
  }
});

describe("money and charges stay with the Owner unless ticked (Q61)", () => {
  it("refuses recording a payment for a Secretary without the tick", async () => {
    asLeah();
    expect((await recordPaymentAction(1, "10", "cash")).message).toMatch(/^Only the Owner, or someone the Owner allowed/);
    asOwner();
  });
});
