import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { isDbId } from "@/lib/db-id";
import { importBarcodesAction } from "../actions";

export const metadata = { title: "Labels · Admin" };
export const dynamic = "force-dynamic";

/** New plan scanning (Dec 3, 2026): A278 A279 A280 A287 A849. Owner and Secretary. Not found while scanOn is Off. */
export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ product?: string; unit?: string; sm?: string; sms?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const S = await import("@/lib/scan");
  if (!S.scanOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.sm, sp.sms);
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).orderBy(asc(schema.products.name));
  const pid = isDbId(Number(sp.product)) ? Number(sp.product) : null;
  const uid = isDbId(Number(sp.unit)) ? Number(sp.unit) : null;
  const units = uid
    ? await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.id, uid))
    : pid
      ? await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.productId, pid)).orderBy(asc(schema.equipmentUnits.code))
      : [];
  const name = new Map(products.map((p) => [p.id, p.name]));
  const svgs = await Promise.all(units.map((u) => S.labelSvg(u.code, config.baseUrl())));
  return (
    <div className="w-full">
      <h1 className="no-print mb-4 text-2xl font-black sm:text-3xl">Labels and Barcodes</h1>
      {msg && <p className="no-print card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <form className="no-print card mb-4 flex flex-wrap items-end gap-2 p-4 text-sm">
        <label className="block"><span className="label">Item</span><select name="product" defaultValue={pid ?? ""} className="input"><option value="">Choose</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <button className="btn-ghost" type="submit">Show Labels</button>
        <p className="w-full text-muted">Print with the browser on plain paper or a label printer. To print one label again, press Print This One under it. {S.HARDWARE_NOTE}</p>
      </form>
      {units.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-labels>
          {units.map((u, i) => (
            <div key={u.id} className="break-inside-avoid rounded border border-line p-2 text-center text-xs">
              <div className="mx-auto w-28" dangerouslySetInnerHTML={{ __html: svgs[i] }} />
              <b className="block">{u.code}</b>
              <span className="block">{name.get(u.productId)}</span>
              {!uid && <a className="no-print text-navy underline" href={`/admin/scan/labels?unit=${u.id}`}>Print This One</a>}
            </div>
          ))}
        </div>
      )}
      {pid && !units.length && <p className="text-sm text-muted">This item has no units yet. Add units on the Units page.</p>}
      <form action={importBarcodesAction} className="no-print card mt-4 p-4 text-sm" data-barcode-import>
        <h2 className="font-bold">Match Pre-Printed Barcodes</h2>
        <p className="text-muted">One a line: the unit code, a comma, then the barcode already on the item (for example CASTLE-01, 0012345678905).</p>
        <textarea name="lines" rows={5} maxLength={40000} className="input mt-2" aria-label="Unit codes and barcodes" />
        <button className="btn-ghost mt-2" type="submit">Match Barcodes</button>
      </form>
    </div>
  );
}
