import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Payments question 5 (built Dec 3, 2026, Off = today): "Every Void Waits for the Owner". The system's own Sola voids
   go through autoSolaVoid; with the switch On, Sola is never asked and the caller's "could NOT be voided" path emails
   the Owner. A void staff start in Admin is unchanged. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { VOID_WAITS_MESSAGE, autoSolaVoid } from "@/lib/sola-phonepay";

const sola = () => {
  const sent: Record<string, string>[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ xResult: "A", xStatus: "Approved" })))) as unknown as typeof fetch;
  return { f, sent };
};

beforeEach(() => {
  h.s = {};
  process.env.SOLA_API_KEY = "sola_sandbox_key";
});

describe("Every Void Waits for the Owner", () => {
  it("is Off by default and in Admin (Payments)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).everyVoidWaitsForOwner).toBe(false);
    expect(configDefs().find((d) => d.key === "everyVoidWaitsForOwner")).toMatchObject({ group: "Payments", label: "Every Void Waits for the Owner" });
  });

  it("Off (today): the void is sent to Sola as before", async () => {
    const { f, sent } = sola();
    expect(await autoSolaVoid("REF-1", f, 5)).toEqual({ ok: true, error: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ xRefNum: "REF-1" });
  });

  it("On: Sola is never asked; refused like a void that did not go through, and written in the activity log", async () => {
    h.s = { everyVoidWaitsForOwner: true };
    const { f, sent } = sola();
    expect(await autoSolaVoid("REF-2", f, 6)).toEqual({ ok: false, error: VOID_WAITS_MESSAGE });
    expect(sent).toHaveLength(0);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "payment.auto_void_waits"));
    expect(log.map((l) => [l.entityId, (l.after as { solaRef: string }).solaRef])).toEqual([["6", "REF-2"]]);
  });

  it("every automatic void goes through it; only the staff void in Admin calls Sola's void directly", () => {
    const pp = readFileSync("src/lib/sola-phonepay.ts", "utf8");
    expect(pp.match(/[^o]solaVoid\(/g)?.length).toBe(2); // its own definition, and the one call inside autoSolaVoid
    expect(pp).toContain("if (!waits) return solaVoid(refNum, fetcher);");
    expect(pp.match(/await autoSolaVoid\(/g)?.length).toBe(2); // wrong amount, unclear after a link payment
    expect(readFileSync("src/lib/hangup-checks.ts", "utf8")).toContain("autoSolaVoid(a.solaRef");
    expect(readFileSync("src/lib/stripe-backup.ts", "utf8")).toContain("autoSolaVoid(solaRef");
    for (const f of ["src/lib/hangup-checks.ts", "src/lib/stripe-backup.ts"]) expect(readFileSync(f, "utf8")).not.toMatch(/[^o]solaVoid\(/);
    expect(readFileSync("src/app/api/admin/sola/void/route.ts", "utf8")).toContain("solaVoid(ref)");
  });
});
