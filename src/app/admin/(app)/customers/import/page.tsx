import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { importCustomersAction } from "./actions";

export const metadata = { title: "Import Customers · Admin" };

/** New plan A484 (Dec 3, 2026): add customers from a spreadsheet. Not found while customerImportOn is Off. */
export default async function ImportCustomersPage({ searchParams }: { searchParams: Promise<{ ci?: string; cis?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/customer-import");
  if (!L.customerImportOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.ci, sp.cis);
  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Import Customers</h1>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <form action={importCustomersAction} className="card p-4 text-sm" data-customer-import>
        <p className="text-muted">Copy the rows from Excel or Google Sheets and paste them here: Name, Phone, Email, Address. Up to 500 rows. If any row has a mistake, nothing is added and the line is named. A phone that is already a customer is skipped and not changed. Nobody gets a message, and nobody is signed up for promotions.</p>
        <textarea name="rows" rows={10} maxLength={80000} className="input mt-2" aria-label="Rows to add" />
        <button className="btn-ghost mt-2" type="submit">Add Customers</button>
      </form>
    </div>
  );
}
