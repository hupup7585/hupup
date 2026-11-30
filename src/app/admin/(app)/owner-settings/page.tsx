import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { SETTINGS_TILES } from "@/lib/settings-tiles";

export const metadata = { title: "Settings | Hup Up Attractions" };

/**
 * Settings (Abraham, Nov 28, 2026, 11:43 to 11:51 PM): Owner only, laid out like the dashboard, one card per section.
 * The search finds any setting by name on All settings. Each setting keeps its explanation, history, Undo last
 * change and Reset to original.
 */
export default async function OwnerSettingsPage() {
  await requireOwner();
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
    </div>
  );
}
