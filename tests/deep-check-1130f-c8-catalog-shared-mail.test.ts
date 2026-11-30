import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C8: the catalog auto-reply's "same domain" rule missed shared mail services, so one user there
   could have the catalog emailed to another user of the same service. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { catalogReplyAllowed } from "@/lib/inbox";

describe("C8: another person on a shared mail service is never the same sender", () => {
  it.each(["sbcglobal.net", "ymail.com", "yahoo.co.uk", "hotmail.co.uk", "gmx.de", "fastmail.com", "cox.net", "hvc.rr.com"])("%s", (d) => {
    expect(catalogReplyAllowed(`victim@${d}`, `attacker@${d}`)).toBe(false);
  });
  it("a school's own mail server still counts as the same sender", () => {
    expect(catalogReplyAllowed("dov@school.org", "bounces+123@mail.school.org")).toBe(true);
  });
});
