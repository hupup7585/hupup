import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { BLAST_ERRORS, blastAudience, getBlast, perDayOf } from "@/lib/email-blast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { emailBlastAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email Newsletter · Hup Up Attractions" };

/** A527 (Dec 3, 2026): an email newsletter to customers. Owner only; switch emailBlastOn (Off). */
export default async function EmailBlastPage({ searchParams }: { searchParams: Promise<{ err?: string; id?: string; sent?: string; left?: string }> }) {
  await requireOwner("/admin/campaigns/email");
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.emailBlastOn === true;
  const count = on ? (await blastAudience(st.emailBlastAudience)).length : 0;
  const last = on && sp.id && /^\d{1,15}$/.test(sp.id) ? await getBlast(sp.id) : null;
  const err = sp.err && sp.err in BLAST_ERRORS ? BLAST_ERRORS[sp.err as keyof typeof BLAST_ERRORS] : null;
  return (
    <div className="mx-auto max-w-2xl">
      <p className="mb-2 text-sm"><Link href="/admin/campaigns" className="underline">← Campaigns</Link></p>
      <h1 className="mb-1 text-2xl font-bold">Email Newsletter</h1>
      <p className="mb-4 text-muted">A promotional email to customers, with an unsubscribe link. Up to {perDayOf(st.emailBlastPerDay)} a day.</p>
      {!on && <div className="card mb-4 p-4" data-blast-off>Email newsletters are Off. The Owner can turn them on in Settings (Texts and emails).</div>}
      {err && <p className="mb-3 rounded-lg bg-coral/10 px-3 py-2 text-sm font-semibold text-coral-dark" role="alert">{err}</p>}
      {sp.sent && <p className="mb-3 rounded-lg bg-mint/20 px-3 py-2 text-sm font-semibold" role="status">Sent {sp.sent}. Left for another day: {sp.left ?? 0}.</p>}
      {last && Number(sp.left) > 0 && (
        <form action={emailBlastAction} className="card mb-4 p-4">
          <input type="hidden" name="id" value={last.id} />
          <p className="mb-2 text-sm">&ldquo;{last.subject}&rdquo;: {sp.left} still to send.</p>
          <button className="btn-ghost">Send to the Rest</button>
        </form>
      )}
      {on && (
        <form action={emailBlastAction} className="card grid gap-3 p-4" data-blast-form data-autosave="newsletter">
          <p className="text-sm font-semibold" data-blast-count>{count} customers ({st.emailBlastAudience === "all_with_email" ? "every customer with an email" : "customers who said yes to promotions"}).</p>
          <label className="text-sm font-semibold">Subject<input name="subject" maxLength={150} className="input mt-1 w-full" required /></label>
          <label className="text-sm font-semibold">Email<textarea name="body" maxLength={5000} rows={10} className="input mt-1 w-full" required /></label>
          <ConfirmSubmit className="btn-primary" message={`Send this email to up to ${Math.min(count, perDayOf(st.emailBlastPerDay))} customers now?`}>Send Newsletter</ConfirmSubmit>
        </form>
      )}
    </div>
  );
}
