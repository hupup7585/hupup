import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import { ORDER_PREFIX_CONNECTED, nextOrderNumber } from "@/lib/order-number-settings";
import OrderNumberForm from "./OrderNumberForm";

export const metadata = { title: "Order Number | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Item 45 (new plan, Abraham, Dec 2, 2026): the next order number and a prefix. Owner only. */
export default async function OrderNumberPage() {
  await requireOwner("/admin/owner-settings/order-number");
  const { next, lowest } = await nextOrderNumber(db as never);
  const prefix = String(((await getSettings()) as unknown as Record<string, unknown>).orderNumberPrefix ?? "");
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Orders
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Order Number</h1>
      <p className="mb-4 mt-1 text-muted">
        New orders count up from the number below. Order numbers never go back or repeat, so every payment, payment link and record stays matched to
        the right order; that part is locked. The prefix is saved now and shown once Claude connects it and Abraham approves how customers see it.
      </p>
      <OrderNumberForm next={next} lowest={lowest} prefix={prefix} connected={ORDER_PREFIX_CONNECTED} />
      {/* Abraham, Dec 2, 2026: "It should work even they have questions": the words wait as a draft for his OK */}
      <DraftWordsForm id="orderPrefix" title={DRAFT_WORDS.orderPrefix.title} help={DRAFT_WORDS.orderPrefix.help} {...draftWordsState("orderPrefix", (await getSettings()) as unknown as Record<string, unknown>)} />
    </div>
  );
}
