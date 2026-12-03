import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { BLOCKS } from "@/lib/building-blocks";
import { PHONE_TIMERS, timerValues } from "@/lib/ivr/timers";
import { SCREENS, screenLabel } from "@/lib/ivr/screens";
import { writtenShabbos } from "@/lib/written-shabbos";

export const metadata = { title: "Building Blocks | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Building blocks (new plan 3E, Dec 2, 2026), Owner only: every kind of step on the phone line today, what it does,
 * its settings with today's values (changed on Phone timing), and the screens that use it.
 */
export default async function BuildingBlocksPage() {
  await requireOwner("/admin/phone/screens/building-blocks");
  const values = timerValues((await getSettings()) as Record<string, unknown>);
  const all = Object.keys(SCREENS);
  return (
    <div className="w-full" data-building-blocks-page>
      <p className="mb-2 text-sm"><Link className="text-navy underline" href="/admin/phone/screens">All Phone Screens</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">Building Blocks</h1>
      <p className="mb-5 mt-1 text-muted">Every kind of step the phone line can do today, in plain words, with its settings and the screens that use it. Change a wait on <Link className="text-navy underline" href="/admin/phone/timing">Phone Timing</Link>.</p>
      <div className="grid gap-4">
        {BLOCKS.map((b) => {
          const screens = b.screens(all);
          return (
            <section key={b.name} className="card p-5" data-block={b.name}>
              <h2 className="text-lg font-black">{b.name}</h2>
              <p className="mt-1 text-sm">{writtenShabbos(b.what)}</p>
              {(b.timers.length > 0 || b.other) && <h3 className="mt-3 text-sm font-bold">Settings</h3>}
              {b.timers.length > 0 && (
                <ul className="grid gap-1 text-sm" data-block-settings>
                  {b.timers.map((k) => {
                    const t = PHONE_TIMERS.find((x) => x.key === k)!;
                    return (
                      <li key={k}>
                        <span className="font-semibold">{writtenShabbos(t.label)}: {values[k]}</span>
                        {values[k] !== t.default ? <span className="text-muted"> (starting value {t.default})</span> : null}
                        <span className="block text-muted">{writtenShabbos(t.what)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {b.other && <p className="text-sm text-muted">{b.other}</p>}
              <h3 className="mt-3 text-sm font-bold">Screens That Use It</h3>
              {screens.length ? (
                <p className="text-sm" data-block-screens={screens.length}>
                  {screens.slice(0, 15).map((x, i) => <span key={x}>{i ? ", " : ""}<Link className="text-navy underline" href={`/admin/phone/screens/${encodeURIComponent(x)}`}>{screenLabel(x)}</Link></span>)}
                  {screens.length > 15 ? <span className="text-muted"> and {screens.length - 15} more</span> : null}
                </p>
              ) : (
                <p className="text-sm text-muted">Used inside the call steps, not on one screen of its own.</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
