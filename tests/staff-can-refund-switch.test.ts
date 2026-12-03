import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Refund anytime (Hark for Abraham, Nov 30, 2026, 10:50 PM ET) lets "the Owner, and a Secretary the Owner allowed"
   refund, read by canRefund() (Payments, src/lib/refund-anytime.ts). Admin deep audit (Dec 1, 2026): nothing in Admin
   let the Owner allow one, so no Secretary could ever refund. Staff now has an Owner-only "Can Refund" switch per
   Secretary: off at first (as today), each change in the audit log; never for the Owner (always can) or Delivery. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { canRefund } from "@/lib/refund-anytime";
import { setRefundPermissionAction } from "@/app/admin/(app)/staff/actions";

let sec = 0;
let driver = 0;
beforeAll(async () => {
  sec = (await db.insert(schema.adminUsers).values({ name: "Rivky Weiss", phone: "+18457770191", role: "secretary", active: true }).returning())[0].id;
  driver = (await db.insert(schema.adminUsers).values({ name: "Driver One", phone: "+18457770192", role: "delivery", active: true }).returning())[0].id;
});

describe("Staff: the Owner's Can Refund switch for a Secretary", () => {
  it("off at first (as today), on after the Owner switches it on, off again; each change audited", async () => {
    expect(await canRefund({ role: "secretary", userId: sec })).toBe(false);
    expect(await setRefundPermissionAction(sec, true)).toEqual({ ok: true, message: "Rivky Weiss can refund now." });
    expect(await canRefund({ role: "secretary", userId: sec })).toBe(true);
    expect(await setRefundPermissionAction(sec, false)).toEqual({ ok: true, message: "Rivky Weiss can no longer refund." });
    expect(await canRefund({ role: "secretary", userId: sec })).toBe(false);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "staff.permission_changed"));
    expect(log.map((l) => (l.after as { allowed: boolean }).allowed)).toEqual([true, false]);
  });
  it("off for a Delivery login until the Owner ticks it (roles and permissions, Dec 1, 2026); the Owner always can", async () => {
    expect(await canRefund({ role: "delivery", userId: driver })).toBe(false);
    expect((await setRefundPermissionAction(driver, true)).ok).toBe(true);
    expect(await canRefund({ role: "delivery", userId: driver })).toBe(true);
    expect((await setRefundPermissionAction(driver, false)).ok).toBe(true);
    expect(await canRefund({ role: "delivery", userId: driver })).toBe(false);
    expect(await canRefund({ role: "owner", userId: null })).toBe(true);
  });
  it("the Staff page shows the switch on Secretaries only, from the saved permission; the page is Owner only", () => {
    const forms = readFileSync("src/app/admin/(app)/staff/StaffForms.tsx", "utf8");
    expect(forms).toContain('role === "secretary" && (');
    expect(forms).toContain("Can Refund");
    const page = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(page).toContain("canRefund={allowedToRefund.has(u.id)}");
    expect(page).toContain("await requireOwner();");
    // the simple Staff page (?new=1, waiting for Abraham's OK) has the same switch, so nothing is lost if it replaces this one
    const simple = readFileSync("src/app/admin/(app)/staff/SimpleStaff.tsx", "utf8");
    expect(simple).toContain("setRefundPermissionAction(u.id, on)");
    expect(page).toContain("canRefund: allowedToRefund.has(u.id)");
  });
});

describe("PA-15: live refunds, who may refund (default: the Owner and staff with Can Refund, as today)", () => {
  it("permitted (default) lets a Secretary with Can Refund through; owner lets only the Owner", async () => {
    const { liveRefundAllowed } = await import("@/lib/refunds");
    const { SETTING_DEFAULTS, saveSetting } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).liveRefundsWho).toBe("permitted");
    const owner = (await db.insert(schema.adminUsers).values({ name: "Owner Two", phone: "+18457770193", role: "owner", active: true }).returning())[0].id;
    expect(await liveRefundAllowed(sec)).toBe(true);
    await saveSetting("liveRefundsWho" as never, "owner" as never);
    expect(await liveRefundAllowed(sec)).toBe(false);
    expect(await liveRefundAllowed(owner)).toBe(true);
    expect(await liveRefundAllowed(null)).toBe(true); // the Owner's own sign-in
    await saveSetting("liveRefundsWho" as never, "permitted" as never);
  });
  it("checked inside refundOrder, only for live refunds (test refunds as before)", () => {
    const src = readFileSync("src/lib/refunds.ts", "utf8");
    expect(src).toContain('if (live && (await liveRefundsOn()) && !(await liveRefundAllowed(userId))) throw new RefundError("Live refunds are for the Owner only (Admin setting).");');
  });
  it("Stripe phone payment chosen in Admin is for test numbers only (option c, as built)", async () => {
    const { keypadPayFor, stripePhonePayMode } = await import("@/lib/phone-pay");
    const env = { TWILIO_PAY_ACCOUNT_SID: "a", TWILIO_PAY_AUTH_TOKEN: "b", TWILIO_PAY_SIP_DOMAIN: "c", TWILIO_PAY_SIP_USERNAME: "d", TWILIO_PAY_SIP_PASSWORD: "e", ADMIN_PHONE: "+18457777585" };
    const mode = stripePhonePayMode({}, { phoneCardProvider: "stripe" });
    expect(mode).toBe("owner_test");
    expect(keypadPayFor("+18455550111", mode, env, "+18455550111")).toBe(true);
    expect(keypadPayFor("+18455550199", mode, env, "+18455550111")).toBe(false);
    expect(stripePhonePayMode({}, { phoneCardProvider: "sola" })).toBe("off");
  });
});
