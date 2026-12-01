import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30, 2026 17:58 D23: with SOLA_WEBHOOK_PIN unset, every post to /api/sola/webhook (anyone can post)
   emailed the Owner. As B5: at most one email an hour; every post still answers 503 and is logged. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
import { POST } from "@/app/api/sola/webhook/route";

describe("D23: Sola notices with no PIN set", () => {
  it("20 posts at once: 20 answers 503, 1 Owner email", async () => {
    delete process.env.SOLA_WEBHOOK_PIN;
    process.env.ADMIN_EMAIL = "owner@example.com";
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => POST(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams({ xInvoice: "HU-1001", xRefNum: `z${i}` }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } }))));
    expect(all.every((r) => r.status === 503)).toBe(true);
    expect(h.emails.filter((s) => s.includes("could not be checked"))).toHaveLength(1);
  });
});
