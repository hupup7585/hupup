import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: the Calendar's week lengths (Week, 2, 4, 5 weeks), a tick each, Owner only; at least one on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "owner" as string };
const went: string[] = [];
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("Owner only");
    return { userId: null, role: "owner" };
  },
}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => void went.push(u), notFound: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { readFileSync } from "node:fs";
import { calendarSpansOn, pickSpan } from "@/lib/calendar-spans";
import { saveCalendarSpansAction } from "@/app/admin/(app)/calendar/spans-actions";
import { clearSettingsCache, getSettings } from "@/lib/settings";

const ticks = (...on: string[]) => {
  const f = new FormData();
  for (const s of on) f.append("span", s);
  return f;
};

describe("Calendar: week lengths", () => {
  it("all four on at first; a switched-off length is not offered and its link shows one week", () => {
    expect(calendarSpansOn("")).toEqual([7, 14, 28, 35]);
    const on = calendarSpansOn("35");
    expect(on).toEqual([7, 14, 28]);
    expect(pickSpan("35", on)).toBe(7);
    expect(pickSpan("14", on)).toBe(14);
    expect(pickSpan("14", calendarSpansOn("7\n14"))).toBe(28); // one week off too: the first offered
    expect(calendarSpansOn("7\n14\n28\n35")).toEqual([7, 14, 28, 35]); // never none
  });

  it("the Owner's ticks are saved; all unticked is refused; staff cannot change them", async () => {
    await saveCalendarSpansAction(ticks("7", "14", "28"));
    clearSettingsCache();
    expect(calendarSpansOn((await getSettings()).calendarSpansOff)).toEqual([7, 14, 28]);
    went.length = 0;
    await saveCalendarSpansAction(ticks());
    expect(went[0]).toBe("/admin/calendar?spansErr=1");
    who.role = "secretary";
    await expect(saveCalendarSpansAction(ticks("7"))).rejects.toThrow();
    who.role = "owner";
    const page = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    expect(page).toContain("CALENDAR_SPANS.filter(([s]) => spansOn.includes(s))");
    expect(page).toContain('staff.role === "owner" && (');
  });
});

describe("Customers: directory matches switch", () => {
  it("on at first, on All settings with a plain explanation; the list follows it", async () => {
    const { configDefs } = await import("@/lib/config-registry");
    expect((await getSettings()).customersDirectoryMatchesOn).toBe(true);
    expect(configDefs().find((d) => d.key === "customersDirectoryMatchesOn")).toMatchObject({ mode: "edit", type: "bool" });
    expect(readFileSync("src/app/admin/(app)/customers/page.tsx", "utf8")).toContain("const dirRows = digits && owner && dirOn");
    expect(JSON.stringify((await import("@/lib/settings-not-editable")).NOT_EDITABLE_YET)).not.toContain("directory suggestions");
  });
});
