import { describe, expect, it, vi } from "vitest";

/* New plan F8 / D (Dec 3, 2026): Owner-only click-to-call bridge. Costs money per call, so Off; when On it rings the
   staff phone first and then the customer with the business's callback number shown. No words played. */
vi.mock("@/lib/sms", () => ({ restNow: (d: Date) => d.toISOString().startsWith("2026-12-05") })); // Shabbos Dec 5

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { bridgeCall, bridgeTwiml, clickToCallOn, mayClickToCall } from "@/lib/click-to-call";

const weekday = new Date("2026-12-03T17:00:00Z"); // Thursday noon
const client = () => {
  const made: Record<string, unknown>[] = [];
  return { made, c: { calls: { create: async (p: Record<string, unknown>) => (made.push(p), { sid: "CAbridge1" }) } } };
};
const on = { clickToCallOn: true, callbackCallerId: "+18457777585" };

describe("New plan F8: click-to-call", () => {
  it("is Off to start, and Off places no call", async () => {
    expect(SETTING_DEFAULTS.clickToCallOn).toBe(false);
    expect(clickToCallOn(SETTING_DEFAULTS as never)).toBe(false);
    const k = client();
    expect(await bridgeCall({ staffPhone: "(845) 555-0101", customerPhone: "(845) 555-0199" }, { settings: SETTING_DEFAULTS as never, now: weekday, client: k.c, from: "+18454157585" })).toEqual({ ok: false, reason: "off" });
    expect(k.made).toHaveLength(0);
  });

  it("On: rings the staff phone from the hotline, then the customer showing the callback number", async () => {
    const k = client();
    const r = await bridgeCall({ staffPhone: "(845) 555-0101", customerPhone: "845-555-0199" }, { settings: on, now: weekday, client: k.c, from: "+18454157585" });
    expect(r).toEqual({ ok: true, sid: "CAbridge1" });
    expect(k.made).toHaveLength(1);
    expect(k.made[0].to).toBe("+18455550101");
    expect(k.made[0].from).toBe("+18454157585");
    expect(k.made[0].twiml).toBe('<Response><Dial callerId="+18457777585" timeout="30"><Number>+18455550199</Number></Dial></Response>');
    expect(String(k.made[0].twiml)).not.toMatch(/<Say|<Play/); // no words played
  });

  it("refuses a hidden or foreign number, the same number twice, and Shabbos, before any call", async () => {
    const k = client();
    const d = { settings: on, now: weekday, client: k.c, from: "+18454157585" };
    expect((await bridgeCall({ staffPhone: "+266696687", customerPhone: "8455550199" }, d)).ok).toBe(false);
    expect(await bridgeCall({ staffPhone: "8455550101", customerPhone: "+442071234567" }, d)).toEqual({ ok: false, reason: "bad_customer" });
    expect(await bridgeCall({ staffPhone: "8455550101", customerPhone: "(845) 555-0101" }, d)).toEqual({ ok: false, reason: "same" });
    expect(await bridgeCall({ staffPhone: "8455550101", customerPhone: "8455550199" }, { ...d, now: new Date("2026-12-05T17:00:00Z") })).toEqual({ ok: false, reason: "rest" });
    expect(await bridgeCall({ staffPhone: "8455550101", customerPhone: "8455550199" }, { ...d, client: null })).toEqual({ ok: false, reason: "no_twilio" });
    expect(k.made).toHaveLength(0);
  });

  it("a refused call is reported, never thrown", async () => {
    const bad = { calls: { create: async () => { throw new Error("21215"); } } };
    expect(await bridgeCall({ staffPhone: "8455550101", customerPhone: "8455550199" }, { settings: on, now: weekday, client: bad, from: "+18454157585" })).toEqual({ ok: false, reason: "failed" });
  });

  it("the ring seconds are kept between 10 and 60", () => {
    expect(bridgeTwiml("+18455550199", "+18457777585", 5)).toContain('timeout="10"');
    expect(bridgeTwiml("+18455550199", "+18457777585", 600)).toContain('timeout="60"');
  });

  it("Admin: the form shows only to the Owner with the switch on; the action checks who may call", () => {
    const page = readFileSync("src/app/admin/(app)/phone/live/page.tsx", "utf8");
    expect(page).toContain("mayClickToCall(st, me.role) && clickToCallOn(st)");
    const act = readFileSync("src/app/admin/(app)/phone/live/actions.ts", "utf8");
    expect(act).toContain('requireStaff(["owner", "secretary"])');
    expect(act).toContain("mayClickToCall(");
  });

  it("A32: the Owner always may call; the secretary only when chosen; drivers never", () => {
    expect(SETTING_DEFAULTS.clickToCallWho).toBe("owner");
    expect(mayClickToCall(SETTING_DEFAULTS as never, "owner")).toBe(true);
    expect(mayClickToCall(SETTING_DEFAULTS as never, "secretary")).toBe(false);
    expect(mayClickToCall({ clickToCallWho: "owner_secretary" }, "secretary")).toBe(true);
    expect(mayClickToCall({ clickToCallWho: "owner_secretary" }, "delivery")).toBe(false);
  });
});
