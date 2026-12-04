import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { dualDateTime } from "@/lib/dual-date";
import { orderPath } from "@/lib/order-path";
import { docStepAction, signInPersonAction } from "../actions";
import MarkedText from "@/components/MarkedText";
import { orderNumber } from "@/lib/order-number";

export const metadata = { title: "Document · Admin" };

/**
 * New plan documents (Dec 3, 2026): one document. While it waits, staff hand the screen to the customer or guest to sign
 * in person (CR-B108). Then: paper signing (A341), paper copy received (A342), countersign (A340, Owner), void (Owner).
 */
export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dm?: string; dms?: string }> }) {
  const staff = await requireStaff(["owner", "secretary"]);
  const D = await import("@/lib/sign-docs");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!D.signDocsOn(st)) notFound();
  const marks = (await import("@/lib/doc-marks")).docMarksOn(st); // A405 (Off = the words as typed)
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const d = await D.docById(Number(id));
  if (!d) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.dm, sp.dms);
  const data = d.signerData as { initials?: Record<string, string>; fields?: Record<string, string> };
  const waiting = d.status === "waiting" && !d.voidedAt;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="mb-2 text-2xl font-black sm:text-3xl">{d.title}</h1>
      <p className="mb-4 text-sm text-muted">
        {D.statusLabel(d)}
        {d.orderId ? <> · <Link className="text-navy underline" href={orderPath(d.orderId)}>Order number {orderNumber(d.orderId)}</Link></> : " · Guest"}
        {d.signerName ? ` · ${d.signerName}` : ""}
        {d.signedAt ? ` · ${dualDateTime(d.signedAt)}` : ""}
        {d.countersignedAt ? ` · Countersigned ${dualDateTime(d.countersignedAt)}` : ""}
        {d.paperReceivedAt ? ` · Paper copy back ${dualDateTime(d.paperReceivedAt)}${d.paperNote ? ` (${d.paperNote})` : ""}` : ""}
      </p>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <form action={signInPersonAction} className="card mb-4 space-y-4 p-5" data-doc-sign>
        <input type="hidden" name="id" value={d.id} />
        {d.sections.map((s, i) => (
          <section key={i}>
            {s.title && <h2 className="font-bold">{s.title}</h2>}
            <p className="whitespace-pre-wrap text-sm"><MarkedText text={s.body} on={marks} /></p>
            {(s as { photos?: string[] }).photos?.length ? (
              <div className="mt-2 flex flex-wrap gap-2">{(s as { photos?: string[] }).photos!.map((p) => <img key={p} src={p} alt="" className="h-16 w-16 rounded object-cover" />)}</div>
            ) : null}
            {s.initials && (waiting ? <label className="mt-2 block w-32"><span className="label">Initials</span><input name={`initials:${i}`} maxLength={6} required className="input" /></label> : <p className="mt-1 text-xs">Initials: {data.initials?.[String(i)] ?? ""}</p>)}
            {s.required && waiting && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name={`agree:${i}`} value="1" required /> I Agree</label>}
          </section>
        ))}
        {d.fields.map((f) => (waiting ? <label key={f.label} className="block"><span className="label">{f.label}</span><input name={`field:${f.label}`} maxLength={200} required={f.required} className="input" /></label> : <p key={f.label} className="text-sm">{f.label}: {data.fields?.[f.label] ?? ""}</p>))}
        {waiting && (
          <>
            <label className="block"><span className="label">Full Name (Typed Signature)</span><input name="name" maxLength={120} required className="input" autoComplete="off" /></label>
            <button className="btn" type="submit">Sign</button>
          </>
        )}
        <p className="text-xs text-muted">Fingerprint of these words: {d.contentHash.slice(0, 16)}</p>
      </form>
      {!d.voidedAt && (
        <section className="card mb-4 flex flex-wrap items-end gap-3 p-4 text-sm" data-doc-steps>
          <h2 className="w-full font-bold">Office</h2>
          {waiting && (
            <form action={docStepAction} className="flex items-end gap-2"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="step" value="paper" />
              <label className="block"><span className="label">Who Signed the Paper</span><input name="signer" maxLength={120} required className="input" /></label>
              <button className="btn-ghost" type="submit">Record Paper Signing</button>
            </form>
          )}
          {!d.paperReceivedAt && (
            <form action={docStepAction} className="flex items-end gap-2"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="step" value="received" />
              <label className="block"><span className="label">Note</span><input name="note" maxLength={300} className="input" /></label>
              <button className="btn-ghost" type="submit">Paper Copy Received</button>
            </form>
          )}
          {staff.role === "owner" && d.status === "signed" && (
            <form action={docStepAction}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="step" value="countersign" /><button className="btn-ghost" type="submit">Countersign for Hup Up Attractions</button></form>
          )}
          {staff.role === "owner" && (
            <form action={docStepAction}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="step" value="void" /><button className="text-xs text-muted underline" type="submit">Void</button></form>
          )}
        </section>
      )}
    </div>
  );
}
