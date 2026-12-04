import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { myTaskBadge } from "@/lib/tasks";
import { inboxUnreadCount } from "@/lib/inbox";
import Sidebar from "@/components/Sidebar";
import RecordingFlagsBanner from "@/components/staff/RecordingFlagsBanner";
import NewOrderAlerts from "@/components/staff/NewOrderAlerts";
import DateInputHints from "@/components/DateInputHints";
import FormAutosave from "@/components/admin/FormAutosave";
import { SwitchStyleProvider } from "@/components/Segmented";
import { logoutAction } from "../login/actions";
import { after } from "next/server";
import { runWhileAwake } from "@/lib/cron-schedule";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Hup Up Attractions", robots: { index: false } };

/** The Bookkeeping tab names in the Owner's words for the side menu (Settings > Wording). */
async function sidebarBookNames() {
  await (await import("@/lib/customer-words")).loadWords();
  return (await import("@/lib/bookkeeping-tab-names")).bookTabNamesForMenu();
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireAdmin();
  const sections = await (await import("@/lib/staff-perms")).allowedSections(staff).catch(() => null);
  // M1 alternative (Dec 3, 2026): Hotline prompts in a Secretary's menu while the Owner's draft switch is on
  const pd = await import("@/lib/prompt-drafters");
  const extra = pd.secretaryMayDraft(staff.role, await pd.secretaryDraftsOn().catch(() => false)) ? [pd.PROMPTS_PATH] : [];
  // decided item A3 (Off by default): All Settings, read only, in the Secretary's menu
  if (staff.role === "secretary" && (await (await import("@/lib/auth")).configSecretaryView())) extra.push("/admin/config");
  // Staff are using Admin, so the database is awake anyway: the time-sensitive jobs get a chance to run, after the page
  // decided item A4: the switch style (the pill by default)
  const st = (await (await import("@/lib/settings")).getSettings().catch(() => null)) as unknown as Record<string, unknown> | null;
  const switchStyle = st?.switchStyle === "toggle" ? "toggle" : "pill";
  // decided item A12: the Owner's menu order and the entries hidden per role (empty = the decided menu)
  const { parseHidden } = await import("@/lib/nav-arrange");
  const menu = { order: String(st?.menuOrder ?? ""), hidden: parseHidden(String((staff.role === "secretary" ? st?.menuHideSecretary : staff.role === "delivery" ? st?.menuHideDelivery : "") ?? "")) };
  after(() => runWhileAwake().catch((e) => console.error("[run while awake]", e)));
  return (
    <SwitchStyleProvider value={switchStyle}>
    <div className="min-h-screen bg-bg lg:flex">
      <Suspense fallback={null}>
        <Sidebar bookNames={await sidebarBookNames()} logout={logoutAction} role={staff.role} sections={sections} extra={extra} menu={menu} renames={(await import("@/lib/screen-labels")).renamesFor(st)} name={staff.name} taskBadge={await myTaskBadge(staff)} inboxUnread={staff.role === "owner" ? await inboxUnreadCount() : 0} />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">
        {/* Abraham, Nov 29, 2026, 3:40 PM: recordings whose words a saved setting made wrong, on every Admin page for the
            Owner right after saving, until each new recording is uploaded (with the A / B choice per line) */}
        {staff.role === "owner" && <RecordingFlagsBanner choices />}
        {/* New plan A526 (browserAlertsOn, Off): browser pop-ups for new website orders and inquiries */}
        {staff.role !== "delivery" && st?.browserAlertsOn === true && <NewOrderAlerts />}
        {children}
      </main>
      <DateInputHints />
      {/* A610: autosave of long forms (adminAutosaveOn, Off) */}
      {((await (await import("@/lib/settings")).getSettings().catch(() => null)) as Record<string, unknown> | null)?.adminAutosaveOn === true && <FormAutosave />}
    </div>
    </SwitchStyleProvider>
  );
}
