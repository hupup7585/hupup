import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { EXAMPLE_LINE, MAX_LINES, OUTAGE_IMPORT_PATH } from "@/lib/outage-import";
import PaperOrdersForm from "./PaperOrdersForm";

export const metadata = { title: "Paper Order Import | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** CR-17: orders written on paper while the system was down, entered once it is back. Owner only; Off = not there. */
export default async function PaperOrderImportPage() {
  await requireOwner(OUTAGE_IMPORT_PATH);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.outageImportOn !== true) notFound();
  return (
    <div className="w-full max-w-4xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Orders
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Paper Order Import</h1>
      <p className="mb-4 mt-1 text-muted">
        For orders written on paper while the system was down. Paste one order per line, with the parts separated by | (or paste rows from a spreadsheet):
        name | phone | event date | items | address | note (the note is optional). Write items like &quot;2 x Royal Castle, Cotton Candy Machine&quot;, with the names exactly as in the Catalog.
        Check the lines first: nothing is saved until you book. Orders are booked unpaid, like New Booking&apos;s pay later: no payment is taken and nothing is sent to the customer. Up to {MAX_LINES} lines at a time.
      </p>
      <p className="mb-4 text-sm text-muted" data-example-line>
        Example: <code>{EXAMPLE_LINE}</code>
      </p>
      <PaperOrdersForm />
    </div>
  );
}
