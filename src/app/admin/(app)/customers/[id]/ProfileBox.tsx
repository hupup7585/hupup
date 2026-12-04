import * as P from "@/lib/customer-profile";
import DualDate from "@/components/DualDate";
import { addCustomerFileAction, saveProfileAction } from "./profile-actions";
import * as X from "@/lib/order-extras";

/** New plan (Abraham's list, Dec 3, 2026): customer extras, each part only while its switch is on. */
export default async function ProfileBox({ customerId, role, st }: { customerId: number; role: string; st: Record<string, unknown> }) {
  const last = P.customerLastContactOn(st) ? await P.lastContact(customerId) : null;
  const files = X.recordFilesOn(st) ? await X.filesForCustomer(customerId) : null;
  if (!P.anyProfileOn(st) && !last && !files) return null;
  const p = await P.profileOf(customerId);
  // Admin deep audit (Dec 4, 2026): the New York date (before, a contact after 7 PM showed the next day)
  const { todayISO } = await import("@/lib/dates");
  const iso = (d: Date | null) => (d ? todayISO(d) : null);
  return (
    <section id="profile" className="card mt-3 p-3 text-sm" data-customer-profile>
      <h2 className="text-lg font-extrabold">Profile</h2>
      {P.customerBlockOn(st) && p.blockedAt && <p className="mt-1 font-bold text-coral-dark" data-customer-blocked>Blocked: {p.blockedReason}</p>}
      {last && (
        <p className="mt-1 text-muted" data-last-contact>
          Last contact from us: {iso(last.lastContact) ? <DualDate iso={iso(last.lastContact)!} /> : "none yet"} · Last customer action: {iso(last.lastAction) ? <DualDate iso={iso(last.lastAction)!} /> : "none yet"}
        </p>
      )}
      {P.anyProfileOn(st) && (
        <form action={saveProfileAction} className="mt-2 grid gap-2 sm:grid-cols-2">
          <input type="hidden" name="customerId" value={customerId} />
          {P.customerTagsOn(st) && (
            <label className="block">Tags (Separated by Commas)<input className="input mt-1 w-full" name="tags" defaultValue={p.tags.join(", ")} data-customer-tags /></label>
          )}
          {P.customerReferralOn(st) && (
            <label className="block">Referred By<input className="input mt-1 w-full" name="referredBy" maxLength={120} defaultValue={p.referredBy ?? ""} /></label>
          )}
          {P.customerFieldsOn(st) &&
            P.fieldNames(st).map((f) => (
              <label key={f} className="block">{f}<input className="input mt-1 w-full" name={`field:${f}`} maxLength={200} defaultValue={p.custom[f] ?? ""} /></label>
            ))}
          {P.customerIdNoteOn(st) && (
            <label className="block">ID on File (a Short Note Only, Never a Picture)<input className="input mt-1 w-full" name="idOnFile" maxLength={120} defaultValue={p.idOnFile ?? ""} /></label>
          )}
          {P.customerChecklistOn(st) && P.checklistItems(st).length > 0 && (
            <fieldset className="sm:col-span-2" data-customer-checklist>
              <legend className="font-semibold">Checklist</legend>
              <input type="hidden" name="checklistShown" value="1" />
              {P.checklistItems(st).map((i) => (
                <label key={i} className="mr-4 inline-flex items-center gap-1"><input type="checkbox" name="checklist" value={i} defaultChecked={p.checklist[i] === true} /> {i}</label>
              ))}
            </fieldset>
          )}
          {P.customerBlockOn(st) && role === "owner" && (
            <fieldset className="sm:col-span-2" data-customer-block>
              <legend className="font-semibold">Block This Customer (Owner Only)</legend>
              <label className="mr-4 inline-flex items-center gap-1"><input type="radio" name="block" value="0" defaultChecked={!p.blockedAt} /> Not Blocked</label>
              <label className="inline-flex items-center gap-1"><input type="radio" name="block" value="1" defaultChecked={!!p.blockedAt} /> Blocked</label>
              <input className="input mt-1 w-full" name="blockedReason" maxLength={300} placeholder="Reason (required to block)" defaultValue={p.blockedReason ?? ""} aria-label="Reason for blocking" />
            </fieldset>
          )}
          <button className="btn-ghost sm:col-span-2 sm:w-fit">Save Profile</button>
        </form>
      )}
      {files && (
        <div id="customer-files" className="mt-3" data-customer-files>
          <h3 className="font-bold">Files</h3>
          <ul>
            {files.map((f) => <li key={f.id}><a className="underline" href={`/api/admin/record-files/${f.id}`}>{f.name}</a>{f.reuse && <span className="text-muted"> (shown on every order)</span>}</li>)}
            {!files.length && <li className="text-muted">No files yet.</li>}
          </ul>
          <form action={addCustomerFileAction} className="mt-1 flex flex-wrap items-center gap-2">
            <input type="hidden" name="customerId" value={customerId} />
            <input type="file" name="file" aria-label="File to add" />
            <label className="inline-flex items-center gap-1"><input type="checkbox" name="reuse" value="1" /> Show on Every Order</label>
            <button className="btn-ghost">Add File</button>
          </form>
        </div>
      )}
    </section>
  );
}
