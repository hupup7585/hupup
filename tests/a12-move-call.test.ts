import { beforeAll, describe, expect, it, vi } from "vitest";

/* A12 (Complete Rental System checklist p.23, call transfers): move a live call to another ring line from Calls on the
   Line. Off; today a caller moves only with the keypad. The caller is sent to that line's own ringing step. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { adminTransferOn, transferLines, transferLiveCall } from "@/lib/call-transfer";

const on = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), adminCallTransferOn: true };
const client = () => {
  const sent: { sid: string; url: string; method: string }[] = [];
  return { sent, c: { calls: (sid: string) => ({ update: async (p: { url: string; method: string }) => void sent.push({ sid, ...p }) }) } };
};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.callSessions).values({ callSid: "CAlive1", fromNumber: "+18455550199", status: "in_progress" } as never);
  await db.insert(schema.callSessions).values({ callSid: "CAdone1", fromNumber: "+18455550198", status: "completed" } as never);
});

describe("A12: move a call to another line", () => {
  it("Off to start; Off moves nothing", async () => {
    expect(SETTING_DEFAULTS.adminCallTransferOn).toBe(false);
    expect(configDef("adminCallTransferOn")?.type).toBe("bool");
    expect(adminTransferOn(SETTING_DEFAULTS as never)).toBe(false);
    const k = client();
    expect(await transferLiveCall("CAlive1", "4", { settings: SETTING_DEFAULTS as never, client: k.c })).toEqual({ ok: false, reason: "off" });
    expect(k.sent).toHaveLength(0);
  });

  it("On: the live call is sent to that line's ringing step (its own rules apply); nothing is played", async () => {
    const k = client();
    expect(await transferLiveCall("CAlive1", "4", { settings: on, client: k.c })).toEqual({ ok: true });
    expect(k.sent).toEqual([{ sid: "CAlive1", url: "https://hupup.example/api/voice/ring?k=4", method: "POST" }]);
  });

  it("refused: a line not on the list or switched off, a call that ended, a preview site, no phone company", async () => {
    const k = client();
    expect(await transferLiveCall("CAlive1", "3", { settings: on, client: k.c })).toMatchObject({ reason: "bad_line" });
    expect(await transferLiveCall("CAlive1", "5", { settings: { ...on, ringOn5: false }, client: k.c })).toMatchObject({ reason: "bad_line" });
    expect(await transferLiveCall("CAdone1", "4", { settings: on, client: k.c })).toMatchObject({ reason: "not_live" });
    expect(await transferLiveCall("CAnone", "4", { settings: on, client: k.c })).toMatchObject({ reason: "not_live" });
    expect(await transferLiveCall("CAlive1", "4", { settings: on, client: k.c, previewRefuses: () => true })).toMatchObject({ reason: "preview" });
    expect(await transferLiveCall("CAlive1", "4", { settings: on, client: null })).toMatchObject({ reason: "no_twilio" });
    const bad = { calls: () => ({ update: async () => { throw new Error("x"); } }) };
    expect(await transferLiveCall("CAlive1", "4", { settings: on, client: bad })).toMatchObject({ reason: "failed" });
    expect(k.sent).toHaveLength(0);
    expect(transferLines(on).map((l) => l.key)).toEqual(["2", "4", "5", "6", "8", "0"]);
  });

  it("Admin: the box shows under each call only when on, for who may call; every move is in the history", () => {
    const page = readFileSync("src/app/admin/(app)/phone/live/page.tsx", "utf8");
    expect(page).toContain("mayClickToCall(st, me.role) && adminTransferOn(st)");
    expect(readFileSync("src/app/admin/(app)/phone/live/TransferCallForm.tsx", "utf8")).toContain("data-move-call");
    const act = readFileSync("src/app/admin/(app)/phone/live/actions.ts", "utf8");
    expect(act).toContain('"phone.call_moved"');
    expect(act).toContain("previewRefuses(");
  });
});
