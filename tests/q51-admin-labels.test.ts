import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NOT_RECORDED, placedBy } from "@/lib/placed-by";

/* Q51 (Abraham, Dec 1, 2026, 10:44 PM ET): these exact Admin labels (Admin only, never spoken). */
const read = (p: string) => readFileSync(p, "utf8");

describe("the approved Admin labels, exactly as written", () => {
  it('"Placed By:" and its four values', () => {
    expect(read("src/app/admin/(app)/orders/[id]/page.tsx")).toContain("<b>Placed By:</b>");
    const base = { createdByRole: null, createdByName: null, createdByStaffId: null };
    expect(placedBy({ ...base, channel: "WEB" })).toBe("Website");
    expect(placedBy({ ...base, channel: "PHONE" }, "+18457777585")).toBe("Phone Line, (845) 777-7585");
    expect(placedBy({ channel: "POS", createdByRole: "secretary", createdByName: "Leah", createdByStaffId: 2 })).toBe("Staff in Admin: Leah (Secretary)");
    expect(placedBy({ ...base, channel: "POS" })).toBe("Not recorded (before Nov 30, 2026)");
    expect(NOT_RECORDED).toBe("Not recorded (before Nov 30, 2026)");
  });
  it('"Booked on the website"', () => {
    expect(read("src/app/admin/(app)/orders/[id]/page.tsx")).toContain('"Booked on the website"');
    expect(read("src/app/admin/(app)/customers/[id]/page.tsx")).toContain('"Booked on the website"');
  });
  it('"Use the Directory" and "Search the Directory"', () => {
    const pos = read("src/app/admin/(app)/pos/PosForm.tsx");
    expect(pos).toContain('w("dirSwitch", "Use the Directory")');
    expect(pos).toContain('w("dirSearchIcon", "Search the Directory")');
  });
  it('"(turned off in Catalog)"', () => {
    expect(read("src/app/admin/(app)/pos/page.tsx")).toContain("(turned off in Catalog)");
  });
  it('"Lift Sign-In Lock" and "Can Refund"', () => {
    for (const f of ["src/app/admin/(app)/staff/StaffForms.tsx", "src/app/admin/(app)/staff/SimpleStaff.tsx"]) {
      expect(read(f)).toContain("Lift Sign-In Lock");
      expect(read(f)).toContain("Can Refund");
    }
  });
});
