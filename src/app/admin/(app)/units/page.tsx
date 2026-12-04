import { trustedMsg } from "@/lib/url-message";
import { asc } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { UNIT_STATUS_LABEL, listUnits, unitHistory } from "@/lib/units";
import { dualDateTime } from "@/lib/dual-date";
import { addStockBlockAction, addUnitAction, endStockBlockAction, recordCareAction, saveStockBuffersAction, unitStatusAction } from "./actions";
import { parseStockBuffers } from "@/lib/availability";
import { currentStockBlocks } from "@/lib/stock-blocks";
import { todayISO } from "@/lib/dates";
import { dualDate } from "@/lib/dual-date";
import { orderPath } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";

export const dynamic = "force-dynamic";
export const metadata = { title: "Equipment units · Hup Up Attractions", robots: { index: false } };

const money = (c: number | null) => (c == null ? "" : `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);

/** Equipment units (Abraham, Nov 15, 2026). One row per physical unit; only Available units can be booked. */
export default async function UnitsPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string; unit?: string }> }) {
  const staff = await requireAdmin();
  await (await import("@/lib/customer-words")).loadWords();
  // item 44 (Dec 2, 2026): the Owner's unit statuses and conditions (Settings > Statuses)
  const { shownStatuses, statusList } = await import("@/lib/status-lists");
  const stl = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  // WF-109 (Main proof part 1): Cleaning and Retired are offered only while extraUnitStatusesOn is on
  const { extraUnitStatusesOn, EXTRA_UNIT_STATUSES, EXTRA_UNIT_STATUS_LABEL } = await import("@/lib/stock-statuses");
  const unitShown = [...shownStatuses("unit", stl), ...(extraUnitStatusesOn(stl) ? EXTRA_UNIT_STATUSES : [])];
  const label = (s: string) => UNIT_STATUS_LABEL[s as keyof typeof UNIT_STATUS_LABEL] ?? EXTRA_UNIT_STATUS_LABEL[s as keyof typeof EXTRA_UNIT_STATUS_LABEL] ?? s;
  const conditionList = statusList("condition", stl);
  const conditionNames = new Map(conditionList.map((c) => [c.id, c.name ?? c.id]));
  const conditionsShown = conditionList.filter((c) => c.on && !c.extra).map((c) => ({ id: c.id, name: c.name ?? c.id })); // the unit status names in the Owner's words (Settings > Wording)
  const owner = staff.role === "owner";
  const { m: rawM, ms, unit } = await searchParams;
  const m = trustedMsg(rawM, ms);
  const [rows, products] = await Promise.all([
    listUnits(),
    db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).orderBy(asc(schema.products.name)),
  ]);
  const blocks = owner ? await currentStockBlocks(todayISO()) : [];
  const buffers = parseStockBuffers(stl.stockBuffers);
  // New plan WF-5-9: the stock view, read only, while the switch is on
  const sv = stl.stockViewOn === true ? await (await import("@/lib/stock-view")).stockView(todayISO()).catch(() => null) : null;
  const open = unit ? rows.find((r) => r.unit.id === Number(unit)) : undefined;
  const hist = open ? await unitHistory(open.unit.id) : null;
  // Deep check A-17: the care log, shown only when the Owner turned Care reminders on
  const careLib = await import("@/lib/unit-care");
  const rules = careLib.careRules(stl);
  const care = rules.on ? await careLib.careStates(rows.map((r) => ({ id: r.unit.id, createdAt: r.unit.createdAt })), rules) : new Map();
  const awaiting = await careLib.awaitingInspection().catch(() => new Map<number, Date>()); // new plan WF-5-12 (empty while the switch is off)
  const unclean = await careLib.awaitingCleaning().catch(() => new Map<number, Date>()); // Admin idea #4 (empty while cleanOnReturnOn is off)
  const { checklistFor } = await import("@/lib/care-checklist-parse");
  const expenses = rules.on && open ? await careLib.itemExpenses(open.unit.productId).catch(() => []) : [];

  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Equipment Units</h1>
      {((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).scanOn === true && <p className="mt-1 text-sm" data-scan-labels-link><a className="text-navy underline" href="/admin/scan/labels">Labels and Barcodes</a> · <a className="text-navy underline" href="/admin/scan">Scan</a></p>}
      <p className="mb-4 mt-1 text-muted">
        Each physical unit has its own ID. An item&rsquo;s stock is the number of its Available units. A unit that is damaged, missing, under maintenance or unavailable can&rsquo;t be booked. Items with no units here keep the quantity typed in Catalog.
      </p>
      {m && <p className="card mb-4 p-3 text-sm font-semibold" data-units-message>{m}</p>}
      {await (async () => {
        // New plan CR-A-253–255 + CR-16-3 (Dec 3, 2026): bookings short of a unit, while unitConflictsOn is on (Off)
        const UC = await import("@/lib/unit-conflicts");
        if (!UC.unitConflictsOn(stl as unknown as Record<string, unknown>)) return null;
        const list = await UC.listUnitConflicts(todayISO()).catch(() => []);
        return (
          <section className="card mb-4 p-4" data-unit-conflicts>
            <h2 className="font-bold">Conflicts ({list.length})</h2>
            {list.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Every upcoming booking has its units for the next 60 days.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {list.map((c) => (
                  <li key={`${c.orderId}-${c.product}-${c.day}`} data-unit-conflict>
                    <a className="font-semibold underline" href={orderPath(c.orderId)}>Order Number {orderNumber(c.orderId)}</a> · {c.product} · {dualDate(c.day, "short")} · needs {c.needed}, has {c.booked - c.notAvailable}
                    {c.notAvailable > 0 ? ` (${c.notAvailable} on a unit that is not available)` : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}

      <div className="card overflow-x-auto" data-units-list>
        <table className="w-full text-sm">
          <thead>
            <tr><th className="th">Unit ID</th><th className="th">Item</th><th className="th">Status</th><th className="th">Condition</th><th className="th">Location</th><th className="th">Serial / Model</th><th className="th">Value</th>{rules.on && <th className="th">Care</th>}<th className="th"></th></tr>
          </thead>
          <tbody>
            {rows.map(({ unit: u, product }) => (
              <tr key={u.id} data-unit-row={u.code}>
                <td className="td font-mono font-semibold"><a className="underline" href={`/admin/units?unit=${u.id}`}>{u.code}</a></td>
                <td className="td">{product}</td>
                <td className={`td font-semibold ${u.status === "available" ? "text-navy" : "text-[#C83A2F]"}`}>
                  {label(u.status)}
                  {awaiting.has(u.id) && (
                    <div className="mt-1 text-xs" data-awaiting-inspection={u.code}>
                      <span className="inline-block rounded bg-yellow-200 px-2 py-0.5 font-bold text-ink">Waiting for Inspection</span>
                      <form action={recordCareAction} className="mt-1"><input type="hidden" name="unitId" value={u.id} /><input type="hidden" name="kind" value="inspected" /><button className="btn-ghost text-xs">Mark Inspected</button></form>
                    </div>
                  )}
                  {unclean.has(u.id) && (
                    <div className="mt-1 text-xs" data-awaiting-cleaning={u.code}>
                      <span className="inline-block rounded bg-yellow-200 px-2 py-0.5 font-bold text-ink">Waiting for Cleaning</span>
                      <form action={recordCareAction} className="mt-1 grid gap-1">
                        <input type="hidden" name="unitId" value={u.id} /><input type="hidden" name="kind" value="cleaned" />
                        {checklistFor(stl, u.productId).map((s) => <label key={s} className="flex items-center gap-1 font-normal text-ink"><input type="checkbox" name="step" value={s} /> {s}</label>)}
                        <button className="btn-ghost text-xs">Mark Cleaned</button>
                      </form>
                    </div>
                  )}
                </td>
                <td className="td">{conditionNames.get(u.condition) ?? u.condition}</td>
                <td className="td">{u.location ?? ""}</td>
                <td className="td text-xs">{[u.serial, u.model].filter(Boolean).join(" · ")}</td>
                <td className="td">{money(u.replacementValueCents)}</td>
                {rules.on && (() => {
                  const c = care.get(u.id);
                  return (
                    <td className="td text-xs" data-unit-care={u.code}>
                      {c?.due && <span className="mb-1 inline-block rounded bg-yellow-200 px-2 py-0.5 font-bold text-ink" data-inspection-due>Inspection Due</span>}
                      <div>Cleaned: {c?.lastCleaned ?? "Never"}</div>
                      <div>Inspected: {c?.lastInspected ?? "Never"}</div>
                      <div>Rentals since: {c?.rentalsSince ?? 0}</div>
                      {c?.nextDue && <div>Next inspection: {c.nextDue}</div>}
                    </td>
                  );
                })()}
                <td className="td">
                  <details>
                    <summary className="cursor-pointer">Change Status</summary>
                    <form action={unitStatusAction} className="mt-2 grid gap-2">
                      <input type="hidden" name="unitId" value={u.id} />
                      <select aria-label="Status" name="status" className="input" defaultValue={u.status}>
                        {/* item 44: on statuses in the Owner's order; a unit already in one turned off keeps it */}
                        {[...new Set([...unitShown, u.status])].map((s) => <option key={s} value={s}>{label(s)}</option>)}
                      </select>
                      <input name="reason" className="input" placeholder="Reason (needed to take it out of service)" />
                      <button className="btn-ghost">Save</button>
                    </form>
                  </details>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className="td text-muted" colSpan={rules.on ? 9 : 8}>No units yet. Items keep the quantity typed in Catalog until units are added.</td></tr>}
          </tbody>
        </table>
      </div>

      {open && hist && (
        <section className="card mt-5 p-5" data-unit-history>
          <h2 className="text-lg font-black">History of {open.unit.code}</h2>
          <p className="mt-1 text-sm">Rented {hist.rentals} times, {hist.daysOut} days out, {money(hist.revenueCents)} in rentals.</p>
          <ul className="mt-3 space-y-1 text-sm">
            {hist.status.map((h) => (
              <li key={h.id}>{dualDateTime(h.at)}: {h.fromStatus ? `${label(h.fromStatus)} to ` : ""}{label(h.toStatus)}{h.reason ? `, ${h.reason}` : ""}</li>
            ))}
          </ul>
          {rules.on && (
            <div className="mt-4 space-y-2 text-sm" data-unit-care-log>
              <h3 className="font-black">Care</h3>
              {care.get(open.unit.id)?.due && <p className="rounded bg-yellow-100 p-2 font-semibold">Inspection Due: {care.get(open.unit.id)?.dueWhy.join("; ")}.</p>}
              <form action={recordCareAction} className="grid gap-2 sm:grid-cols-4">
                <input type="hidden" name="unitId" value={open.unit.id} />
                <select aria-label="Kind" name="kind" className="input">{careLib.CARE_KINDS.map((k) => <option key={k} value={k}>{careLib.CARE_LABEL[k]}</option>)}</select>
                <input name="day" type="date" className="input" aria-label="Day" />
                <input name="note" className="input" placeholder="Note (needed for a repair)" />
                <button className="btn-ghost">Save Care Entry</button>
                {checklistFor(stl, open.unit.productId).length > 0 && (
                  <fieldset className="sm:col-span-4" data-care-steps>
                    <legend className="font-semibold">Cleaning Steps When Marked Cleaned</legend>
                    {checklistFor(stl, open.unit.productId).map((s) => <label key={s} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" name="step" value={s} /> {s}</label>)}
                  </fieldset>
                )}
              </form>
              {(care.get(open.unit.id)?.repairs.length ?? 0) > 0 && (
                <ul className="list-disc pl-5">{care.get(open.unit.id)?.repairs.map((r: { day: string; note: string }, i: number) => <li key={i}>Repair {r.day}: {r.note}</li>)}</ul>
              )}
              {expenses.length > 0 && (
                <div data-unit-expenses>
                  <div className="font-semibold">Books Expenses for This Item</div>
                  <ul className="list-disc pl-5">{expenses.map((e, i) => <li key={i}>{e.day}: {e.party ?? "Expense"} {money(Number(e.amount_cents))}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          {hist.orderIds.length > 0 && <p className="mt-3 text-sm">Orders: {hist.orderIds.map((id) => <a key={id} className="mr-2 underline" href={orderPath(id)}>Order Number {orderNumber(id)}</a>)}</p>}
        </section>
      )}

      {sv && (
        <section className="card mt-5 overflow-x-auto p-5" data-stock-view>
          <h2 className="text-lg font-black">Stock by Day</h2>
          <p className="mt-1 text-sm text-muted">The next 14 days. Each box: free to book, then booked / held / blocked or spare, out of the units owned. The same count every booking uses.</p>
          <table className="mt-3 text-xs">
            <thead>
              <tr><th className="th text-left">Item</th>{sv.days.map((d) => <th key={d} className="th whitespace-nowrap">{dualDate(d, "short")}</th>)}</tr>
            </thead>
            <tbody>
              {sv.rows.map((r) => (
                <tr key={r.productId} data-stock-row={r.productId}>
                  <td className="td whitespace-nowrap font-semibold">{r.name}</td>
                  {r.days.map((c, i) => (
                    <td key={i} className={`td text-center ${c.free === 0 ? "bg-[#ffe6e4]" : ""}`} title={`${c.owned} owned · ${c.booked} booked · ${c.held} held · ${c.kept} blocked or spare · ${c.free} free`}>
                      <b>{c.free}</b>
                      <div className="text-[10px] text-muted">{c.booked}/{c.held}/{c.kept} of {c.owned}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {owner && (
        // New plan (Website-First p.6, Dec 3, 2026): units blocked for a range of days; they count only while the switch is on
        <section className="card mt-5 p-5" data-stock-blocks>
          <h2 className="text-lg font-black">Blocked Dates</h2>
          <p className="mt-1 text-sm text-muted">
            Take some of an item&rsquo;s units out of stock for a range of days (repair, maintenance, private use).{" "}
            {stl.stockBlocksOn === true ? <b className="text-navy">The switch is on: blocked units can&rsquo;t be booked on those days.</b> : <b className="text-[#8A1C14]">The switch &ldquo;Blocked dates take units out of stock&rdquo; is off (Settings), so these blocks are saved but do not change stock yet.</b>}
          </p>
          {blocks.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm" data-stock-block-list>
              {blocks.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-2" data-stock-block={b.id}>
                  <span><b>{b.name}</b> × {b.qty} · {dualDate(b.fromDate, "short")}{b.toDate !== b.fromDate ? ` to ${dualDate(b.toDate, "short")}` : ""} · {b.reason}</span>
                  <form action={endStockBlockAction}><input type="hidden" name="blockId" value={b.id} /><button className="btn-ghost text-xs">End Block</button></form>
                </li>
              ))}
            </ul>
          )}
          <form action={addStockBlockAction} className="mt-3 grid gap-3 sm:grid-cols-5" data-stock-block-form>
            <label className="block sm:col-span-2"><span className="label">Item</span><select name="productId" required className="input">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block"><span className="label">Units</span><input name="qty" type="number" min={1} defaultValue={1} required className="input" /></label>
            <label className="block"><span className="label">First Day</span><input name="fromDate" type="date" required className="input" /></label>
            <label className="block"><span className="label">Last Day</span><input name="toDate" type="date" required className="input" /></label>
            <label className="block sm:col-span-4"><span className="label">Reason</span><input name="reason" required className="input" placeholder="Repair" /></label>
            <button className="btn-dark self-end sm:w-fit">Block Dates</button>
          </form>
        </section>
      )}

      {owner && (
        // New plan WF-5-4 (Website-First p.6, Dec 3, 2026): spare units kept back on every channel, while the switch is on
        <details className="card mt-5 p-5" data-stock-buffers>
          <summary className="cursor-pointer text-lg font-black">Spare Units Kept Back{buffers.size ? ` (${buffers.size})` : ""}</summary>
          <p className="mt-1 text-sm text-muted">
            Keep some units of an item back so they are never booked (a spare in case one breaks). An item with 3 units and 1 kept back shows 2 available everywhere. For items that share units, set it on one of them only.{" "}
            {stl.stockBufferOn === true ? <b className="text-navy">The switch is on.</b> : <b className="text-[#8A1C14]">The switch &ldquo;Keep spare units back&rdquo; is off (Settings), so these numbers are saved but do not change stock yet.</b>}
          </p>
          <form action={saveStockBuffersAction} className="mt-3">
            <div className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              {products.map((p) => (
                <label key={p.id} className="flex items-center justify-between gap-2">
                  <span>{p.name}</span>
                  <input name={`buffer_${p.id}`} type="number" min={0} defaultValue={buffers.get(p.id) ?? 0} className="input w-20" data-stock-buffer={p.id} />
                </label>
              ))}
            </div>
            <button className="btn-dark mt-3">Save Spare Units</button>
          </form>
        </details>
      )}

      {owner && (
        <form action={addUnitAction} className="card mt-5 grid gap-3 p-5 sm:grid-cols-3" data-unit-form>
          <h2 className="text-lg font-black sm:col-span-3">Add a Unit</h2>
          <label className="block"><span className="label">Item</span><select name="productId" required className="input">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="block"><span className="label">Unit ID</span><input name="code" required className="input font-mono" placeholder="CASTLE-01" /></label>
          <label className="block"><span className="label">Condition</span><select name="condition" className="input" defaultValue={conditionsShown[0]?.id ?? "good"}>{conditionsShown.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="block"><span className="label">Serial Number</span><input name="serial" className="input" /></label>
          <label className="block"><span className="label">Model</span><input name="model" className="input" /></label>
          <label className="block"><span className="label">Storage Location</span><input name="location" className="input" placeholder="Warehouse, shelf 2" list="storage-places" />
            {/* Deep check A-34: the storage places by name (when two or more are set) */}
            <datalist id="storage-places">{(await import("@/lib/storage-places")).parsePlaces(stl.storagePlaces).map((p) => <option key={p.name} value={p.name} />)}</datalist></label>
          <label className="block"><span className="label">Purchase Date</span><input name="purchaseDate" type="date" className="input" /></label>
          <label className="block"><span className="label">Purchase Price</span><input name="purchasePrice" inputMode="decimal" className="input" placeholder="1200.00" /></label>
          <label className="block"><span className="label">Replacement Value</span><input name="replacementValue" inputMode="decimal" className="input" placeholder="1500.00" /></label>
          <label className="block sm:col-span-3"><span className="label">Notes</span><input name="notes" className="input" /></label>
          <button className="btn-dark sm:col-span-3 sm:w-fit">Add Unit</button>
        </form>
      )}
    </div>
  );
}
