import { orderPath } from "@/lib/order-path";
import { trustedMsg } from "@/lib/url-message";
import { setOrderFlagAction, setTbdAction } from "./more-actions";

/** New plan A323 / A336 / A581 (Dec 3, 2026): attention flag, time To Be Decided and the pickup sheet link. Nothing while all Off. */
export default async function OrderMoreBox({ orderId, role, st, sp }: { orderId: number; role: string; st: Record<string, unknown>; sp: { om?: string; oms?: string } }) {
  const L = await import("@/lib/order-more");
  const flags = L.leadFlagsOn(st), tbdOn = L.orderTbdOn(st), sheet = L.pickupSheetOn(st);
  if (role === "delivery" || (!flags && !tbdOn && !sheet)) return null;
  const list = L.parseFlags(st.leadFlagList);
  const cur = flags ? (await L.flagsFor("order", [orderId])).get(orderId) ?? null : null;
  const tbd = tbdOn ? await L.tbdOf(orderId) : null;
  const msg = trustedMsg(sp.om, sp.oms);
  return (
    <section id="order-more" className="card mb-5 grid gap-3 p-4 text-sm" data-order-more>
      {msg && <p className="font-semibold" role="status">{msg}</p>}
      {flags && (
        <form action={setOrderFlagAction} className="flex flex-wrap items-end gap-2" data-order-flag>
          <input type="hidden" name="orderId" value={orderId} />
          <label className="block"><span className="label">Attention Flag</span>
            <select name="flag" defaultValue={cur?.name ?? ""} className="input">
              <option value="">No Flag</option>
              {list.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
              {cur && !list.some((f) => f.name === cur.name) && <option value={cur.name}>{cur.name}</option>}
            </select>
          </label>
          {cur && <span className="rounded px-2 py-0.5 text-xs font-bold text-white" style={{ background: L.FLAG_COLORS[cur.color] }}>{cur.name}</span>}
          <button className="btn-ghost" type="submit">Save Flag</button>
        </form>
      )}
      {tbd && (
        <form action={setTbdAction} className="flex flex-wrap items-center gap-3" data-order-tbd>
          <input type="hidden" name="orderId" value={orderId} />
          <label className="flex items-center gap-2"><input type="checkbox" name="delivery" value="1" defaultChecked={tbd.delivery} /> Delivery Time to Be Decided</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="pickup" value="1" defaultChecked={tbd.pickup} /> Pickup Time to Be Decided</label>
          <button className="btn-ghost" type="submit">Save Times</button>
        </form>
      )}
      {sheet && <p><a className="text-navy underline" href={`${orderPath(orderId)}/pickup-sheet`} data-pickup-sheet-link>Print Customer Pickup Sheet</a></p>}
    </section>
  );
}
