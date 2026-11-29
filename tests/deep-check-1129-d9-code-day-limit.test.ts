import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D9 (security): sign-in code guesses are capped per day (20 tries in 24 hours per channel).
   Before the fix an hour of guessing from an unknown browser compared 300 guesses (about 7,200 a day). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "6.6.6.6", "user-agent": "UA" }), cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendLoginCode, sendLoginEmailCode, verifyLoginCode } from "@/lib/auth";

const SARA = "(845) 777-0102";
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18457770102", role: "secretary", active: true, email: "sara@example.com" });
});

describe("D9: sign-in code guessing has a daily limit", () => {
  it("an hour of guessing: at most 20 tries a day on each channel; then no more codes until a day has passed", async () => {
    let compared = 0;
    let refused = 0;
    for (let window = 0; window < 6; window++) {
      for (const via of ["sms", "email"] as const) {
        for (let c = 0; c < 5; c++) {
          const r = via === "sms" ? await sendLoginCode(SARA) : await sendLoginEmailCode(SARA);
          if (!r.ok) {
            refused++;
            continue;
          }
          for (let t = 0; t < 5; t++) {
            const v = await verifyLoginCode(SARA, String(100000 + compared), false, via);
            if (v.error === "Incorrect code. Try again.") compared++;
          }
        }
      }
      await db.execute(sql`UPDATE login_codes SET created_at = created_at - interval '11 minutes'`); // ten minutes pass
    }
    expect(compared).toBe(40); // before the fix: 300
    expect(refused).toBeGreaterThan(0);
    // a day later codes can be requested again
    await db.execute(sql`UPDATE login_codes SET created_at = created_at - interval '25 hours'`);
    expect((await sendLoginCode(SARA)).ok).toBe(true);
  }, 60_000);
});
