import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { dualDateTime } from "@/lib/dual-date";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { manualCountAction, scanAction, undoScanAction } from "./actions";
import { orderNumber } from "@/lib/order-number";
import { orderIdFromParam } from "@/lib/order-path";

export const metadata = { title: "Scan · Admin" };
export const dynamic = "force-dynamic";

/** New plan scanning (Dec 3, 2026): A281-A289, CR-B104, ED-15. Not found while scanOn is Off. */
export default async function ScanPage({ searchParams }: { searchParams: Promise<{ order?: string; mode?: string; code?: string; state?: string; last?: string; sm?: string; sms?: string }> }) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const S = await import("@/lib/scan");
  if (!S.scanOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.sm, sp.sms);
  const orderId = isDbId(orderIdFromParam(sp.order)) ? orderIdFromParam(sp.order) : null; // the order number in the address (an old plain id still works)
  const mode = S.SCAN_MODES.some(([k]) => k === sp.mode) ? (sp.mode as (typeof S.SCAN_MODES)[number][0]) : orderId ? "out" : "view";
  const state = sp.state === "ok" || sp.state === "again" || sp.state === "wrong" ? sp.state : null;
  const looked = sp.code ? await S.unitByCode(sp.code) : null;
  const [lookedItem] = looked ? await db.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, looked.productId)).limit(1) : [];
  const list = orderId && (mode === "out" || mode === "in") ? await S.checklist(orderId, mode) : null;
  const history = orderId ? (await S.scansFor(orderId, true)).slice(0, 40) : [];
  const unitHist = looked ? await S.scansForUnit(looked.id) : [];
  const names = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <h1 className="text-2xl font-black sm:text-3xl">Scan</h1>
      {staff.role !== "delivery" && <p className="text-sm"><Link className="text-navy underline" href="/admin/scan/labels">Labels and Barcodes</Link></p>}
      {msg && <p className={`rounded-xl p-3 text-lg font-bold ${state ? S.STATE_CLASS[state] : "card"}`} role="status" data-scan-state={state ?? undefined}>{msg}</p>}
      <form action={scanAction} className="card grid gap-2 p-4 text-sm sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end" data-scan-form>
        <label className="block"><span className="label">Order Number</span><input name="orderId" inputMode="numeric" defaultValue={orderId ? orderNumber(orderId) : ""} className="input" /></label>
        <label className="block"><span className="label">What</span><select name="mode" defaultValue={mode} className="input">{S.SCAN_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="block"><span className="label">Code</span><input name="code" autoFocus autoComplete="off" required maxLength={80} className="input" placeholder="Scan or type the label" /></label>
        <button className="btn" type="submit">Scan</button>
      </form>
      {sp.last && isDbId(Number(sp.last)) && (
        <form action={undoScanAction} className="text-sm"><input type="hidden" name="scanId" value={sp.last} /><input type="hidden" name="orderId" value={orderId ? orderNumber(orderId) : ""} /><input type="hidden" name="mode" value={mode} /><button className="text-navy underline" type="submit">Undo That Scan</button></form>
      )}
      {looked && (
        <section className="card p-4 text-sm" data-scan-unit>
          <h2 className="text-lg font-extrabold">{lookedItem?.name ?? "Item"}, Unit {looked.code}</h2>
          <p>Status: {looked.status} · Condition: {looked.condition} · Place: {looked.location || "not set"}{looked.serial ? ` · Serial ${looked.serial}` : ""}</p>
          {looked.notes && <p className="text-muted">{looked.notes}</p>}
          <h3 className="mt-2 font-bold">Scans of This Unit</h3>
          <ul>{unitHist.map((h) => <li key={h.id}>{dualDateTime(h.createdAt)}: {S.SCAN_MODES.find(([k]) => k === h.data.mode)?.[1]}, Order number {h.orderId ? orderNumber(h.orderId) : ""}, {h.userId ? names.get(h.userId) ?? "" : ""}{h.status === "removed" ? " (undone)" : ""}</li>)}{!unitHist.length && <li className="text-muted">None.</li>}</ul>
        </section>
      )}
      {list && orderId && (
        <section className="card p-4 text-sm" data-scan-checklist>
          <h2 className="mb-2 text-lg font-extrabold">{mode === "out" ? "Load" : "Return"} Checklist for Order Number {orderNumber(orderId)} {list.complete ? "· All Here" : ""}</h2>
          <table className="w-full"><thead><tr><th className="th">Item</th><th className="th">Needed</th><th className="th">Scanned</th><th className="th">Missing</th></tr></thead>
            <tbody>{list.rows.map((r) => <tr key={r.productId} className={r.missing ? "" : "text-[#13895C]"}><td className="td">{r.name}</td><td className="td">{r.need}</td><td className="td">{r.have}</td><td className="td font-bold">{r.missing}</td></tr>)}</tbody>
          </table>
          <form action={manualCountAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="orderId" value={orderNumber(orderId)} /><input type="hidden" name="mode" value={mode} />
            <label className="block"><span className="label">Item</span><select name="productId" className="input">{list.rows.map((r) => <option key={r.productId} value={r.productId}>{r.name}</option>)}</select></label>
            <label className="block w-20"><span className="label">Count</span><input name="qty" inputMode="numeric" className="input" /></label>
            <label className="block grow"><span className="label">Reason</span><input name="reason" maxLength={200} className="input" placeholder="No label on this item" /></label>
            <button className="btn-ghost" type="submit">Save Count by Hand</button>
          </form>
        </section>
      )}
      {orderId && (
        <section className="card p-4 text-sm" data-scan-history>
          <h2 className="mb-2 text-lg font-extrabold">Scan History</h2>
          <ul>{history.map((h) => <li key={h.id} className={h.status === "removed" ? "text-muted line-through" : ""}>{dualDateTime(h.createdAt)}: {S.SCAN_MODES.find(([k]) => k === h.data.mode)?.[1]}, {h.data.manual ? `${h.data.qty} by hand (${String(h.data.reason)})` : String(h.data.code)}{h.data.state !== "ok" ? ` (${h.data.state === "again" ? "already scanned" : "wrong"})` : ""}, {h.userId ? names.get(h.userId) ?? "" : ""}</li>)}{!history.length && <li className="text-muted">No scans yet.</li>}</ul>
        </section>
      )}
    </div>
  );
}
