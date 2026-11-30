import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/* Deep check Nov 29, 2026 05:58 (03:00 list T23): a value given twice in the address bar (?invoice=a&invoice=b,
   ?e=a&e=b) reaches the page as a list; /paid and /unsubscribe failed with a 500. The first value is used. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import Paid from "@/app/paid/page";
import UnsubscribePage from "@/app/unsubscribe/page";
import { orderNumber } from "@/lib/orders";
import { firstParams } from "@/lib/filter-params";

let id = 0;
beforeAll(async () => {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-02-01", pickupDate: "2027-02-02", subtotalCents: 5000, totalCents: 5000 } as never).returning();
  id = o.id;
});

describe("T23: a value given twice", () => {
  it("firstParams keeps the first value", () => {
    expect(firstParams({ a: ["1", "2"], b: "3", c: undefined })).toEqual({ a: "1", b: "3", c: undefined });
  });
  it("/paid?invoice=a&invoice=b&xRefNum=x&xRefNum=y renders (no 500)", async () => {
    const inv = `HU-${orderNumber(id)}`;
    const html = renderToStaticMarkup(await Paid({ searchParams: Promise.resolve({ invoice: [inv, "HU-9"], xResult: ["D", "A"], xRefNum: ["x", "y"] }) as never }));
    expect(html).toContain("Payment Did Not Go Through");
  });
  it("/unsubscribe?e=a&e=b renders (no 500)", async () => {
    const html = renderToStaticMarkup(await UnsubscribePage({ searchParams: Promise.resolve({ e: ["a@example.com", "b@example.com"], s: ["x", "y"] }) as never }));
    expect(html.length).toBeGreaterThan(0);
  });
});
