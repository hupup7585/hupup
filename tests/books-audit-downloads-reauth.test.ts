import { beforeAll, describe, expect, it, vi } from "vitest";

/* Books audit Dec 3, 2026 (main's note on EA-3): the Books downloads ask for the password again like the other Admin
   downloads, only while All Settings, reauthOn is On (Off = as today, no extra step). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const me = { userId: null as number | null, sessionId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";

const ROUTES = ["month-end", "disaster-export", "files-backup", "export", "year-end"] as const;

beforeAll(async () => {
  me.userId = (await db.insert(schema.adminUsers).values({ name: "Owner", phone: "+18455550100", role: "owner" } as never).returning())[0].id;
  // signed in two hours ago
  me.sessionId = (await db.insert(schema.adminSessions).values({ userId: me.userId, method: "password", tokenHash: "t1", expiresAt: new Date(Date.now() + 86_400_000), createdAt: new Date(Date.now() - 2 * 3_600_000) } as never).returning())[0].id;
});

const get = async (r: (typeof ROUTES)[number]) => {
  const mod = (await import(`@/app/api/admin/books/${r}/route`)) as { GET: (req: Request) => Promise<Response> };
  return mod.GET(new Request(`http://x/api/admin/books/${r}?from=2026-11-01&to=2026-11-30&report=entries`));
};

describe("Books downloads and the password again", () => {
  it("Off (today): no extra step", async () => {
    for (const r of ROUTES) expect((await get(r)).status, r).not.toBe(303);
  });
  it("On: each Books download goes to the confirm page first and comes back to itself", async () => {
    await saveSetting("reauthOn" as never, true as never, null);
    for (const r of ROUTES) {
      const res = await get(r);
      expect(res.status, r).toBe(303);
      const to = new URL(res.headers.get("Location")!);
      expect(to.pathname).toBe("/admin/confirm");
      expect(to.searchParams.get("next")).toContain(`/api/admin/books/${r}`);
    }
  });
});
