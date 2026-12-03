import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { SETTINGS_TILES } from "@/lib/settings-tiles";

export const metadata = { title: "Settings | Hup Up Attractions" };

/**
 * Settings (Abraham, Nov 28, 2026, 11:43 to 11:51 PM): Owner only, laid out like the dashboard, one card per section.
 * The search finds any setting by name on All settings. Each setting keeps its explanation, history, Undo last
 * change and Reset to original.
 */
import { notEditableList } from "@/lib/settings-not-editable";

export default async function OwnerSettingsPage() {
  await requireOwner("/admin/owner-settings");
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Settings</h1>
      <p className="mb-4 mt-1 text-muted">Every setting of the Admin website in one place. Open a section to change it. Each setting shows what it does, its history, Undo last change and Reset to original; nothing changes for customers until you save or publish it.</p>
      <form action="/admin/config" className="mb-5 flex w-full gap-2" role="search" data-settings-search>
        <input name="q" className="input" placeholder="Find a setting by name (for example: delivery, Shabbos, refund)" aria-label="Find a setting" />
        <button className="btn-ghost">Find</button>
      </form>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-settings-tiles>
        {SETTINGS_TILES.map((t) => (
          <section key={t.title} className="card p-5" data-settings-tile={t.title}>
            <h2 className="text-lg font-bold">{t.title}</h2>
            <p className="mb-3 mt-1 text-sm text-muted">{t.help}</p>
            <ul className="grid gap-1.5">
              {t.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="font-semibold text-navy underline-offset-2 hover:underline">{label}</Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {/* Settings plan step 9: what is not on Settings yet, in plain English */}
      <section className="card mt-6 p-5" data-not-editable-yet>
        <h2 className="text-lg font-bold">Not Editable Yet</h2>
        <p className="mb-3 mt-1 text-sm text-muted">These parts cannot be changed from Settings yet. Each line goes away once it is built. Until then, ask for a change and it is done for you.</p>
        <ul className="grid gap-2 text-sm">
          {(await notEditableList((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)).map((n, i) => (
            <li key={`${n.area}-${i}`} data-not-editable={n.area}>
              <b>{n.area}:</b> {n.what}
              {n.why && <span className="text-muted"> {n.why}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
