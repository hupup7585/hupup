import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* FOR Admin from the Phone Line session (Dec 1, 2026): a line's hours window over midnight (9 PM to 1 AM) is never open,
   so that line and bookings key 0 stayed closed all night. Such a window is refused when saving, with the reason. */
const nav = vi.hoisted(() => ({ to: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { nav.to = u; throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { MIDNIGHT_WORDS, crossesMidnight, parseDateOverrides, parseWindows } from "@/lib/hours-schedule";
import { getSettings } from "@/lib/settings";

describe("a window over midnight", () => {
  it("is never read as hours, in any way it is typed", () => {
    for (const t of ["9 PM - 1 AM", "21:00-01:00", "9pm-1am", "9 PM to 1 AM", "22:00-00:30", "11:00-14:00, 21:00-01:00"]) {
      expect(parseWindows(t), t).toBeNull();
      expect(crossesMidnight(t), t).toBe(true);
    }
  });
  it("normal windows, Chatzos, Season closing and unclear text are not called 'over midnight'", () => {
    for (const t of ["11:00-14:00, 19:30-22:00", "21:00-23:59", "9 PM - 11:59 PM", "11:00-Chatzos", "09:30-Season closing", "Closed", "abc", "9-1"]) expect(crossesMidnight(t), t).toBe(false);
    expect(parseWindows("21:00-23:59")).toEqual([{ from: "21:00", to: "23:59" }]);
  });
  it("a date line over midnight is refused with the reason", () => {
    const r = parseDateOverrides("2026-12-24 21:00-01:00 Late night");
    expect(r.list).toEqual([]);
    expect(r.error).toBe(`${MIDNIGHT_WORDS} ("2026-12-24 21:00-01:00 Late night")`);
  });
});

describe("the Hours page refuses it on save and nothing is changed", () => {
  const form = (over: Record<string, string>) => {
    const fd = new FormData();
    fd.set("line", "cs");
    for (let d = 0; d <= 6; d++) fd.set(`day${d}`, d === 6 ? "Closed" : d === 5 ? "11:00-Chatzos" : "11:00-14:00, 19:30-22:00");
    fd.set("chanukahSame", "on");
    fd.set("cholHamoedSame", "on");
    fd.set("on", "on");
    for (const [k, v] of Object.entries(over)) fd.set(k, v);
    return fd;
  };
  it("Sunday 9 PM to 1 AM: refused with the reason; the saved hours stay as they were", async () => {
    const { saveScheduleAction } = await import("@/app/admin/(app)/hours/actions");
    const before = (await getSettings()).hoursSchedules;
    await expect(saveScheduleAction(form({ day0: "9 PM - 1 AM" }))).rejects.toThrow(/REDIRECT/);
    expect(decodeURIComponent(nav.to)).toContain(`Sunday: ${MIDNIGHT_WORDS}`);
    expect((await getSettings()).hoursSchedules).toBe(before);
  });
  it("Chanukah hours over midnight: refused with the reason", async () => {
    const { saveScheduleAction } = await import("@/app/admin/(app)/hours/actions");
    const fd = form({ chanukah: "09:00-01:00" });
    fd.delete("chanukahSame");
    await expect(saveScheduleAction(fd)).rejects.toThrow(/REDIRECT/);
    expect(decodeURIComponent(nav.to)).toContain(`Chanukah: ${MIDNIGHT_WORDS}`);
  });
  it("the old single-span settings refuse it too (Settings)", async () => {
    const { calendarRules } = await import("@/lib/setting-rules");
    const rule = calendarRules.hoursMonThu;
    expect(rule("21:00-01:00")).toBe("The closing time must be after the opening time, like 10:30-19:00.");
  });
  it("the Hours page uses the reason in every place hours are typed", () => {
    const act = readFileSync("src/app/admin/(app)/hours/actions.ts", "utf8");
    expect(act).toContain("crossesMidnight(String(fd.get(`day${d}`)");
    expect(act).toContain('overMidnight("chanukah") || overMidnight("cholHamoed")');
  });
});
