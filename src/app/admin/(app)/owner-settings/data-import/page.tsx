import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { DATA_IMPORT_PATH, MAX_IMPORT_LINES, dataImportOn } from "@/lib/data-import";
import DataImportForm from "./DataImportForm";

export const metadata = { title: "Data Import | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Main proof 4, A836: customers and items from another system. Owner only; Off = not there (orders: Paper Order Import). */
export default async function DataImportPage() {
  await requireOwner(DATA_IMPORT_PATH);
  if (!dataImportOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  return (
    <div className="w-full max-w-4xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Data
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Data Import</h1>
      <p className="mb-4 mt-1 text-muted">
        Bring in customers or Catalog items from another system. Paste one per line, with the parts separated by | (or paste rows from a spreadsheet).
        Check the lines first: nothing is saved until you add them. A customer whose phone is already here, or an item already in its category, is skipped and never changed.
        New items are saved turned off, so nobody sees them until you turn each one on in the Catalog. Nothing is sent to anyone. Up to {MAX_IMPORT_LINES} lines at a time.
        Orders come in through the Paper Order Import.
      </p>
      <DataImportForm />
    </div>
  );
}
