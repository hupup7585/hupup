import { describe, expect, it, vi } from "vitest";

/*
 * Deep check W-02 (Dec 2, 2026): a texting app's link preview must not count as the customer opening a payment link.
 * Admin "payLinkRealOpenOnly", default Off = today (any open counts). On: preview robots change nothing, and the hold
 * steps run only from the page's small script once the page is really on screen (POST /pay/[id]/seen).
 */
process.env.AUTH_SECRET ??= "test-secret-w02";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/payments-closed", async (orig) => ({ ...(await orig<object>()), paymentsClosed: async () => null }));

import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { payToken } from "@/lib/rental-terms";
import { saveSetting } from "@/lib/settings";
import { isPreviewBot, realOpenOnly } from "@/lib/pay-link-open";
import { POST } from "@/app/pay/[orderId]/seen/route";

const IMESSAGE = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

async function order() {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", holdExpiresAt: new Date(Date.now() + 10 * 60_000) }).returning();
  return o.id;
}
const opened = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].linkOpenedAt;
const post = (id: number, ua: string, t = payToken(id), mode = "page") =>
  POST(new Request(`http://x/pay/${id}/seen`, { method: "POST", headers: { "user-agent": ua, "content-type": "application/json" }, body: JSON.stringify({ t, mode }) }), { params: Promise.resolve({ orderId: String(1000 + id) }) });

describe("W-02: link previews do not count as opening the payment link", () => {
  it("knows the preview robots (iPhone Messages, WhatsApp, no name) and lets a real phone through", () => {
    expect(isPreviewBot(IMESSAGE)).toBe(true);
    expect(isPreviewBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isPreviewBot("")).toBe(true);
    expect(isPreviewBot(IPHONE)).toBe(false);
  });

  it("Off (default, today): the switch is off and the seen call changes nothing", async () => {
    expect(await realOpenOnly()).toBe(false);
    const id = await order();
    expect((await post(id, IPHONE)).status).toBe(200);
    expect(await opened(id)).toBeNull();
  });

  it("On: a preview robot changes nothing; a wrong link is refused; a real open counts once", async () => {
    await saveSetting("payLinkRealOpenOnly" as never, true as never);
    const id = await order();
    await post(id, IMESSAGE);
    expect(await opened(id)).toBeNull();
    expect((await post(id, IPHONE, "wrong")).status).toBe(404);
    expect(await opened(id)).toBeNull();
    await post(id, IPHONE);
    const first = await opened(id);
    expect(first).toBeInstanceOf(Date);
    await post(id, IPHONE);
    expect((await opened(id))!.getTime()).toBe(first!.getTime());
    await saveSetting("payLinkRealOpenOnly" as never, false as never);
  });

  it("the page skips every hold step on opening while the switch is on, and keeps today's steps while it is off", () => {
    const src = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(src).toContain("if (rules && !defer) await keepHoldWhileActive(");
    // B-20 (Payments): with a deposit line the hold step waits for the deposit choice; otherwise the same as before
    expect(src).toMatch(/if \((?:!depositLine && )?rules && !defer\) await holdForCardPage\(/);
    expect(src).toContain("if (!defer && closed.until) await holdRefusedLinkForShabbes(");
    expect(src).toContain("if (!defer) {\n    const { reopenRefusedShabbesLink");
    expect(src).toContain("data-preview-bot");
  });
});
