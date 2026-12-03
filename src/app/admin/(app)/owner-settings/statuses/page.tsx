import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { loadWords, word } from "@/lib/customer-words";
import { STATUS_GROUPS, statusList, type StatusGroup } from "@/lib/status-lists";
import StatusListsEditor from "./StatusListsEditor";

export const metadata = { title: "Statuses | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const HELP: Record<StatusGroup, string> = {
  order: "The order of the statuses in the Orders filter. Rename them in Wording, Order status names.",
  stage: "The driver's stages on Deliveries. A stage turned off hides its button. Rename them in Wording, Delivery stage names.",
  unit: "The statuses a unit can be given on Equipment units. A status turned off is not offered (a unit already in it keeps it). Rename them in Wording.",
  condition: "The conditions offered when a unit is added. Rename them here.",
};

/** Item 44 (new plan, Abraham, Dec 2, 2026): Settings > Statuses. Owner only. */
export default async function StatusesPage() {
  await requireOwner("/admin/owner-settings/statuses");
  await loadWords();
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const groups = (Object.keys(STATUS_GROUPS) as StatusGroup[]).map((id) => ({
    id,
    title: STATUS_GROUPS[id].title,
    help: HELP[id],
    entries: statusList(id, st).map((e) => ({ ...e, shown: e.name ?? (STATUS_GROUPS[id].wordPrefix ? word(`${STATUS_GROUPS[id].wordPrefix}${e.id}`) : e.id) })),
  }));
  return (
    <div className="w-full max-w-4xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Orders
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Statuses</h1>
      <p className="mb-4 mt-1 text-muted">
        Reorder, turn off and add order statuses, delivery stages, unit statuses and conditions. With nothing changed everything works as today. An added entry is kept and marked Needs Claude to Connect until it is used. Which stages send which text is set with the customer texts. Rename built-in names in <Link className="underline" href="/admin/config?q=words">Wording</Link>.
      </p>
      <StatusListsEditor groups={groups} />
    </div>
  );
}
