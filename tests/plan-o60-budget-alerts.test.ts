import { beforeEach, describe, expect, it, vi } from "vitest";

/* Plan O60 (Dec 3, 2026): one Owner email per service at 50%, 75% and 90% each month (off by default, as today). */
const h = vi.hoisted(() => ({ emails: [] as string[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.fail ? { sent: false } : (h.emails.push(subject), { sent: true })) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { dollarsOf, meters, runBudgetAlerts, stepReached } from "@/lib/budget-alerts";

const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
const now = new Date();
beforeEach(() => {
  h.emails = [];
  h.fail = false;
});

describe("plan O60: budget alerts", () => {
  it("off by default; the text budget is blank (none) or a dollar amount", async () => {
    expect(SETTING_DEFAULTS.budgetAlertsOn).toBe(false);
    expect(SETTING_DEFAULTS.textBudgetDollars).toBe("");
    const def = configDef("textBudgetDollars")!;
    expect(["", "25", "$25.50"].map((v) => validateConfig(def, v).ok)).toEqual([true, true, true]);
    expect(["0", "abc", "1.234"].map((v) => validateConfig(def, v).ok)).toEqual([false, false, false]);
    expect([dollarsOf(""), dollarsOf("$10"), dollarsOf("0")]).toEqual([null, 10, null]);
    expect(await runBudgetAlerts(now)).toBeNull();
  });
  it("steps: 50, 75, 90", () => {
    expect([stepReached(49, 100), stepReached(50, 100), stepReached(80, 100), stepReached(95, 100), stepReached(5, 0)]).toEqual([null, 50, 75, 90, null]);
  });
  it("texts: one email at each step reached, once a month; a failed email is tried again", async () => {
    await set("budgetAlertsOn", true);
    await set("textBudgetDollars", "0.05");
    const s = { textBudgetDollars: "0.05" };
    expect((await meters(s)).map((m) => m.id)).toEqual(["database", "emails", "texts"]);
    // 3 one-segment texts: about $0.034 of $0.05 = 67% -> the 50% step
    for (const sid of ["SM1", "SM2", "SM3"]) await db.insert(schema.messages).values({ direction: "out", contactPhone: "+18455550100", body: "Hi", twilioSid: sid, status: "sent" } as never);
    h.fail = true;
    expect(await runBudgetAlerts(now)).toEqual({ emailed: 0 });
    h.fail = false;
    expect(await runBudgetAlerts(now)).toEqual({ emailed: 1 });
    expect(h.emails).toEqual(["Hup Up Attractions: Texts this month (estimate) at 50%"]);
    expect(await runBudgetAlerts(now)).toEqual({ emailed: 0 });
    // a received text and an unsent one do not count
    await db.insert(schema.messages).values({ direction: "in", contactPhone: "+18455550100", body: "x", twilioSid: "SM4", status: "received" } as never);
    await db.insert(schema.messages).values({ direction: "out", contactPhone: "+18455550100", body: "x", status: "blocked" } as never);
    expect((await meters(s)).find((m) => m.id === "texts")!.used).toBeCloseTo(0.03, 2);
  });
});
