import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { PageHeader, Section } from "@/components/staff/ui";
import { loadMenuNames, menuGroups } from "@/lib/menu-names";
import { MenuNamesForm } from "./MenuNamesForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Menu Names · Hup Up Attractions", robots: { index: false } };

/** Q54 (Abraham, Dec 1, 2026, 10:36 PM ET): the phone menu names the call log shows. Owner only by default; grantable. */
export default async function MenuNamesPage() {
  const me = await requireAdmin();
  const { can, homeOf } = await import("@/lib/staff-perms");
  if (!(await can(me, "action:renameMenus"))) redirect(await homeOf(me));
  const saved = await loadMenuNames();
  const rows = menuGroups().map((g) => ({ id: g.id, plain: g.name, current: saved[g.id] ?? g.name, steps: g.steps.length }));
  return (
    <div className="w-full space-y-6">
      <PageHeader title="Menu Names" subtitle="The name of each phone menu in the call log. For Admin only: callers never hear these names and no recording changes." />
      <Section title="Rename Menus">
        <p className="mb-3 text-sm text-muted">Each call keeps the menu&rsquo;s fixed ID, so a new name shows on every past and new call at once. Leave a box as it is, or empty, to keep the plain name.</p>
        <MenuNamesForm rows={rows} />
      </Section>
    </div>
  );
}
