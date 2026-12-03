import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Plan O48 (Dec 3, 2026): email opens and clicks are kept only with the switch on (off by default, as today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { keepNotice, recentOpens } from "@/lib/email-events";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const opened = { type: "email.opened", data: { to: ["c@example.com"], subject: "Order #1 confirmed" } };

describe("plan O48: email read receipts", () => {
  it("off by default: an open is not kept; a bounce still is", async () => {
    expect(SETTING_DEFAULTS.emailReadReceiptsOn).toBe(false);
    expect(configDef("emailReadReceiptsOn")?.mode).toBe("edit");
    expect(await keepNotice("n1", opened)).toBe(0);
    expect(await keepNotice("n2", { type: "email.bounced", data: { to: "c@example.com" } })).toBe(1);
    expect((await db.select().from(schema.emailEvents)).map((r) => r.type)).toEqual(["email.bounced"]);
    expect(await recentOpens()).toEqual([]);
  });
  it("on: opens and clicks are kept and listed, once each", async () => {
    await saveSetting("emailReadReceiptsOn", true);
    clearSettingsCache();
    expect(await keepNotice("n3", opened)).toBe(1);
    expect(await keepNotice("n3", opened)).toBe(0);
    expect(await keepNotice("n4", { type: "email.clicked", data: { to: ["c@example.com"] } })).toBe(1);
    expect((await recentOpens()).map((r) => r.type).sort()).toEqual(["email.clicked", "email.opened"]);
  });
  it("System Status shows them only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/status/page.tsx", "utf8");
    expect(page).toContain("data-email-opens");
    expect(page).toMatch(/emailReadReceiptsOn === true;\s*if \(!on\) return null;/);
  });
});
