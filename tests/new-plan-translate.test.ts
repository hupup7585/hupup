import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkWeglotCode, translatePathOk, translateSetup } from "@/lib/site-translate";

/* New plan, future phase (translation): a money item, built ready behind a switch, Off; no account is opened. */
const CODE = "wg_0123456789abcdef0123456789abcdef";

describe("website translation (Weglot, paid)", () => {
  it("Off by default; nothing loads without the switch and a valid code", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteTranslateOn, d.siteWeglotCode]).toEqual([false, ""]);
    expect(translateSetup(d)).toBeNull();
    expect(translateSetup({ siteWeglotCode: CODE })).toBeNull();
    expect(translateSetup({ siteTranslateOn: true })).toBeNull();
    expect(translateSetup({ siteTranslateOn: true, siteWeglotCode: "wg_short" })).toBeNull();
    expect(translateSetup({ siteTranslateOn: true, siteWeglotCode: CODE })).toBe(CODE);
  });
  it("the code is checked; the cost is in the label; editable in Admin", () => {
    expect(checkWeglotCode("")).toBeNull();
    expect(checkWeglotCode(CODE)).toBeNull();
    expect(checkWeglotCode("hello")).toMatch(/wg_/);
    expect(configDef("siteTranslateOn")?.label).toMatch(/paid service.*\$17 a month/);
    expect(configDef("siteWeglotCode")?.mode).toBe("edit");
  });
  it("never on Admin or private links; the layout loads it only when set", () => {
    expect(translatePathOk("/")).toBe(true);
    expect(translatePathOk("/rentals")).toBe(true);
    for (const p of ["/admin", "/admin/orders", "/pay/abc", "/paid", "/invoice/1", "/unsubscribe", "/api/visit"]) expect(translatePathOk(p)).toBe(false);
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("{translate && <TranslateLoader code={translate} />}");
  });
});
