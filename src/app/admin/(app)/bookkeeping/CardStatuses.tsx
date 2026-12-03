import Link from "next/link";
import { and, desc, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cardStatusOf } from "@/lib/card-status-of";
import { word } from "@/lib/customer-words";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";
import { Card, Table } from "./ui";

/**
 * Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET) in Bookkeeping: every Sola card order of these dates with its card
 * status (Card Approved, Card Declined, Order Confirmed, in the Owner's words). Card Approved and Card Declined have no
 * money in the books; only Order Confirmed does.
 */
export default async function CardStatuses({ from, to }: { from: string; to: string }) {
  const rows = await db
    .select({ id: schema.orders.id, status: schema.orders.status, paymentResult: schema.orders.paymentResult, paidCents: schema.orders.paidCents, solaRefNum: schema.orders.solaRefNum, at: schema.orders.paymentResultAt })
    .from(schema.orders)
    .where(and(inArray(schema.orders.paymentResult, ["card_approved", "declined", "approved"]), sql`(${schema.orders.paymentResultAt} AT TIME ZONE 'America/New_York')::date BETWEEN ${from}::date AND ${to}::date`))
    .orderBy(desc(schema.orders.paymentResultAt), desc(sql`${schema.orders.id}`))
    .limit(300);
  // the books keep a confirmed card sale as Order Confirmed after the delivery and pickup too (the badge then shows
  // Delivered / Picked up as usual)
  const confirmedLater = (r: (typeof rows)[number]) => r.paymentResult === "approved" && Boolean(r.solaRefNum) && (r.status === "DELIVERED" || r.status === "PICKED_UP");
  const list = rows.map((r) => ({ ...r, card: cardStatusOf(r) ?? (confirmedLater(r) ? ("ORDER_CONFIRMED" as const) : null) })).filter((r) => r.card);
  const when = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
  return (
    <div data-card-statuses>
      <Card title="Card Statuses" note={`${word("status.CARD_APPROVED")}: Sola said approved, not in Sola's records yet (not in the books). ${word("status.CARD_DECLINED")}: declined, nothing paid. ${word("status.ORDER_CONFIRMED")}: found in Sola's records, paid and confirmed.`}>
        <Table
          head={["Date", "Booking", "Status", "Sola Reference"]}
          empty="No card orders in this range."
          rows={list.map((r) => [when(r.at), <Link key={r.id} className="text-navy underline" href={orderPath(r.id)}>Order Number {orderNumber(r.id)}</Link>, <span key="s" data-card-status={r.card}>{word(`status.${r.card}`)}</span>, r.solaRefNum ?? "—"])}
        />
      </Card>
    </div>
  );
}
