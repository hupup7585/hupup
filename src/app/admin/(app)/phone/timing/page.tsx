import { PIECE_SECONDS } from "@/lib/vm-audio";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PHONE_TIMERS, timerValues } from "@/lib/ivr/timers";

export const metadata = { title: "Phone timing | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Phone timing (Admin handoff Phase 3, section 9A, Nov 26, 2026), Owner only: every wait on the phone line, its value
 * now, its starting value and a plain-English explanation. Changes go through All settings (draft, publish, history,
 * undo), so nothing reaches callers until it is published.
 */
export default async function PhoneTimingPage() {
  await requireOwner();
  const now = timerValues((await getSettings()) as Record<string, unknown>);
  return (
    <div className="w-full" data-phone-timing>
      <h1 className="text-2xl font-black sm:text-3xl">Phone Timing</h1>
      <p className="mb-4 mt-1 text-muted">
        Every wait the phone line uses, in seconds unless it says otherwise. The starting values are exactly what the phone used before this page existed. To change one,
        choose Change: it opens in All settings as a draft, and callers hear the new timing only after you publish it.
      </p>
      <div className="grid gap-3">
        {PHONE_TIMERS.map((t) => (
          <div key={t.key} className="card p-4" data-timer={t.key}>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-bold">{t.label}</span>
              <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]">Now: {now[t.key]}</span>
              {now[t.key] !== t.default && <span className="rounded-full bg-[#FFF8E1] px-2 text-xs font-bold text-[#5C4600]">Changed from {t.default}</span>}
            </div>
            <dl className="mt-1 grid gap-0.5 text-sm">
              <div><dt className="inline font-semibold">What It Does: </dt><dd className="inline text-muted">{t.what}</dd></div>
              <div><dt className="inline font-semibold">Where the Caller Meets It: </dt><dd className="inline text-muted">{t.where}</dd></div>
              <div><dt className="inline font-semibold">If You Change It: </dt><dd className="inline text-muted">{t.ifChanged} Allowed from {t.min} to {t.max}.</dd></div>
            </dl>
            <Link className="mt-1 inline-block text-sm font-semibold text-navy underline" href={{ pathname: "/admin/config", query: { q: t.key } }}>Change</Link>
          </div>
        ))}
      </div>
      <section className="card mt-5 p-4" data-timers-choices>
        <h2 className="font-bold">No Key, Wrong Key and Other Choices</h2>
        <p className="mt-1 text-sm text-muted">
          These are on <Link className="font-semibold text-navy underline" href={{ pathname: "/admin/config", query: { q: "Phone: timing" } }}>All Settings, Phone: Timing</Link>, each with what it does:
        </p>
        <ul className="mt-1 list-disc pl-5 text-sm text-muted">
          <li>What happens after the main menu plays its last time with no key (hang up, the operator or voicemail), and the line before it.</li>
          <li>Every other screen with no key: the no-key line, the ending (hang up, operator, voicemail, main menu), and one screen&apos;s own values.</li>
          <li>How many wrong keys in a row, what happens then, and the wrong-key line.</li>
          <li>Speech or keypad only for the name and the email (the keypad questions wait for the Owner&apos;s words).</li>
          <li>What no key means at the rental terms, order texts, the card payment offer and the card-or-link choice.</li>
          <li>The lines that wait out a staff call that ended early, and the staff voicemail access code.</li>
        </ul>
      </section>
      <section className="card mt-5 p-4" data-timers-locked>
        <h2 className="font-bold">Fixed for Safety (Not Changed Here)</h2>
        <ul className="mt-1 list-disc pl-5 text-sm text-muted">
          <li>Voicemail password by phone: at most 5 wrong tries, and the lock at least 5 minutes. A higher number would make guessing a password easier. Three lockouts within a day lock it for 24 hours.</li>
          <li>Voicemail playback is sent in pieces of {PIECE_SECONDS} seconds. The spoken keys line (vm_during) says &quot;go back 5 seconds&quot;, so the length changes only together with new words the Owner approves.</li>
          <li>Order texts: no key never counts as yes. Texting needs the caller&apos;s own key press (the law).</li>
        </ul>
      </section>
      <section className="card mt-5 p-4" data-timers-not-built>
        <h2 className="font-bold">Not Built yet (Needs Claude to Connect)</h2>
        <ul className="mt-1 list-disc pl-5 text-sm text-muted">
          <li>The quiet that ends a spoken answer, set for each question.</li>
          <li>The quiet that ends a message, the longest message and the greeting restarts, set for each voicemail box.</li>
          <li>A pause line of any length on Phone screens (in the Phone screens editor).</li>
        </ul>
      </section>
    </div>
  );
}
