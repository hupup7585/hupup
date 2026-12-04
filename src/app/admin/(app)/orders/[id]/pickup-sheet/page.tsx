import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { orderIdFromParam } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";
import { dualDate } from "@/lib/dual-date";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Customer Pickup Sheet · Admin" };
export const dynamic = "force-dynamic";

/**
 * New plan A581 (Dec 3, 2026): a printable sheet for an order the customer collects themselves: items, quantities,
 * pickup and return days and times, and a signature line. Owner and Secretary; not found while pickupSheetOn is Off.
 * The words for the customer: Abraham's approved copy (Settings, New Plan Words). Until every line is approved the sheet
 * shows the draft on screen with a note and does not print (Admin deep audit, Dec 4, 2026). Nothing is sent or saved.
 */
export default async function PickupSheetPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/order-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.pickupSheetOn(st)) notFound();
  const id = orderIdFromParam((await params).id);
  const sheet = id ? await L.pickupSheet(id) : null;
  if (!sheet) notFound();
  const DW = await import("@/lib/draft-words");
  const approved = DW.approvedWords("pickupSheet", st);
  const W = approved ?? DW.draftGroupWords("pickupSheet", st);
  const { order: o, items, tbd } = sheet;
  return (
    <div className={`mx-auto w-full max-w-2xl bg-white p-6 text-black${approved ? "" : " print:hidden"}`} data-pickup-sheet data-draft={approved ? undefined : ""}>
      {approved ? (
        <p className="mb-2 text-xs text-muted print:hidden">Print with the browser&apos;s Print button.</p>
      ) : (
        <p className="mb-2 text-xs font-semibold print:hidden" role="status">Draft words, waiting for Abraham&apos;s approval on Settings, New Plan Words. The sheet prints once every line is approved.</p>
      )}
      <h1 className="text-2xl font-black">{W.title}</h1>
      <p className="mt-1">Hup Up Attractions · Order number {orderNumber(o.id)}</p>
      <p className="mt-3">{W.intro}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div><dt className="font-bold">Customer</dt><dd>{o.name ?? ""}{o.phone ? `, ${formatPhone(o.phone)}` : ""}</dd></div>
        <div />
        <div><dt className="font-bold">Pickup</dt><dd>{dualDate(o.eventDate)}{tbd.pickup ? ", time to be decided" : o.deliveryTime ? `, ${o.deliveryTime}` : ""}</dd></div>
        <div><dt className="font-bold">Return</dt><dd>{dualDate(o.pickupDate)}{tbd.delivery ? ", time to be decided" : ""}</dd></div>
      </dl>
      <table className="mt-4 w-full border text-sm">
        <thead><tr><th className="border p-2 text-left">Item</th><th className="border p-2 text-right">Quantity</th><th className="border p-2">Checked Out</th><th className="border p-2">Returned</th></tr></thead>
        <tbody>
          {items.map((i, k) => (
            <tr key={k}><td className="border p-2">{i.name}</td><td className="border p-2 text-right">{i.qty}</td><td className="border p-2" /><td className="border p-2" /></tr>
          ))}
        </tbody>
      </table>
      <p className="mt-6">{W.agree}</p>
      <div className="mt-10 grid grid-cols-3 gap-6 text-sm">
        <div className="border-t pt-1">{W.signature}</div>
        <div className="border-t pt-1">{W.printedName}</div>
        <div className="border-t pt-1">{W.date}</div>
      </div>
    </div>
  );
}
