import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BALLOON_MENU, balloonEntry, balloonMenu } from "@/lib/ivr/balloon-menu";

/* Dec 2, 2026 follow-ups relayed to Admin: New booking follows the Catalog "Only with a maze" switch (Payments item 52),
   the voicemail page shows the lock minutes and tries from Admin (Phone Line 9A item 10), and the Catalog's "On the phone
   as key N" badge follows the balloon menu as ordered in Admin (Phone Line 9C item 22). */
const read = (p: string) => readFileSync(p, "utf8");

describe("Admin follow-ups, Dec 2", () => {
  it("New booking hides laser add-on packs without a maze only while the switch is On", () => {
    const form = read("src/app/admin/(app)/pos/PosForm.tsx");
    expect(form).toContain("const addonsNeedAMaze = props.addonsMazeOnly !== false;");
    expect(form).toContain("addonsNeedAMaze && !mazePicked");
    expect(form).toContain("if (addonsNeedAMaze && mazeIds.has(p.id)");
    const page = read("src/app/admin/(app)/pos/page.tsx");
    expect(page).toContain("await addonsNeedMaze(db as never)");
    expect(page).toContain("addonsMazeOnly={addonsMazeOnly}");
  });

  it("the voicemail page reads the lock minutes and tries from Admin, not a fixed 15", () => {
    const vm = read("src/app/admin/(app)/voicemail/page.tsx");
    expect(vm).not.toContain("VM_LOCK_MINUTES");
    expect(vm).toContain("await vmAccessRules()");
    expect(vm).toContain("{vmRules.tries} wrong tries lock the box for {vmRules.lockMinutes} minutes");
  });

  it("the Catalog badge uses the balloon menu from Admin", () => {
    const cat = read("src/app/admin/(app)/catalog/page.tsx");
    expect(cat).not.toMatch(/balloonEntry\(p\.name\)[^,]/);
    expect(cat).toContain("balloonMenu(st as unknown as Record<string, unknown>)");
    // with nothing changed the menu is today's recorded keys
    const first = BALLOON_MENU[0];
    expect(balloonEntry(first.name, balloonMenu({}))?.key).toBe(first.key);
  });
});
