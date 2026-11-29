import { describe, expect, it, vi } from "vitest";
import { prerenderToNodeStream } from "react-dom/static";

/* Deep check Nov 29, 2026 05:58 (03:00 list T24): Bookkeeping with an impossible date, a huge account id or a wild
   year in the link shows the page with its usual range (it gave a 500). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireBooks: async () => ({ userId: null, role: "owner" }), requireAdmin: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }), currentStaff: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));

import BookkeepingPage from "@/app/admin/(app)/bookkeeping/page";

const render = async (sp: Record<string, string>) => {
  const el = await BookkeepingPage({ searchParams: Promise.resolve(sp) as never });
  // the tabs are async server components: a full prerender runs them (an error in one rejects)
  let failed: unknown = null;
  const { prelude } = await prerenderToNodeStream(el, { onError: (e) => { failed = e; } });
  let html = "";
  for await (const c of prelude) html += c;
  if (failed) throw failed;
  return html;
};

describe("T24: Bookkeeping link values", () => {
  for (const sp of [
    { tab: "gl", from: "2026-02-31", to: "2026-13-01", asOf: "2026-02-30", account: "99999999999" },
    { tab: "ledger", from: "2026-02-31", to: "2026-02-30" },
    { tab: "tax", year: "99999" },
    { tab: "people", year: "-5" },
    { tab: "reports", from: "2025-00-10" },
  ] as Record<string, string>[]) {
    it(`${JSON.stringify(sp)} does not fail`, async () => {
      await expect(render(sp)).resolves.toContain("data-bookkeeping");
    });
  }
});
