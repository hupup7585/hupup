import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";

export const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
export const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
export const caller = (sid: string, from: string) => (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from });

let pid = 0;
export async function product() {
  if (pid) return pid;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 15000, quantity: 5, active: true }).returning())[0].id;
  return pid;
}
export async function pendingOrder(date: string, sid: string, total = 15000, customerId?: number) {
  const r = await reserveItem({ orderId: null, productId: await product(), qty: 1, eventDate: date, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: total, subtotalCents: total, ...(customerId ? { customerId } : {}) }).where(eq(schema.orders.id, r.orderId));
  return r.orderId;
}
export const solaRows = (rows: Record<string, string>[], opts: { failAfter?: number } = {}) => {
  let n = 0;
  return (async (_u: string, init: { body: string }) => {
    n++;
    if (opts.failAfter !== undefined && n > opts.failAfter) throw new Error("Sola down");
    const cmd = JSON.parse(init.body).xCommand;
    return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : rows }));
  }) as unknown as typeof fetch;
};
