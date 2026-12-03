import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { formatRoleKeep, keepAllowed, parseRoleKeep } from "@/lib/keep-signed-in";

/* Deep check A-07 (Abraham, Dec 2, 2026, 8:40 PM ET): "Keep this device signed in" per role. A role made in
   Staff > Roles can have its own Yes or No; empty (the default) = its base switch, exactly as today. */
const base = { keepSignedInOwner: true, keepSignedInOffice: true, keepSignedInDriver: false, keepSignedInRoles: "" };

describe("A-07: keep signed in per role", () => {
  it("default: every role follows the three switches as today", () => {
    expect(keepAllowed(base, "owner")).toBe(true);
    expect(keepAllowed(base, "secretary", 5)).toBe(true);
    expect(keepAllowed(base, "delivery", 7)).toBe(false);
    expect(keepAllowed(base, "delivery", null)).toBe(false);
  });
  it("a role's own choice wins over its base switch; the Owner always follows the Owner switch", () => {
    const st = { ...base, keepSignedInRoles: "5:no,7:yes" };
    expect(keepAllowed(st, "secretary", 5)).toBe(false);
    expect(keepAllowed(st, "delivery", 7)).toBe(true);
    expect(keepAllowed(st, "secretary", 6)).toBe(true);
    expect(keepAllowed({ ...st, keepSignedInRoles: "1:no" }, "owner", 1)).toBe(true);
  });
  it("reads and writes the list, ignoring anything malformed", () => {
    expect(parseRoleKeep("7:yes, 5:no,x:yes,3:maybe")).toEqual({ 5: "no", 7: "yes" });
    expect(formatRoleKeep({ 7: "yes", 5: "no" })).toBe("5:no,7:yes");
    expect(parseRoleKeep(undefined)).toEqual({});
  });
  it("the sign-in uses it, and Staff > Sign-in Settings shows a choice per role made there", () => {
    expect(readFileSync("src/lib/auth.ts", "utf8")).toContain('(await import("@/lib/keep-signed-in")).keepAllowed(st as never, staff.role, roleId)');
    const page = readFileSync("src/app/admin/(app)/staff/DevicesSection.tsx", "utf8");
    expect(page).toContain("name={`keepRole_${r.id}`}");
    expect(page).toContain(">Same as Its Base Role</option>");
  });
});
