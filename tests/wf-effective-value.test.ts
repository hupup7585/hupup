import { describe, expect, it } from "vitest";
import { effectiveValueFrom, parseOptionRules } from "@/lib/setting-options";

/* Option rules for code that reads one value on its own (the phone line, text replies; Other's scope layer, Dec 3, 2026):
   effectiveValue(key, base, { channel, at, role }). With no rules the value is exactly `base`. */
const rule = (x: Record<string, unknown>) => ({ id: String(Math.random()), on: true, key: "catalogTextMode", value: "links", ...x });
const at = new Date("2026-12-08T15:00:00Z"); // a Tuesday, 10:00 AM in New York
const never = () => false;

describe("effectiveValue (option rules for one value)", () => {
  it("no rules, or rules for other keys: the base value, untouched", () => {
    expect(effectiveValueFrom("[]", "catalogTextMode", "pictures", { at }, never)).toBe("pictures");
    expect(effectiveValueFrom("", "catalogTextMaxPictures", 5, { at }, never)).toBe(5);
    expect(effectiveValueFrom(JSON.stringify([rule({ key: "other" })]), "catalogTextMode", "pictures", { at }, never)).toBe("pictures");
  });
  it("by channel (the text channel too), role and time; the lowest rule wins; the type follows the base", () => {
    const raw = JSON.stringify([rule({ channels: ["text"] }), rule({ channels: ["text"], value: "none", from: "2026-12-09" })]);
    expect(effectiveValueFrom(raw, "catalogTextMode", "pictures", { channel: "text", at }, never)).toBe("links");
    expect(effectiveValueFrom(raw, "catalogTextMode", "pictures", { channel: "phone", at }, never)).toBe("pictures");
    expect(effectiveValueFrom(raw, "catalogTextMode", "pictures", { channel: "text", at: new Date("2026-12-09T15:00:00Z") }, never)).toBe("none");
    const roles = JSON.stringify([rule({ key: "dashboardJobHealth", value: "true", roles: ["secretary"] })]);
    expect(effectiveValueFrom(roles, "dashboardJobHealth", false, { role: "secretary", at }, never)).toBe(true);
    expect(effectiveValueFrom(roles, "dashboardJobHealth", false, { role: "delivery", at }, never)).toBe(false);
    expect(effectiveValueFrom(JSON.stringify([rule({ key: "inboundQuietDays", value: "9" })]), "inboundQuietDays", 3, { at }, never)).toBe(9);
    expect(effectiveValueFrom(JSON.stringify([rule({ key: "inboundQuietDays", value: "x" })]), "inboundQuietDays", 3, { at }, never)).toBe(3);
  });
  it("Shabbos and Yom Tov: notOnRest (Other's shape) is the same as never on Shabbos and Yom Tov", () => {
    const raw = JSON.stringify([rule({ notOnRest: true })]);
    expect(parseOptionRules(raw)[0].shabbos).toBe("never");
    expect(effectiveValueFrom(raw, "catalogTextMode", "pictures", { at }, never)).toBe("links");
    expect(effectiveValueFrom(raw, "catalogTextMode", "pictures", { at }, () => true)).toBe("pictures");
  });
  it("a switched-off rule, or a safety switch, never changes anything", () => {
    expect(effectiveValueFrom(JSON.stringify([rule({ on: false })]), "catalogTextMode", "pictures", { at }, never)).toBe("pictures");
    expect(effectiveValueFrom(JSON.stringify([rule({ key: "liveRefundsOn", value: true })]), "liveRefundsOn", false, { at }, never)).toBe(false);
  });
});
