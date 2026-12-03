import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan CR-20-2 (approved Dec 3, 2026): Pause Automatic Messages on an order (messagePauseOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireStaff: async () => ({ userId: null, role: "secretary" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { isPaused, pausedOrders, skipPaused } from "@/lib/message-pause";
import { setMessagePauseAction } from "@/app/admin/(app)/orders/[id]/message-pause-actions";

let order = 0;
const form = (pause: boolean) => {
  const f = new FormData();
  f.set("orderId", String(order));
  f.set("pause", pause ? "1" : "0");
  return f;
};
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};

beforeAll(async () => {
  order = (await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 1, totalCents: 1 } as never).returning())[0].id;
});

describe("CR-20-2 pause automatic messages", () => {
  it("Off by default: the button is refused and nothing is skipped", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).messagePauseOn).toBe(false);
    expect(await run(() => setMessagePauseAction(form(true)))).toMatch(/turned off in Settings/);
    expect(await skipPaused({}, order, "review_request")).toBe(false);
  });
  it("On: pause and resume are logged; a paused order is skipped once-logged; resume sends again", async () => {
    await saveSetting("messagePauseOn" as never, true as never, null);
    expect(await run(() => setMessagePauseAction(form(true)))).toMatch(/paused for this order/);
    expect(await run(() => setMessagePauseAction(form(true)))).toMatch(/No changes/);
    expect(await isPaused(order)).toBe(true);
    expect((await pausedOrders([order, order + 999])).has(order)).toBe(true);
    const st = { messagePauseOn: true };
    expect(await skipPaused(st, order, "review_request")).toBe(true);
    expect(await skipPaused(st, order, "review_request")).toBe(true);
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.message_skipped_paused"))).toHaveLength(1);
    expect(await skipPaused({}, order, "review_request")).toBe(false);
    expect(await run(() => setMessagePauseAction(form(false)))).toMatch(/back on/);
    expect(await skipPaused(st, order, "review_request")).toBe(false);
  });
  it("the two automatic senders check it", () => {
    expect(readFileSync("src/lib/own-triggers.ts", "utf8")).toMatch(/skipPaused\(/);
    expect(readFileSync("src/lib/review-requests.ts", "utf8")).toMatch(/skipPaused\(/);
  });
});
