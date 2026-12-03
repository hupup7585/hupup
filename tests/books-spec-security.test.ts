import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";

/*
 * Books Spec P5-36 (Dec 3, 2026): the nine financial security tests. Each one names the test file that proves it and
 * the test inside it that must stay; removing or renaming that proof fails here. Test 9 is also checked directly:
 * taking a tick away stops the person on the very next request (nothing is remembered between requests), and a
 * refund request someone left waiting does nothing until the Owner approves it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { canUseBooks, canWriteBooks } from "@/lib/books";

const PROOF: { n: number; what: string; file: string; has: (string | RegExp)[] }[] = [
  { n: 1, what: "a customer checkout is recorded once", file: "tests/item9-webhooks-idempotent.test.ts", has: ["the same approved notice twice", "counted once"] },
  { n: 2, what: "no extra charge nobody allowed", file: "tests/books-spec-p0-8-no-bypass.test.ts", has: [/chargeSavedCard/, 'can\\(me, "action:charge"\\)'] },
  { n: 2, what: "a saved card is never charged twice", file: "tests/card-statuses-saved-card.test.ts", has: ["no second charge"] },
  { n: 3, what: "every refund waits for the Owner's approval", file: "tests/books-spec-refund-approval.test.ts", has: ["anyone else must send a request", "refunds nothing"] },
  { n: 4, what: "a refund is never made twice", file: "tests/books-spec-refund-approval.test.ts", has: ["refunds the exact amount once", "no retry by itself"] },
  { n: 4, what: "a refund notice and Admin's refund are one refund", file: "tests/s25-stripe-refund-race.test.ts", has: ["counted once"] },
  { n: 5, what: "no hidden bypass (API, webhook, job)", file: "tests/books-spec-p0-8-no-bypass.test.ts", has: ["no API route, webhook or scheduled job refunds or charges"] },
  { n: 6, what: "time and worker records never become payroll", file: "tests/books-spec-p2-55-worker-records.test.ts", has: ["pays nothing"] },
  { n: 7, what: "insurance reminders never renew or pay", file: "tests/books-spec-p2-records.test.ts", has: ["nothing renews"] },
  { n: 8, what: "disputes record no settlement or write-off", file: "tests/books-spec-p2-23-disputed-charges.test.ts", has: ["books nothing", "makes no refund, credit or entry"] },
  { n: 9, what: "permissions are read on every request", file: "tests/roles-permissions.test.ts", has: ["puts a person's own changes on top of the role"] },
];

describe("Books Spec P5-36: the nine financial security tests", () => {
  for (const p of PROOF)
    it(`test ${p.n}, ${p.what}: proved in ${p.file}`, () => {
      expect(existsSync(p.file)).toBe(true);
      const s = readFileSync(p.file, "utf8");
      for (const h of p.has) expect(s).toMatch(h);
    });
  it("all nine are covered", () => {
    expect([...new Set(PROOF.map((p) => p.n))].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("test 9: taking the tick away stops the person on the next request", async () => {
    const id = (await db.insert(schema.adminUsers).values({ name: "Revoked Bk", phone: "+18455550499", role: "secretary" }).returning())[0].id;
    const p = { userId: id, role: "secretary" };
    await db.insert(schema.userPermissionOverrides).values([
      { userId: id, permission: "/admin/bookkeeping", allowed: true },
      { userId: id, permission: "action:booksWrite", allowed: true },
    ] as never);
    expect([await canUseBooks(p), await canWriteBooks(p)]).toEqual([true, true]);
    await db.delete(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, id), eq(schema.userPermissionOverrides.permission, "action:booksWrite")));
    expect([await canUseBooks(p), await canWriteBooks(p)]).toEqual([true, false]);
    await db.delete(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, id));
    expect(await canUseBooks(p)).toBe(false);
  });
  it("test 9: a waiting refund request is approved only by the Owner, at the moment of approval", () => {
    const s = readFileSync("src/lib/refund-requests.ts", "utf8");
    expect(s).toMatch(/s\.role !== "owner"/);
    expect(s).toMatch(/eq\(schema\.refundRequests\.status, "pending"\)/);
  });
});
