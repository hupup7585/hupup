import { describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): New Email (/admin/inbox/new?draft=... or ?forward=...) passed the address's number
   straight to the database; letters or 11+ digits gave an error page instead of "not found". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { getDraft } from "@/lib/inbox-folders";
import { getInboxEmail } from "@/lib/inbox";

describe("Admin deep audit: a bad draft or email number is simply not found", () => {
  it.each([Number("abc"), 0, -3, 1.5, 99_999_999_999])("%s", async (n) => {
    expect(await getDraft(n)).toBeNull();
    expect(await getInboxEmail(n)).toBeNull();
  });
  it("a good number that is not there is not found either", async () => {
    expect(await getDraft(12)).toBeNull();
    expect(await getInboxEmail(12)).toBeNull();
  });
});
