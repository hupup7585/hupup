/** Payments deep check Dec 2 item 13: the order id from a typed order number (1438 -> 438), using the one offset. */
export const orderIdFromNumber = (num: number) => num - ORDER_NUMBER_OFFSET;

/** The order number customers hear on the phone and see in Admin, texts, emails and receipts (one place, no database). */
import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";

export function orderNumber(id: number): string {
  return String(ORDER_NUMBER_OFFSET + id);
}
