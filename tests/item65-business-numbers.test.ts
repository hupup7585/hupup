import { describe, expect, it, vi } from "vitest";

/* Item 65 (new plan, Abraham, Dec 2, 2026): business numbers, each from a field, plus shared numbers to add and remove.
   Blank = today's (845) 777-7585 (R5). The info@ alert phone is used now; the others wait for Claude to connect them. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));
const sent = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (to: string) => { sent.push(to); return { ok: true }; } }));

import { getSettings, saveSetting } from "@/lib/settings";
import { businessNumber, parseSharedNumbers, usNumber } from "@/lib/business-numbers";
import { handleMoreRequest } from "@/lib/inbox";
import { saveBusinessNumbersAction, undoBusinessNumbersAction } from "@/app/admin/(app)/owner-settings/business-numbers/actions";

const blank = { hotline: "", infoAlertPhone: "", callbackCallerId: "", shared: [] };

describe("Item 65: business numbers", () => {
  it("blank is today's number", async () => {
    expect(businessNumber({}, "infoAlertPhone")).toBe("+18457777585");
    expect(businessNumber({}, "hotline")).toBe("+18457777585");
    expect(usNumber("(845) 555-0123")).toBe("+18455550123");
    expect(usNumber("555-0123")).toBeNull();
  });

  it("saves numbers and shared numbers with checks, and undo puts them back", async () => {
    expect((await saveBusinessNumbersAction({ ...blank, hotline: "12345" })).ok).toBe(false);
    expect((await saveBusinessNumbersAction({ ...blank, shared: [{ label: "Warehouse", number: "" }] })).ok).toBe(false);
    // audit Dec 2: the moved info@ number has no field here, so a bad old value never blocks a save and is never touched
    await saveSetting("infoAlertPhone" as never, "12345" as never, null, "test");
    expect((await saveBusinessNumbersAction({ ...blank, infoAlertPhone: "845-555-0199", shared: [{ label: "Warehouse", number: "(845) 555-0100" }, { label: "", number: "" }] })).ok).toBe(true);
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    expect(st.infoAlertPhone).toBe("12345");
    await saveSetting("infoAlertPhone" as never, "+18455550199" as never, null, "test");
    expect(parseSharedNumbers(st.sharedNumbers)).toEqual([{ label: "Warehouse", number: "+18455550100" }]);
    // the info@ alert number moved to Messages and Triggers > Owner Alerts (item 37), one place: MORE follows that
    expect(await handleMoreRequest("+18455550199", "MORE")).toBe(false);
    expect(await handleMoreRequest("+18457777585", "MORE")).toBe(true);
    expect(sent).toContain("+18457777585");
    expect((await undoBusinessNumbersAction()).ok).toBe(true);
    expect(parseSharedNumbers(((await getSettings()) as unknown as Record<string, unknown>).sharedNumbers)).toEqual([]);
  });

  it("the old info@ field is locked in All Settings and says where the number moved", async () => {
    const { configDefs } = await import("@/lib/config-registry");
    const d = configDefs().find((x) => x.key === "infoAlertPhone")!;
    expect(d.mode).toBe("locked");
    expect(d.locked).toContain("Owner Alerts");
  });
});
