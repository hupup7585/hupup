import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/lib/dates";

/* Admin deep audit (Dec 4, 2026): the customer page's "Last contact from us" and "Last customer action" dates were the
   UTC date, so a contact after 7 PM in New York (8 PM in summer) showed the next day. They are the New York date now. */
describe("Admin deep audit: New York dates on the customer page", () => {
  it("9 PM in New York is still that day", () => {
    expect(todayISO(new Date("2026-11-21T02:00:00Z"))).toBe("2026-11-20");
  });
  it("the Profile box uses the New York date, not the UTC one", () => {
    const s = readFileSync("src/app/admin/(app)/customers/[id]/ProfileBox.tsx", "utf8");
    expect(s).toContain("todayISO(d)");
    expect(s).not.toMatch(/toISOString\(\)\.slice\(0, ?10\)/);
  });
});
