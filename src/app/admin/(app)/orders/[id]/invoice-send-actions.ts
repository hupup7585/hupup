"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { BooksError } from "@/lib/books";
import { orderPath } from "@/lib/order-path";
import { msgQuery } from "@/lib/url-message";

/** Send invoice (Abraham, Nov 29, 2026, 12:19 AM): Owner and Secretary, any order, any time, as often as needed. */
export async function sendOrderInvoiceAction(orderId: number) {
  if (!isDbId(orderId)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner", "secretary"]);
  let msg: string;
  try {
    const { sendOrderInvoice } = await import("@/lib/invoice-send");
    const r = await sendOrderInvoice(orderId, s.userId ?? null);
    const when = r.held?.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", hour: "numeric", minute: "2-digit" });
    msg = r.held ? `It is Shabbos or Yom Tov: invoice ${r.number} goes to ${r.to} by itself ${when}.` : `Invoice ${r.number} emailed to ${r.to}.`;
  } catch (e) {
    if (!(e instanceof BooksError)) console.error("send invoice failed", e);
    msg = `Not sent: ${e instanceof BooksError ? e.message : "something went wrong. Please try again."}`;
  }
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(msg, "invoice")}`);
}

/** Books (Abraham, Nov 29, 2026): Send Invoice by Text, only once the text words are approved. Owner and Secretary. */
export async function sendOrderInvoiceTextAction(orderId: number) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  let msg: string;
  try {
    const { sendOrderInvoiceText } = await import("@/lib/invoice-send");
    const r = await sendOrderInvoiceText(orderId, s.userId ?? null);
    msg = `Invoice ${r.number} texted to ${r.to}.`;
  } catch (e) {
    if (!(e instanceof BooksError)) console.error("text invoice failed", e);
    msg = `Not sent: ${e instanceof BooksError ? e.message : "something went wrong. Please try again."}`;
  }
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(msg, "invoice")}`);
}
