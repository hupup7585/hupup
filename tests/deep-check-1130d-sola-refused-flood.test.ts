import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z13: anyone on the internet could post unsigned notices to /api/sola/webhook and each one
   emailed the Owner. The email goes out at most once an hour; every refused notice is still answered 401. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
import { POST } from "@/app/api/sola/webhook/route";

describe("Z13: refused Sola notices", () => {
  it("20 unsigned posts: 20 refusals, 1 Owner email", async () => {
    process.env.SOLA_WEBHOOK_PIN = "pin";
    process.env.ADMIN_EMAIL = "owner@example.com";
    for (let i = 0; i < 20; i++) {
      const r = await POST(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams({ xInvoice: "HU-1001", xRefNum: `x${i}` }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } }));
      expect(r.status).toBe(401);
    }
    expect(h.emails.filter((s) => s.includes("rejected"))).toHaveLength(1);
  });
});
