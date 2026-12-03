import { describe, expect, it, vi } from "vitest";

/* Open question (editor switch scope), built both ways per Abraham's standing rule (Dec 2, 2026, 8:20 PM ET):
   "new" (the starting value) = the switch covers only the new-plan controls, older Phone screens changes play either
   way, exactly as today; "all" = the switch covers every Phone screens change, so off means the phone exactly as built. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { defaultLayout, toggleLine, EMPTY_EDITOR } from "@/lib/ivr/menu-editor";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const SID = "CAscope";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550198" });
const set = (key: string, value: unknown) => db.insert(schema.appSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });

describe("Phone screens editor switch: what it covers, both answers built", () => {
  it("starts as today ('new'), and the Owner can pick either answer in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneScreensEditorScope).toBe("new");
    const d = configDefs().find((x) => x.key === "phoneScreensEditorScope")!;
    expect(d.mode).toBe("edit");
    expect(d.type).toBe("choice");
  });

  it("an older change (a line turned off): plays with 'new' whatever the switch; with 'all' only when the switch is on", async () => {
    await call("incoming");
    const asBuilt = await call("cats");
    const e = toggleLine({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, false);
    await set("screenEditor", e);
    await set("phoneScreensEditorOn", false);
    await set("phoneScreensEditorScope", "new");
    const changed = await call("cats");
    expect(changed).not.toBe(asBuilt); // today: the older change plays with the switch off
    await set("phoneScreensEditorScope", "all");
    expect(await call("cats")).toBe(asBuilt); // 'all' + off: exactly as built
    await set("phoneScreensEditorOn", true);
    expect(await call("cats")).toBe(changed); // 'all' + on: the change plays
    await set("phoneScreensEditorOn", false);
    await set("phoneScreensEditorScope", "new");
    await set("screenEditor", {});
  });
});
