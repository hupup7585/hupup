import { liveHallSlots } from "@/lib/ivr/hall-slots";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { allSlots } from "@/lib/recording-slots";
import { customSlots } from "@/lib/custom-slots";
import { catalogItems } from "@/lib/slot-status";
import { PART_CATEGORIES, linesUsing } from "@/lib/changing-parts";
import { writtenShabbos } from "@/lib/written-shabbos";

export const metadata = { title: "Changing Parts | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Changing parts (new plan 3H, Dec 2, 2026), Owner only: every part the phone fills in during a call, the rule it
 * follows today, the recording groups it uses with how many clips are missing, and every line that uses it.
 */
export default async function ChangingPartsPage() {
  await requireOwner("/admin/phone/screens/changing-parts");
  const slots = allSlots(await catalogItems(), {}, [...(await customSlots()), ...(await liveHallSlots())]);
  const recorded = new Set((await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts)).filter((r) => r.rec).map((r) => r.key));
  const groups = [...new Set(slots.map((s) => s.group))];
  return (
    <div className="w-full" data-changing-parts-page>
      <p className="mb-2 text-sm"><Link className="text-navy underline" href="/admin/phone/screens">All Phone Screens</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">Changing Parts</h1>
      <p className="mb-5 mt-1 text-muted">
        What the phone fills in during each call (numbers, prices, dates, names, addresses), the rule it follows today, the recordings it uses, and how many are still missing. Open a group to pick or replace its recordings.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {PART_CATEGORIES.map((c) => {
          const gs = groups.filter((g) => c.groups.test(g));
          const lines = linesUsing(c.vars);
          return (
            <section key={c.name} className="card p-5" data-part={c.name}>
              <h2 className="text-lg font-black">{c.name}</h2>
              <p className="mt-1 text-sm">{writtenShabbos(c.rule)}</p>
              <h3 className="mt-3 text-sm font-bold">Recordings</h3>
              {gs.length ? (
                <ul className="text-sm">
                  {gs.map((g) => {
                    const list = slots.filter((s) => s.group === g);
                    const missing = list.filter((s) => !recorded.has(s.key)).length;
                    return (
                      <li key={g} data-part-group={g}>
                        <Link className="text-navy underline" href={`/admin/phone/prompts/slots?g=${encodeURIComponent(g)}`}>{g}</Link>{" "}
                        <span className={missing ? "font-semibold text-[#C83A2F]" : "text-[#13895C]"} data-part-missing={missing}>
                          {missing ? `${missing} missing` : "none missing"}
                        </span>{" "}
                        <span className="text-muted">({list.length - missing} of {list.length} recorded)</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">Said by the live voice (no recordings).</p>
              )}
              <h3 className="mt-3 text-sm font-bold">Lines That Use It</h3>
              {lines.length ? (
                <p className="text-sm text-muted" data-part-lines={lines.length}>
                  {lines.slice(0, 12).map((l, i) => <span key={l.key}>{i ? "; " : ""}<Link className="underline" href={{ pathname: "/admin/phone/prompts", query: { q: l.key } }}>{writtenShabbos(l.label)}</Link></span>)}
                  {lines.length > 12 ? ` and ${lines.length - 12} more` : ""}
                </p>
              ) : (
                <p className="text-sm text-muted">Built into the call steps (no single line).</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
