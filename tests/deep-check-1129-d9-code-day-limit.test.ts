import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D9 (security) and Abraham's decision (Nov 29, 2026, 3:08 PM; line corrected 3:16 PM): after 20 wrong sign-in code
   tries in a day the code way is locked for 24 hours from that moment, and the screen says exactly "Too many tries.
   Please try again in 24 hours." Only the code way is blocked: password sign-in still works. Before the fix an
   hour of guessing from an unknown browser compared 300 guesses (about 7,200 a day). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "6.6.6.6", "user-agent": "UA" }), cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordLogin, sendLoginCode, sendLoginEmailCode, verifyLoginCode } from "@/lib/auth";

const SARA = "(845) 777-0102";
const PW = "a-long-test-password-123";
const LINE = "Too many tries. Please try again in 24 hours.";
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18457770102", role: "secretary", active: true, email: "sara@example.com", passwordHash: await hashPassword(PW) });
});
const ageLockout = (hours: number) => db.execute(sql`UPDATE audit_log SET created_at = created_at - make_interval(mins => ${Math.round(hours * 60)}) WHERE action = 'login.code_day_lockout'`);

describe("D9: sign-in code guessing has a daily limit", () => {
  it("an hour of guessing: 20 wrong tries per channel, then Abraham's line; codes neither sent nor checked", async () => {
    let compared = 0;
    let refused = 0;
    const lines = new Set<string>();
    for (let window = 0; window < 6; window++) {
      for (const via of ["sms", "email"] as const) {
        for (let c = 0; c < 5; c++) {
          const r = via === "sms" ? await sendLoginCode(SARA) : await sendLoginEmailCode(SARA);
          if (!r.ok) {
            refused++;
            lines.add(r.message);
            continue;
          }
          for (let t = 0; t < 5; t++) {
            const v = await verifyLoginCode(SARA, String(100000 + compared), false, via);
            if (v.error === "Incorrect code. Try again.") compared++;
            else if (v.error === LINE) lines.add(v.error);
          }
        }
      }
      await db.execute(sql`UPDATE login_codes SET created_at = created_at - interval '11 minutes'`); // ten minutes pass
    }
    expect(compared).toBe(38); // the 20th wrong try on each channel already answers with the lockout line; before: 300
    expect(refused).toBeGreaterThan(0);
    expect([...lines]).toEqual([LINE]);
  }, 60_000);

  it("only the code way is blocked: password sign-in still works during the lockout", async () => {
    const r = await passwordLogin(SARA, PW, false);
    expect(r.ok).toBe(true);
  });

  it("24 hours from the lockout moment: still locked at 23 hours, codes work again after 24", async () => {
    await db.execute(sql`UPDATE login_codes SET created_at = created_at - interval '2 hours'`); // the tries are old, the lockout counts
    await ageLockout(23);
    expect((await sendLoginCode(SARA)).message).toBe(LINE);
    await ageLockout(1.1);
    expect((await sendLoginCode(SARA)).ok).toBe(true);
    const rows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "login.code_day_lockout"));
    expect(rows.length).toBe(2); // one lockout per channel (text, email), each logged
  });
});
