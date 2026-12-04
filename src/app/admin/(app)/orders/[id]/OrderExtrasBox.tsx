import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as X from "@/lib/order-extras";
import { dualDateTime } from "@/lib/dual-date";
import { addChecklistAction, addOrderFileAction, addThreadNoteAction, attachTextFileAction, removeOrderFileAction, setCoordinatorAction, setLostAction, toggleChecklistAction } from "./extras-actions";
import { orderNumber } from "@/lib/order-number";

const DOT: Record<string, string> = { red: "bg-coral", yellow: "bg-yellow-400", green: "bg-green-600", blue: "bg-navy", gray: "bg-muted" };

/** New plan (Abraham's list, Dec 3, 2026): the order extras, each box only while its switch is on (all Off). */
export default async function OrderExtrasBox({ orderId, customerId, role, st }: { orderId: number; customerId: number | null; role: string; st: Record<string, unknown> }) {
  if (!X.anyExtrasOn(st)) return null;
  const canSave = role === "owner" || role === "secretary";
  const ex = await X.extrasOf(orderId);
  const hid = <input type="hidden" name="orderId" value={orderId} />;
  return (
    <>
      {X.orderCoordinatorOn(st) && (await (async () => {
        const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
        const others = ex.project ? (await X.ordersInProject(ex.project)).filter((i) => i !== orderId) : [];
        return (
          <form id="order-coordinator" action={setCoordinatorAction} className="card mb-5 grid gap-2 p-4 text-sm sm:grid-cols-3" data-order-coordinator>
            {hid}
            <h2 className="text-lg font-extrabold sm:col-span-3">Project and Coordinator</h2>
            <label>Coordinator<select name="coordinatorId" defaultValue={ex.coordinatorId ?? ""} className="input mt-1 w-full"><option value="">None</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>Project Name<input name="project" maxLength={80} defaultValue={ex.project ?? ""} className="input mt-1 w-full" /></label>
            {canSave && <button className="btn-ghost self-end">Save Coordinator</button>}
            {others.length > 0 && <p className="text-muted sm:col-span-3" data-project-orders>Other orders in this project: {others.map((i) => <a key={i} className="mr-2 underline" href={`/admin/orders/${i}`}>Order number {orderNumber(i)}</a>)}</p>}
          </form>
        );
      })())}
      {X.orderLostOn(st) && (
        <form id="order-lost" action={setLostAction} className="card mb-5 flex flex-wrap items-center gap-2 p-4 text-sm" data-order-lost={ex.lostAt ? "lost" : "open"}>
          {hid}
          <input type="hidden" name="lost" value={ex.lostAt ? "0" : "1"} />
          {ex.lostAt ? <span className="font-bold">Marked lost: {ex.lostReason}</span> : <input name="reason" maxLength={300} placeholder="Why was it lost?" aria-label="Why was it lost" className="input w-64" />}
          {canSave && <button className="btn-ghost">{ex.lostAt ? "Not Lost" : "Mark as Lost"}</button>}
        </form>
      )}
      {X.orderChecklistOn(st) && (
        <section id="order-checklist" className="card mb-5 p-4 text-sm" data-order-checklist>
          <h2 className="text-lg font-extrabold">Checklist</h2>
          <ul className="mt-1 space-y-1">
            {ex.checklist.map((c, i) => (
              <li key={i}>
                <form action={toggleChecklistAction} className="inline-flex items-center gap-2">
                  {hid}
                  <input type="hidden" name="index" value={i} />
                  <span aria-hidden className={`inline-block h-3 w-3 rounded-full ${DOT[c.color] ?? DOT.gray}`} />
                  <button className={c.done ? "text-muted line-through" : ""} disabled={!canSave} aria-label={`${c.done ? "Mark not done" : "Mark done"}: ${c.text}`}>{c.text}</button>
                </form>
              </li>
            ))}
          </ul>
          {canSave && (
            <form action={addChecklistAction} className="mt-2 flex flex-wrap gap-2">
              {hid}
              <input name="text" maxLength={120} placeholder="New to-do" aria-label="New to-do" className="input w-64" />
              <select name="color" className="input w-auto" aria-label="Color">{Object.entries(X.CHECK_COLORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button className="btn-ghost">Add To-Do</button>
            </form>
          )}
        </section>
      )}
      {X.recordFilesOn(st) && (await (async () => {
        const files = await X.filesForOrder(orderId, customerId);
        const fromTexts = await X.textFilesFor(orderId, customerId);
        return (
          <section id="order-files" className="card mb-5 p-4 text-sm" data-order-files>
            <h2 className="text-lg font-extrabold">Files</h2>
            <ul className="mt-1 space-y-1">
              {files.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-2">
                  <a className="underline" href={`/api/admin/record-files/${f.id}`}>{f.name}</a>
                  <span className="text-muted">{f.entityType === "customer" ? "(on the customer, shown on every order)" : f.source === "text" ? "(came with a text)" : ""} {dualDateTime(f.createdAt)}</span>
                  {canSave && f.entityType === "order" && (
                    <form action={removeOrderFileAction}>{hid}<input type="hidden" name="fileId" value={f.id} /><button className="text-xs underline">Remove</button></form>
                  )}
                </li>
              ))}
              {!files.length && <li className="text-muted">No files yet.</li>}
            </ul>
            {canSave && (
              <form action={addOrderFileAction} className="mt-2 flex flex-wrap items-center gap-2">
                {hid}
                <input type="file" name="file" aria-label="File to add" />
                <button className="btn-ghost">Add File</button>
              </form>
            )}
            {canSave && fromTexts.length > 0 && (
              <div className="mt-2" data-text-files>
                <p className="font-semibold">Files That Came with Texts</p>
                {fromTexts.map((m) => (
                  <form key={m.id} action={attachTextFileAction} className="flex items-center gap-2">
                    {hid}
                    <input type="hidden" name="messageFileId" value={m.id} />
                    <span>{m.fileName ?? m.contentType}</span>
                    <button className="text-xs underline">Add to This Order</button>
                  </form>
                ))}
              </div>
            )}
          </section>
        );
      })())}
      {X.orderThreadOn(st) && (await (async () => {
        const notes = await X.threadFor(orderId);
        return (
          <section id="notes-thread" className="card mb-5 p-4 text-sm" data-notes-thread>
            <h2 className="text-lg font-extrabold">Team Notes</h2>
            <p className="text-muted">Staff only. Never shown to the customer.</p>
            <ul className="mt-2 space-y-2">
              {notes.map((n) => (
                <li key={n.id} className="rounded bg-bg p-2"><b>{n.name ?? "Staff"}</b> <span className="text-muted">{dualDateTime(n.at)}</span><div className="whitespace-pre-wrap">{n.body}</div></li>
              ))}
            </ul>
            <form action={addThreadNoteAction} className="mt-2 flex gap-2">
              {hid}
              <textarea name="body" maxLength={X.NOTE_MAX} rows={2} placeholder="Write a note for the team" aria-label="Note for the team" className="input w-full" />
              <button className="btn-ghost self-end">Add Note</button>
            </form>
          </section>
        );
      })())}
    </>
  );
}
