"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

const recent = new Map<string, number[]>();
/** W3: start a gift card purchase and go to the Sola card page. Nothing is charged here; Off = nothing happens. */
export async function buyGiftCardAction(fd: FormData) {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const G = await import("@/lib/gift-card-sale");
  const back = (m: string): never => redirect(`/gift-cards?m=${encodeURIComponent(m)}`);
  if (!G.giftWords(s)) redirect("/");
  // at most 5 tries an hour from one place (a bot cannot fill the list)
  const ip = (await import("@/lib/safety-rules")).ipOf(await headers()) ?? "unknown";
  const now = Date.now();
  const mine = (recent.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (mine.length >= 5) back("Please call us to buy more gift cards.");
  recent.set(ip, [...mine, now]);
  let link: string | null = null;
  try {
    const sale = await G.startGiftSale(Object.fromEntries(fd.entries()), s);
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [row] = await db.select().from(schema.giftCardSales).where(eq(schema.giftCardSales.id, sale.id)).limit(1);
    link = await G.giftPayLink(row);
  } catch (e) {
    if (!(e instanceof G.GiftSaleError)) throw e;
    back(e.message);
  }
  if (!link) back("not-ready");
  redirect(link!);
}
