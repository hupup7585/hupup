import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { todayISO } from "@/lib/dates";

/* Deep check A-30 (Abraham, Dec 2, 2026, 8:40 PM ET): a task time log shows the New York day, never the UTC day. */
describe("A-30: task time log day", () => {
  it("9 PM Eastern is that day, not the next", () => {
    expect(todayISO(new Date("2031-01-08T02:00:00Z"))).toBe("2031-01-07");
    expect(todayISO(new Date("2031-01-07T12:00:00Z"))).toBe("2031-01-07"); // hand-entered hours are saved at noon UTC
  });
  it("both task screens use it", () => {
    for (const f of ["src/app/admin/tasks/[id]/page.tsx", "src/app/admin/tasks/page.tsx"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).toContain("iso={todayISO(l.startedAt)}");
      expect(s, f).not.toContain("startedAt.toISOString().slice(0, 10)");
    }
  });
});
