import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { formatPhone, toE164 } from "@/lib/phone";
import { dndPhones } from "@/lib/ivr/routing";
import { setMyDnd } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Do Not Disturb · Hup Up Attractions", robots: { index: false } };

/** New plan (Rental spec 10.2, checklist #9): Do Not Disturb for your own phone. */
export default async function DndPage() {
  const me = await requireAdmin();
  const st = (await getSettings()) as Record<string, unknown>;
  const list = dndPhones(st);
  const mine = toE164(me.phone);
  const allowed = me.role === "owner" || st.staffDndWho === "staff";
  const on = Boolean(mine && list.has(mine));
  return (
    <div className="w-full max-w-2xl">
      <h1 className="mb-2 text-2xl font-black sm:text-3xl">Do Not Disturb</h1>
      <p className="mb-4 text-muted">While Do Not Disturb is on, the hotline never rings your phone. Callers go to the next phone on the list, or to voicemail when no one else is on it.</p>
      <div className="card mb-4 p-4" data-dnd-mine>
        <p className="mb-2 font-bold">Your Phone: {mine ? formatPhone(mine) : "Not set"} · {on ? "Do Not Disturb Is On" : "Rings as Usual"}</p>
        {allowed && mine ? (
          <form action={setMyDnd.bind(null, !on)}>
            <button className="btn-primary">{on ? "Turn Off Do Not Disturb" : "Turn On Do Not Disturb"}</button>
          </form>
        ) : (
          <p className="text-sm text-muted">Only the Owner can change Do Not Disturb. Ask the Owner, or the Owner can let each staff member change it in Settings.</p>
        )}
      </div>
      {me.role === "owner" && (
        <div className="card p-4" data-dnd-list>
          <p className="mb-2 font-bold">Phones on Do Not Disturb Now</p>
          {list.size === 0 ? <p className="text-sm text-muted">None. Every phone on the ring lists rings.</p> : <ul className="text-sm">{[...list].map((p) => <li key={p}>{formatPhone(p)}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}
