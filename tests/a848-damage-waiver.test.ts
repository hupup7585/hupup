import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { waiverCents, waiverReady, waiverRules } from "@/lib/damage-waiver";

/* A848 (msg-other, Dec 3, 2026): damage waiver rules only; Off; money waits for the Owner; not connected to prices. */
const ready = { damageWaiverOn: true, damageWaiverPercent: "8", damageWaiverCoverDollars: "500", damageWaiverWordsDraft: "Covers accidental damage up to $500.", damageWaiverWordsApproved: true };

describe("A848 damage waiver", () => {
  it("Off and empty by default: no amount", () => {
    expect(SETTING_DEFAULTS.damageWaiverOn).toBe(false);
    expect(SETTING_DEFAULTS.damageWaiverPercent).toBe("");
    expect(waiverCents(50000, waiverRules(SETTING_DEFAULTS as never))).toBe(0);
  });
  it("only with the switch, a percent, a cover limit and approved words", () => {
    expect(waiverReady(waiverRules(ready))).toBe(true);
    expect(waiverCents(43750, waiverRules(ready))).toBe(3500);
    expect(waiverCents(43750, waiverRules({ ...ready, damageWaiverWordsApproved: false }))).toBe(0);
    expect(waiverCents(43750, waiverRules({ ...ready, damageWaiverCoverDollars: "" }))).toBe(0);
    expect(waiverCents(43750, waiverRules({ ...ready, damageWaiverPercent: "60" }))).toBe(0);
    expect(waiverCents(-5, waiverRules(ready))).toBe(0);
  });
  it("Admin rules check the values (the percent setting is Main row 24's, shared)", () => {
    expect(validateConfig(configDef("damageWaiverPercent")!, "8")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("damageWaiverPercent")!, "60")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("damageWaiverCoverDollars")!, "$500")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("damageWaiverCoverDollars")!, "lots")).toMatchObject({ ok: false });
  });
  it("this cover-and-words helper is not connected to prices, checkout, invoices or payments (the order line is Main row 24's rule-types/damage-waiver)", () => {
    const users = execSync("grep -rlF \"@/lib/damage-waiver\" src --include=*.ts --include=*.tsx || true", { encoding: "utf8" }).trim().split("\n").filter((f) => f && !f.endsWith(".generated.ts"));
    expect(users).toEqual([]);
    expect(readFileSync("src/lib/damage-waiver.ts", "utf8")).toContain("NOT\n * connected to prices");
  });
});
