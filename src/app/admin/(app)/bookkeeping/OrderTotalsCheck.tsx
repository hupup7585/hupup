import Link from "next/link";
import { reconcileOrders } from "@/lib/order-reconcile";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";
import { formatMoney } from "@/lib/money";
import { Card, Table } from "./ui";
import { recordMissingInBooksAction } from "./actions";

const CHECK_LABEL = { total: "Total", refund: "Refund", books: "Books" } as const;

/** LONG LIST item 6 (Dec 3, 2026): every booking checked, read only; each one that does not add up is listed. */
export default async function OrderTotalsCheck() {
  const list = await reconcileOrders();
  return (
    <div data-order-totals-check>
      <Card title="Order Totals Check" note="Every booking: rentals + delivery + sales tax + services is the total, refunds are never more than paid, and what the order says is paid is what the books have. Read only: nothing is changed here.">
        <Table
          head={["Booking", "Check", "Should Be", "Is", "What Is Wrong", ""]}
          empty="Every booking adds up."
          rows={list.map((m) => [<Link key={`${m.id}-${m.check}`} className="text-navy underline" href={orderPath(m.id)}>Order Number {orderNumber(m.id)}</Link>, CHECK_LABEL[m.check], formatMoney(m.expectedCents), formatMoney(m.actualCents), m.note, m.check === "books" && m.expectedCents > m.actualCents ? (
            // Books deep check B-04: the money on the order that is not in the books, recorded after a click (once)
            <form key="r" action={recordMissingInBooksAction}><input type="hidden" name="orderId" value={m.id} /><button className="text-xs font-bold text-navy underline">Record It in the Books Now</button></form>
          ) : ""])}
        />
      </Card>
    </div>
  );
}
