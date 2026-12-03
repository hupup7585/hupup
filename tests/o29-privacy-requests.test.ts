import { describe, expect, it, vi } from "vitest";

/* O29 (Phase 1): the privacy request log. Off by default; it only logs (audit log, never edited) and deletes nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { addPrivacyRequest, checkRequest, listPrivacyRequests, markPrivacyRequestDone } from "@/lib/privacy-requests";

describe("O29 privacy request log", () => {
  it("off by default, Owner only, and the actions refuse while off", () => {
    expect(SETTING_DEFAULTS.privacyRequestLogOn).toBe(false);
    expect(SETTING_DEFAULTS.privacyRequestDueDays).toBe("45");
    const actions = readFileSync("src/app/admin/(app)/privacy-requests/actions.ts", "utf8");
    expect(actions.match(/requireOwner\(PAGE\)/g)?.length).toBe(2);
    expect(actions.match(/privacyRequestLogOn !== true/g)?.length).toBe(2);
    const lib = readFileSync("src/lib/privacy-requests.ts", "utf8");
    expect(lib).not.toMatch(/\.delete\(|\.update\(/);
  });
  it("checks the entry", () => {
    expect(checkRequest({ name: "", contact: "x", kind: "copy", receivedOn: "2026-12-01" })).toMatch(/name/);
    expect(checkRequest({ name: "A", contact: "x", kind: "other", receivedOn: "2026-12-01" })).toMatch(/asked for/);
    expect(checkRequest({ name: "A", contact: "x", kind: "copy", receivedOn: "soon" })).toMatch(/date/);
  });
  it("logs, shows due and overdue, and marks done", async () => {
    const a = await addPrivacyRequest({ name: "Test Person", contact: "+15550000029", kind: "copy", receivedOn: "2026-10-01" }, 1);
    await new Promise((r) => setTimeout(r, 2));
    const b = await addPrivacyRequest({ name: "Second", contact: "x@example.com", kind: "stop", receivedOn: "2026-12-01" }, 1);
    let list = await listPrivacyRequests(45, new Date("2026-12-03T12:00:00Z"));
    const ra = list.find((r) => r.id === a)!;
    expect(ra).toMatchObject({ dueOn: "2026-11-15", overdue: true, doneAt: null });
    expect(list.find((r) => r.id === b)).toMatchObject({ dueOn: "2027-01-15", overdue: false });
    await markPrivacyRequestDone(a, "Sent by email", 1);
    list = await listPrivacyRequests(45, new Date("2026-12-03T12:00:00Z"));
    expect(list.find((r) => r.id === a)).toMatchObject({ overdue: false, doneNote: "Sent by email" });
  });
  it("audit Dec 3, 2026: numbers never repeat; done only for a logged request, and only once", async () => {
    const ids = await Promise.all([1, 2, 3, 4, 5].map((i) => addPrivacyRequest({ name: `P${i}`, contact: "x", kind: "copy", receivedOn: "2026-12-01" }, 1)));
    expect(new Set(ids).size).toBe(5);
    await expect(markPrivacyRequestDone("PR-NOPE", "", 1)).rejects.toThrow(/not in the log/);
    await markPrivacyRequestDone(ids[0], "done", 1);
    await expect(markPrivacyRequestDone(ids[0], "again", 1)).rejects.toThrow(/already/);
  });
});
