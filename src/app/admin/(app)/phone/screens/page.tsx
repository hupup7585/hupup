import { liveHallSlots } from "@/lib/ivr/hall-slots";
import { UNREACHED_SCREENS } from "@/lib/ivr/unreached.generated";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { allSlots } from "@/lib/recording-slots";
import { customSlots } from "@/lib/custom-slots";
import { catalogItems } from "@/lib/slot-status";
import { db, schema } from "@/lib/db";
import { SCREENS, screenLabel } from "@/lib/ivr/screens";
import { screenHasDraft, screensInCallerOrder, searchScreens } from "@/lib/ivr/screen-order";
import { draftChanges, editingEditor } from "@/lib/screen-drafts";
import { addOwnScreenAction, loadDocMenuDraftAction } from "./actions";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { SCREEN_EXPLANATIONS } from "@/lib/ivr/screen-explanations";
import DraftBanner from "./DraftBanner";
import { PHONE_WIDE_LINKS } from "@/lib/screen-settings-links";
import { getSettings } from "@/lib/settings";
import { editorSwitchRows } from "@/lib/editor-switches";

export const metadata = { title: "Phone screens | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** What each building block of the phone line does (everything already built), in plain words. */
const BLOCKS: [string, string][] = [
  ["Play recordings", "Plays one or more recorded lines in order. A line with no recording is read by the Google voice from its exact text."],
  ["Combined recording", "One recording for all of a menu's fixed lines. Once it is chosen, it plays instead of the separate lines."],
  ["Wait for a key", "Waits for the caller to press a key and does what that key is set to do. Star goes back, pound skips where a skip is allowed."],
  ["Keypad typing", "Takes numbers typed on the keypad: a date, quantity, zip code, phone number, order number or card number."],
  ["Spoken words", "Takes words said after the tone: a name, a street or a town, then reads them back."],
  ["Look something up", "Checks an item, stock on a date, whether a day is open, an address, a hall, an order or a customer."],
  ["Cart changes", "Adds an item, changes a quantity or removes an item from the cart."],
  ["Read the cart", "Reads each day in the cart and the total, before sales tax."],
  ["Take payment", "Card payment on the phone (Sola), or a payment link by text or email."],
  ["Send a text", "Sends a text or picture text to the caller (the catalog, a confirmation, a text set on a key)."],
  ["Ring a person", "Rings a staff extension with its hours, its ring list and its voicemail."],
  ["Voicemail", "Plays the box greeting, then records the caller's message into that box."],
  ["Go to a menu or step", "Sends the caller to another menu or step."],
  ["Go back or skip", "Star goes back one step; pound skips, only where a skip is allowed."],
  ["Goodbye", "Plays the goodbye line and hangs up."],
];

/** Where each kind of changing part gets its recordings (the recording groups), and how many are recorded. */
const PARTS: [string, string, RegExp][] = [
  ["Numbers", "Prices, quantities and order numbers, said one recording per number word or digit.", /number/i],
  ["Names", "Item names and rental types (customer names are said by the Google voice).", /item|rental|type/i],
  ["Dates and times", "Every date as weekday, month and ordinal day, and every time.", /dates and times/i],
  ["Addresses", "Streets, towns, zip codes, units and address words.", /street|town|zip|unit|address/i],
  ["Letters and digits", "For spelling and codes.", /letter/i],
  ["Cart details and totals", "Cart lines are recorded lines with the items, dates and money said from the groups above.", /^cart/i],
  ["Hours", "Key 7 reads the hours from the Hours page with the number and date word recordings, or plays its own recordings set on the Key 7 screen.", /dates and times|number clips/i],
];

const DOC_MENU: [string, string, string][] = [
  ["1", "Reservations and bookings", "Reservations and bookings"],
  ["2", "Instructions for the equipment", "Instructions for the equipment"],
  ["3", "Customer service", "Our attractions"],
  ["4", "Help during a rental", "Customer service"],
  ["5", "Delivery and pickup", "Help during a rental"],
  ["6", "Our attractions and services", "Delivery and pickup"],
  ["7", "Hours", "Hours"],
  ["8", "Catalog by text or email", "Schools, corporate events and organizations"],
  ["9", "Feedback and comments", "General voicemail"],
  ["0", "Operator", "Operator"],
];

export default async function ScreensPage({ searchParams }: { searchParams?: Promise<{ ok?: string; err?: string; q?: string }> }) {
  await requireOwner("/admin/phone/screens");
  const sp = (await searchParams) ?? {};
  const q = String(sp.q ?? "").slice(0, 100);
  const slots = allSlots(await catalogItems(), {}, [...(await customSlots()), ...(await liveHallSlots())]);
  const inUse = new Set((await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts)).filter((r) => r.rec).map((r) => r.key));
  const groups = [...new Set(slots.map((s) => s.group))];
  // New plan 3A item 2: extensions in main-menu key order, screens in the order a caller reaches them, and a search
  const found = searchScreens(q);
  const drafts = await draftChanges();
  const own = (await editingEditor()).own ?? {};
  const areas = new Map<string, string[]>(screensInCallerOrder(found));
  // Deep check MN-02 (Dec 3, 2026): the editor's switches at the top of the page, each with its current value
  const switches = editorSwitchRows((await getSettings()) as Record<string, unknown>);
  return (
    <div className="w-full" data-phone-screens>
      <h1 className="text-2xl font-black sm:text-3xl">Phone Screens</h1>
      <p className="mb-5 mt-1 text-muted">
        Every phone screen, by extension. Open one to see its lines in play order, add or turn off lines, use its combined recording, and set what each key does. Every change is saved as a draft first; callers hear it only after you publish.
      </p>
      {sp.ok && <p className="mb-3 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status">{sp.ok}</p>}
      {sp.err && <p className="mb-3 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}
      <DraftBanner />
      {/* New plan F4 (Rental spec 10.1): the specification's main menu next to the live one, for the Owner's decision (nothing changes) */}
      <details className="card mb-5 p-4 text-sm" data-doc-menu>
        <summary className="cursor-pointer font-bold">Main Menu in the Rental Specification (Draft, Not Live)</summary>
        <p className="mt-2 text-muted">The Complete Rental System specification (section 10.1) lists a different main menu. The live menu stays as it is until you decide; nothing here changes the phone.</p>
        <table className="mt-2 w-full">
          <thead>
            <tr className="text-left text-muted"><th className="py-1">Key</th><th className="py-1">Live Today</th><th className="py-1">In the Specification</th></tr>
          </thead>
          <tbody>
            {DOC_MENU.map(([k, live, doc]) => (
              <tr key={k} className={`border-t border-line ${live === doc ? "" : "font-semibold"}`}><td className="py-1">{k}</td><td className="py-1">{live}</td><td className="py-1">{doc}</td></tr>
            ))}
          </tbody>
        </table>
        <form action={loadDocMenuDraftAction} className="mt-3" data-doc-menu-load>
          <button type="submit" className="btn-ghost !py-1">Load These Keys Into the Draft</button>
          <span className="ml-2 text-muted">Draft only: callers keep the live menu. Publishing waits until the main menu words say the new keys and are approved.</span>
        </form>
      </details>

      <form method="get" className="mb-5 flex flex-wrap items-end gap-2" role="search" data-screens-search>
        <label className="grow">
          <span className="block text-sm font-bold">Find a Screen</span>
          <input name="q" defaultValue={q} className="input w-full" placeholder="A screen's name, its code name, or any word it says" />
        </label>
        <button className="btn-dark" type="submit">Search</button>
        {q && <Link className="text-navy underline" href="/admin/phone/screens">Show All</Link>}
      </form>
      {q && <p className="mb-3 text-sm text-muted" role="status" data-search-count>{found.length} {found.length === 1 ? "screen matches" : "screens match"} &ldquo;{q}&rdquo;.</p>}

      <section className="card mb-5 p-5" data-editor-switches>
        <h2 className="mb-1 text-lg font-black">Editor Switches</h2>
        <ul className="grid gap-0.5 text-sm">
          {switches.map((r) => (
            <li key={r.key}><Link className="font-semibold text-navy underline" href={r.href}>{r.label}</Link>: <span className="font-semibold">{r.value}</span>{r.note && <span className="text-muted"> ({r.note})</span>}</li>
          ))}
        </ul>
      </section>

      <section className="card mb-5 p-5" data-phone-wide-links>
        <h2 className="mb-1 text-lg font-black">Settings for Every Screen</h2>
        <ul className="grid gap-0.5 text-sm">
          {PHONE_WIDE_LINKS.map((l) => (
            <li key={l.href}><Link className="font-semibold text-navy underline" href={l.href}>{l.label}</Link>: <span className="text-muted">{l.what}</span></li>
          ))}
        </ul>
      </section>

      <section className="card mb-5 p-5" data-own-screens>
        <h2 className="mb-1 text-lg font-black">Your Own Screens</h2>
        <p className="mb-3 text-sm text-muted">Screens you add, empty or copied from another screen, with their own lines and keys. Callers reach one only from a key set to go to it, after Make Live, and only with Use the Phone screens editor on (All Settings). Turn a screen off to keep it without callers reaching it. Rename a built screen on <Link className="text-navy underline" href="/admin/phone/menu-names">Menu Names</Link>.</p>
        {Object.keys(own).length > 0 && (
          <ul className="mb-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {Object.entries(own).map(([oid, o]) => (
              <li key={oid}>
                <Link href={`/admin/phone/screens/${encodeURIComponent(`own:${oid}`)}`} className="block rounded-xl border border-line p-3 hover:bg-bg" data-own-screen={oid}>
                  <span className="block font-bold">{o.name}</span>
                  <span className="block text-xs text-muted">{o.on ? "On" : "Off (kept)"}{screenHasDraft(`own:${oid}`, drafts) ? " · Draft, Not on the Phone Line" : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <form action={addOwnScreenAction} className="flex flex-wrap items-end gap-2">
          <label><span className="label">New Screen Name</span><input name="name" className="input" placeholder="e.g. Winter specials" /></label>
          <label><span className="label">Start From</span>
            <select name="copyFrom" className="input w-auto" defaultValue="">
              <option value="">An Empty Screen</option>
              {Object.entries(own).map(([oid, o]) => <option key={oid} value={`own:${oid}`}>A Copy of {o.name}</option>)}
              {Object.keys(SCREENS).map((x) => <option key={x} value={x}>A Copy of {screenLabel(x)}</option>)}
            </select>
          </label>
          <SubmitButton className="btn-dark">Add Screen (As a Draft)</SubmitButton>
        </form>
      </section>

      {[...areas.entries()].map(([area, ids]) => (
        <section key={area} className="card mb-5 p-5" data-screens-area={area}>
          <h2 className="mb-3 text-lg font-black">{area}</h2>
          <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {ids.map((id) => (
              <li key={id}>
                <Link href={`/admin/phone/screens/${encodeURIComponent(id)}`} className="block rounded-xl border border-line p-3 hover:bg-bg">
                  <span className="block font-bold">{screenLabel(id)}</span>
                  {screenHasDraft(id, drafts) && <span className="block text-xs font-bold text-[#8A6A00]" data-screen-state="draft">Draft, Not on the Phone Line</span>}
                  {UNREACHED_SCREENS.includes(id) && <span className="block text-xs font-semibold text-muted" data-not-reached>Not reached (kept so old routes do not break)</span>}
                  <span className="block text-sm text-muted" data-screen-what>{SCREEN_EXPLANATIONS[id]?.what}</span>
                  <span className="block text-xs text-muted">
                    {SCREENS[id].lines.length} lines · keys used: {SCREENS[id].keys || "none"}{SCREENS[id].combos.length ? " · combined recording" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="card mb-5 p-5" data-building-blocks>
        <h2 className="mb-1 text-lg font-black">Building Blocks (Everything Already Built)</h2>
        <p className="mb-3 text-sm"><Link className="font-semibold text-navy underline" href="/admin/phone/screens/building-blocks">Every Building Block, Its Settings and the Screens That Use It</Link></p>
        <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {BLOCKS.map(([name, what]) => (
            <div key={name}>
              <dt className="font-bold">{name}</dt>
              <dd className="text-sm text-muted">{what}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card mb-5 p-5" data-changing-parts>
        <h2 className="mb-1 text-lg font-black">Changing Parts and Their Recordings</h2>
        <p className="mb-2 text-sm"><Link className="font-semibold text-navy underline" href="/admin/phone/screens/changing-parts">Every Changing Part, Its Rule and Its Missing Recordings</Link></p>
        <p className="mb-3 text-sm text-muted">What the phone fills in each call, and the recordings it uses. Open a group to pick or replace its recordings.</p>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PARTS.map(([name, what, re]) => {
            const gs = groups.filter((g) => re.test(g));
            return (
              <div key={name} className="rounded-xl border border-line p-3">
                <div className="font-bold">{name}</div>
                <div className="mb-2 text-sm text-muted">{what}</div>
                <ul className="text-sm">
                  {gs.map((g) => {
                    const list = slots.filter((s) => s.group === g);
                    return (
                      <li key={g}>
                        <Link className="text-navy underline" href={`/admin/phone/prompts/slots?g=${encodeURIComponent(g)}`}>{g}</Link>{" "}
                        <span className="text-muted">({list.filter((s) => inUse.has(s.key)).length} of {list.length} recorded)</span>
                      </li>
                    );
                  })}
                  {!gs.length && <li className="text-muted">Recorded lines on each screen.</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
      <p className="text-sm"><Link className="text-navy underline" href="/admin/phone/screens/recordings">Every Recording Already Made, by Extension</Link></p>
      <p className="text-sm"><Link className="text-navy underline" href="/admin/phone/screens/combined" data-combined-link>Combined Recordings: Which Can Be Made Now</Link></p>
    </div>
  );
}
