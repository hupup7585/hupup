import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { dualDateTime } from "@/lib/dual-date";
import { orderPath } from "@/lib/order-path";
import { linkTokenAction, makeDocAction, removeTemplateAction, saveTemplateAction } from "./actions";
import { orderNumber } from "@/lib/order-number";

export const metadata = { title: "Documents · Admin" };

/** New plan documents (Dec 3, 2026): templates, guest waivers in person, and what needs someone. Not found while signDocsOn is Off. */
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ dm?: string; dms?: string; edit?: string }> }) {
  const staff = await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const D = await import("@/lib/sign-docs");
  if (!D.signDocsOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.dm, sp.dms);
  const templates = await D.listTemplates();
  const need = await D.docsNeedingAction();
  const isOwner = staff.role === "owner";
  const editing = isOwner && sp.edit && /^\d{1,9}$/.test(sp.edit) ? templates.find((t) => t.id === Number(sp.edit)) : undefined;
  const opt = (editing?.options ?? {}) as Record<string, unknown>;
  const row = (d: (typeof need.waitingSignature)[number]) => (
    <li key={d.id}>
      <Link className="font-semibold text-navy underline" href={`/admin/documents/${d.id}`}>{d.title}</Link>
      {d.orderId ? <> for <Link className="text-navy underline" href={orderPath(d.orderId)}>Order number {orderNumber(d.orderId)}</Link></> : " (guest)"}, {dualDateTime(d.createdAt)}
    </li>
  );
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Documents</h1>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <section className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-3" data-docs-need>
        <div><h2 className="font-bold">Waiting for Signature ({need.waitingSignature.length})</h2><ul>{need.waitingSignature.slice(0, 15).map(row)}</ul></div>
        <div><h2 className="font-bold">Contracts to Countersign ({need.waitingCountersign.length})</h2><ul>{need.waitingCountersign.slice(0, 15).map(row)}</ul></div>
        <div><h2 className="font-bold">Paper Copies Not Back ({need.paperNotBack.length})</h2><ul>{need.paperNotBack.slice(0, 15).map(row)}</ul></div>
      </section>
      <section className="card mb-4 p-4 text-sm" data-docs-templates>
        <h2 className="text-lg font-extrabold">Templates</h2>
        {templates.length === 0 && <p className="text-muted">No templates yet.</p>}
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{t.name}</span>
              <span className="text-muted">{D.DOC_KINDS.find(([k]) => k === t.kind)?.[1]}, version {t.version}</span>
              {t.kind === "waiver" && (
                <form action={makeDocAction}><input type="hidden" name="templateId" value={t.id} /><button className="btn-ghost px-2 py-1 text-xs" type="submit">Guest Signs in Person</button></form>
              )}
              {isOwner && <Link className="text-xs text-navy underline" href={`/admin/documents?edit=${t.id}`}>Change</Link>}
              {isOwner && t.kind === "waiver" && (
                <form action={linkTokenAction}><input type="hidden" name="id" value={t.id} /><button className="text-xs text-navy underline" type="submit">{t.linkToken ? "Sign-Up Link Code Made" : "Make Sign-Up Link Code"}</button></form>
              )}
              {isOwner && (
                <form action={removeTemplateAction}><input type="hidden" name="id" value={t.id} /><button className="text-xs text-muted underline" type="submit">Take off the List</button></form>
              )}
            </li>
          ))}
        </ul>
      </section>
      {isOwner && (
        <form action={saveTemplateAction} className="card mb-4 grid gap-2 p-4 text-sm" data-docs-template-form>
          <h2 className="text-lg font-extrabold">{editing ? `Change ${editing.name}` : "New Template"}</h2>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div className="flex flex-wrap gap-2">
            <label className="block"><span className="label">Kind</span><select name="kind" defaultValue={editing?.kind ?? "contract"} className="input">{D.DOC_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="block grow"><span className="label">Name</span><input name="name" defaultValue={editing?.name ?? ""} maxLength={80} required className="input" /></label>
          </div>
          <label className="block"><span className="label">Sections</span><textarea name="text" rows={12} maxLength={30000} required defaultValue={editing ? D.templateText(editing.sections) : ""} className="input font-mono" /></label>
          <p className="text-xs text-muted">Start each section with a line like: ## Cancellation Policy [initials] [required] [cancellation] [only if: Water Slide]. The marks are optional: initials asks for initials, required asks for a tick to agree, cancellation lets the Owner leave it out of one contract, only if shows it only when that item is on the order. You can use {"{{customer}}"}, {"{{order}}"}, {"{{event_date}}"}, {"{{pickup_date}}"}, {"{{address}}"} and {"{{items}}"}.</p>
          <label className="block"><span className="label">Fields to Fill (One a Line, End with * When Needed)</span><textarea name="fields" rows={3} maxLength={2000} defaultValue={(editing?.fields ?? []).map((f) => `${f.label}${f.required ? " *" : ""}`).join("\n")} className="input" /></label>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block"><span className="label">Rental List Heading</span><input name="itemsHeading" defaultValue={String(opt.itemsHeading ?? "")} maxLength={60} className="input" /></label>
            <label className="block grow"><span className="label">Attached File Link</span><input name="attachmentUrl" defaultValue={String(opt.attachmentUrl ?? "")} maxLength={500} className="input" /></label>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-1"><input type="checkbox" name="showPhotos" value="1" defaultChecked={opt.showPhotos === true} /> Show Item Pictures</label>
            <label className="flex items-center gap-1"><input type="checkbox" name="showSizes" value="1" defaultChecked={opt.showSizes === true} /> Show Item Sizes</label>
            <label className="flex items-center gap-1"><input type="checkbox" name="hideDates" value="1" defaultChecked={opt.hideDates === true} /> Hide Dates</label>
          </div>
          <button className="btn w-fit" type="submit">Save Template</button>
          <p className="text-xs text-muted">Changing a template makes a new version. Documents already made keep the words they were made with.</p>
        </form>
      )}
    </div>
  );
}
