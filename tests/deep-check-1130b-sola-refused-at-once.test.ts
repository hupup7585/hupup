import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 11:58 B5 (Z13 not fixed for posts at the same moment): 20 unsigned posts sent at once each found
   "no alert this hour" and each emailed the Owner. The hour is now claimed in one statement: one email. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
import { POST } from "@/app/api/sola/webhook/route";

describe("B5: refused Sola notices at the same moment", () => {
  it("20 unsigned posts at once: 20 refusals, 1 Owner email", async () => {
    process.env.SOLA_WEBHOOK_PIN = "pin";
    process.env.ADMIN_EMAIL = "owner@example.com";
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => POST(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams({ xInvoice: "HU-1001", xRefNum: `y${i}` }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } }))));
    expect(all.every((r) => r.status === 401)).toBe(true);
    expect(h.emails.filter((s) => s.includes("rejected"))).toHaveLength(1);
  });
});
