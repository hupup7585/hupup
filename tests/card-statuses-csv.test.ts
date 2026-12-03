import { describe, expect, it, vi } from "vitest";

/* Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET) in the Orders list's Download CSV: the payment result column said
   nothing for a Card Approved order (only Paid / Declined). It now says Card Approved, in the Owner's words; the
   status filter (Card Approved, Card Declined, Order Confirmed) carries into the file as on the page. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { db, schema } from "@/lib/db";
import { GET } from "@/app/api/admin/orders.csv/route";

describe("Download CSV and card statuses", () => {
  it("Card Approved shows in the payment result column; the card filters carry into the file", async () => {
    const base = { channel: "WEB" as const, eventDate: "2027-04-02", pickupDate: "2027-04-03", subtotalCents: 1000, totalCents: 1000 };
    await db.insert(schema.orders).values([
      { ...base, status: "PENDING_PAYMENT" as const, paymentResult: "card_approved", paymentResultAt: new Date() },
      { ...base, status: "PENDING_PAYMENT" as const, paymentResult: "declined", paymentResultAt: new Date() },
      { ...base, status: "CONFIRMED" as const, paymentResult: "approved", paymentResultAt: new Date(), paidCents: 1000, solaRefNum: "555001" },
    ]);
    const csv = async (q: string) => (await (await GET(new Request(`http://x/api/admin/orders.csv?${q}`))).text()).trim().split("\n");
    const all = (await csv("status=ALL")).join("\n");
    expect(all).toContain("Card Approved");
    expect(all).toContain("Declined");
    expect(all).toContain("Paid");
    expect(await csv("status=CARD_APPROVED")).toHaveLength(2); // the header and one order
    expect((await csv("status=CARD_APPROVED"))[1]).toContain("Card Approved");
    expect(await csv("status=CARD_DECLINED")).toHaveLength(2);
    expect(await csv("status=ORDER_CONFIRMED")).toHaveLength(2);
  });
});
