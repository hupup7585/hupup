import Link from "next/link";
import { formatPhone } from "@/lib/phone";
import { trustedMsg } from "@/lib/url-message";
import { addCustomerLinkAction, removeCustomerLinkAction } from "./link-actions";

/** New plan A480 (Dec 3, 2026): customers linked to this one (same family or business). Nothing while customerLinksOn is Off. */
export default async function LinkedCustomersBox({ customerId, st, sp }: { customerId: number; st: Record<string, unknown>; sp: { lk?: string; lks?: string } }) {
  const L = await import("@/lib/order-more");
  if (!L.customerLinksOn(st)) return null;
  const links = await L.linksFor(customerId);
  const msg = trustedMsg(sp.lk, sp.lks);
  return (
    <section id="linked-customers" className="card mt-3 p-3 text-sm" data-linked-customers>
      <h2 className="font-bold">Linked Customers</h2>
      {msg && <p className="mt-1 font-semibold" role="status">{msg}</p>}
      {links.length === 0 ? <p className="mt-1 text-muted">None yet.</p> : (
        <ul className="mt-1 space-y-1">
          {links.map((l) => (
            <li key={l.entryId} className="flex flex-wrap items-center gap-2">
              <Link className="text-navy underline" href={`/admin/customers/${l.otherId}`}>{l.name || `Customer ${l.otherId}`}</Link>
              {l.phone && <span className="text-muted">{formatPhone(l.phone)}</span>}
              <span className="rounded bg-bg px-1.5 text-xs font-semibold">{l.label}</span>
              <form action={removeCustomerLinkAction}><input type="hidden" name="customerId" value={customerId} /><input type="hidden" name="entryId" value={l.entryId} /><button className="text-xs text-muted underline" type="submit">Remove Link</button></form>
            </li>
          ))}
        </ul>
      )}
      <form action={addCustomerLinkAction} className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="customerId" value={customerId} />
        <label className="block"><span className="block text-xs font-semibold">Other Customer&apos;s Number</span><input name="otherId" inputMode="numeric" required className="input" /></label>
        <label className="block"><span className="block text-xs font-semibold">Relation</span><input name="label" list="link-labels" maxLength={40} required className="input" /></label>
        <datalist id="link-labels">{L.LINK_SUGGESTIONS.map((x) => <option key={x} value={x} />)}</datalist>
        <button className="btn-ghost" type="submit">Link Customers</button>
      </form>
      <p className="mt-1 text-xs text-muted">The customer number is at the end of their page address. Linking never merges the records.</p>
    </section>
  );
}
