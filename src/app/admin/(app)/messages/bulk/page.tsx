import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { BULK_ERRORS, BULK_KINDS, bulkTargets, checkFilter } from "@/lib/bulk-order-texts";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { bulkOrderTextAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Text a Group of Orders · Hup Up Attractions" };

type SP = { from?: string; to?: string; stop?: string; err?: string; sent?: string; notSent?: string; already?: string };

/** A38 / CR-B90 (Dec 3, 2026): one order text to every order in a date range, with a logged reason. Owner only. */
export default async function BulkOrderTextPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner("/admin/messages/bulk");
  const sp = await searchParams;
  const on = ((await getSettings()) as unknown as Record<string, unknown>).bulkOrderTextsOn === true;
  const stop = sp.stop === "pickup" ? "pickup" : sp.stop === "both" ? "both" : "delivery";
  const f = { from: sp.from ?? "", to: sp.to ?? "", stop: stop as "delivery" | "pickup" | "both" };
  const ready = on && f.from && f.to && !checkFilter(f);
  const count = ready ? (await bulkTargets(f)).length : null;
  const err = sp.err === "off" ? "Texting a group is Off. Turn it on in Settings (Texts and emails)." : sp.err && sp.err in BULK_ERRORS ? BULK_ERRORS[sp.err as keyof typeof BULK_ERRORS] : null;
  return (
    <div className="mx-auto max-w-2xl">
      <p className="mb-2 text-sm"><Link href="/admin/messages" className="underline">← Messages</Link></p>
      <h1 className="mb-1 text-2xl font-bold">Text a Group of Orders</h1>
      <p className="mb-4 text-muted">One order text to every order in the dates you choose, such as a weather or safety notice. Each number gets it once. Order-text rules apply (consent, STOP, Shabbos).</p>
      {!on && <div className="card mb-4 p-4" data-bulk-off>Texting a group is Off. The Owner can turn it on in Settings (Texts and emails).</div>}
      {err && <p className="mb-3 rounded-lg bg-coral/10 px-3 py-2 text-sm font-semibold text-coral-dark" role="alert">{err}</p>}
      {sp.sent && <p className="mb-3 rounded-lg bg-mint/20 px-3 py-2 text-sm font-semibold" role="status">Sent to {sp.sent}. Not sent to {sp.notSent ?? 0} (no consent, STOP, or held).{Number(sp.already) > 0 && <> Skipped {sp.already} that already got this text in the last 12 hours.</>}</p>}
      {on && (
        <>
          <form method="get" className="card mb-4 flex flex-wrap items-end gap-3 p-4" data-bulk-filter>
            <label className="text-sm font-semibold">From<input type="date" name="from" defaultValue={f.from} className="input ml-2" /></label>
            <label className="text-sm font-semibold">To<input type="date" name="to" defaultValue={f.to} className="input ml-2" /></label>
            <label className="text-sm font-semibold">
              Stops
              <select name="stop" defaultValue={stop} className="input ml-2">
                <option value="delivery">Deliveries</option>
                <option value="pickup">Pickups</option>
                <option value="both">Both</option>
              </select>
            </label>
            <button className="btn-ghost">Show How Many</button>
          </form>
          {count !== null && (
            <form action={bulkOrderTextAction} className="card grid gap-3 p-4" data-bulk-send data-autosave="bulk-text">
              <p className="text-sm font-semibold" data-bulk-count>{count} phone numbers.</p>
              <input type="hidden" name="from" value={f.from} />
              <input type="hidden" name="to" value={f.to} />
              <input type="hidden" name="stop" value={stop} />
              <label className="text-sm font-semibold">Text<textarea name="body" maxLength={480} rows={4} className="input mt-1 w-full" required /></label>
              <label className="text-sm font-semibold">
                Kind
                <select name="kind" className="input ml-2">
                  {BULK_KINDS.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold">Why It Is Sent<input name="reason" className="input mt-1 w-full" required minLength={5} /></label>
              <ConfirmSubmit className="btn-primary" message={`Send this text to ${count} phone numbers now?`}>Send to All</ConfirmSubmit>
            </form>
          )}
        </>
      )}
    </div>
  );
}
