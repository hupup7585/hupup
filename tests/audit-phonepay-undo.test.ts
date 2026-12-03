import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Payments audit (Dec 2, 2026, rule R6): the Sola PhonePay main form gets "Undo the Last Change". Locked (R7): undo
 * never turns on card payments by phone, Stripe, calls from every number or the paid hang-up helper.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { getSettings, saveSetting } from "@/lib/settings";
import { pageSaveTag, undoLastPageChange } from "@/lib/page-undo";
import { PHONEPAY_UNDO_KEYS } from "@/lib/phonepay-safety";

describe("Sola PhonePay main form: Undo", () => {
  it("puts back the numbers of the last save, but never turns card by phone back on", async () => {
    const t1 = pageSaveTag("Sola PhonePay");
    await saveSetting("phonePayTriesPerCall" as never, "6" as never, null, t1);
    await saveSetting("solaPhonePayOn" as never, true as never, null, t1);
    const t2 = pageSaveTag("Sola PhonePay");
    await saveSetting("phonePayTriesPerCall" as never, "4" as never, null, t2);
    await saveSetting("solaPhonePayOn" as never, false as never, null, t2);
    const undone = await undoLastPageChange(PHONEPAY_UNDO_KEYS, null);
    expect(undone).toEqual(["phonePayTriesPerCall"]);
    const s = await getSettings();
    expect(String(s.phonePayTriesPerCall)).toBe("6");
    expect(s.solaPhonePayOn).toBe(false);
  });
  it("the sensitive switches are never in the undo list; every main-form save is tagged", () => {
    for (const k of ["solaPhonePayOn", "phoneCardProvider", "solaPhonePayOwnerOnly", "solaListenOn"]) expect(PHONEPAY_UNDO_KEYS).not.toContain(k);
    const a = readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8");
    const body = a.slice(a.indexOf("export async function savePhonePayAction"), a.indexOf("settings.phonepay_updated"));
    expect(body.match(/await saveSetting\(/g)?.length).toBe(body.match(/owner\.userId, tag\);/g)?.length);
    expect(a.match(/requireOwner\("[^"]+"\)/g)?.length).toBe(a.match(/export async function/g)?.length);
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8")).toContain("data-phonepay-undo");
  });
});
