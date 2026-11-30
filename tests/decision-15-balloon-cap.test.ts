import { describe, expect, it } from "vitest";

/*
 * Decision 15 (Abraham, Nov 30, 2026, 10:48 PM ET, final): no extra balloons (13th and up) on the phone for now; the
 * phone stays capped at 12; staff and website unchanged; no new phone wording. 10:49 PM: an Admin On | Off switch
 * "Extra balloons on the phone" (default Off), explained "Turn this on to let phone callers add more than 12 balloons."
 */
import { BALLOON_MENU, balloonForKey } from "@/lib/ivr/balloon-menu";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";

describe("decision 15: the phone balloon cap", () => {
  it("the phone has exactly 12 balloon keys; key 13 books nothing", () => {
    expect(BALLOON_MENU.map((b) => b.key)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
    const products = [...BALLOON_MENU.map((b, i) => ({ id: i + 1, name: b.name })), { id: 99, name: "Brand New Castle" }];
    expect(balloonForKey("13", products)).toBeNull();
    expect(balloonForKey("12", products)?.name).toBe("Bounce Blast");
  });
  it("the Admin switch 'Extra balloons on the phone' starts Off, with Abraham's explanation", () => {
    expect(SETTING_DEFAULTS.phoneExtraBalloonsOn).toBe(false);
    const d = configDefs().find((x) => x.key === "phoneExtraBalloonsOn")!;
    expect(d).toMatchObject({ mode: "edit", label: "Extra balloons on the phone", type: "bool" });
    expect((CONFIG_EXPLANATIONS as Record<string, { what: string }>).phoneExtraBalloonsOn.what).toBe("Turn this on to let phone callers add more than 12 balloons.");
  });
});
