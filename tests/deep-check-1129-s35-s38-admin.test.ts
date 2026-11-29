import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026: small Admin fixes.
 * S35 the Tasks month view with a month that doesn't exist (?m=2026-13) shows this month, never an error page.
 * S36 ids of 11+ digits answer "not found" in the voicemail audio, spoken answer, inbox file and music routes (they
 *     reached the database and gave a server error); the task page, the tasks project filter, Mark as test and the
 *     driver's template text also check the id.
 * S37 the driver's template text takes only a key of the approved list ("constructor" is not one).
 * S38 "Sign out other devices" marks those devices signed out on the sign-in log. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  currentStaff: async () => ({ userId: 1, role: "owner", name: "Owner", phone: "+18455550100", sessionId: 1 }),
  requireStaff: async () => ({ userId: 1, role: "owner", name: "Owner", phone: "+18455550100", sessionId: 1 }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { GET as voicemailAudio } from "@/app/api/admin/voicemail/[id]/audio/route";
import { GET as spoken } from "@/app/api/admin/spoken/[id]/route";
import { GET as inboxFile } from "@/app/api/admin/inbox/file/[id]/route";
import { GET as music } from "@/app/api/admin/music/[id]/route";
import { sendTemplateAction } from "@/app/admin/deliveries/actions";

const big = "123456789012"; // 12 digits: past the largest id the database can hold
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = new Request("https://hupup.example/x");

describe("deep check Nov 29 S36: 11+ digit ids are 'not found', never a server error", () => {
  it("voicemail audio, spoken answer, inbox file and music", async () => {
    for (const h of [voicemailAudio, spoken, inboxFile, music]) {
      const r = await h(req, ctx(big));
      expect(r.status).toBe(404);
    }
  });
});

describe("deep check Nov 29 S37: the driver's template text", () => {
  it("a key that is not on the approved list is refused, never looked up on the object", async () => {
    const r = await sendTemplateAction(1, "constructor" as never);
    expect(r).toEqual({ ok: false, message: "Choose an approved message." });
  });
});

describe("deep check Nov 29 S35 + S38 (source)", () => {
  it("S35: only months 01 to 12 are read from the address", () => {
    const src = readFileSync("src/app/admin/tasks/page.tsx", "utf8");
    expect(src).toContain("/^\\d{4}-(0[1-9]|1[0-2])$/.test(m");
    const re = /^\d{4}-(0[1-9]|1[0-2])$/;
    expect(["2026-13", "2026-00", "2026-1"].some((m) => re.test(m))).toBe(false);
    expect(re.test("2026-12")).toBe(true);
  });
  it("S38: the sessions signed out are marked on the sign-in log by their token", () => {
    const src = readFileSync("src/app/admin/(app)/account/actions.ts", "utf8");
    expect(src).toContain("inArray(schema.signIns.tokenHash, gone.map((g) => g.tokenHash))");
  });
});
