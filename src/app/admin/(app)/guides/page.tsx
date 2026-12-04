import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import Link from "next/link";
import { GUIDES } from "@/lib/guides.generated";
import { GuideDoc as Doc } from "@/components/admin/GuideDoc";

/**
 * Plan O30, O31, O64 (Dec 3, 2026): the incident plan, the outage guide and the safety switches, for the Owner and the
 * Secretary. The words come from docs/handover (generated into src/lib/guides.generated.ts). Staff only.
 */
const TITLES: Record<string, string> = {
  "incident-plan": "Incident Plan",
  "outage-guide": "Outage Guide",
  "safety-switches": "Safety Switches",
  "owner-guide": "Owner Guide",
  "office-staff-guide": "Office Staff Guide",
  "driver-guide": "Driver Guide",
  "admin-setup-guide": "Admin Setup Guide",
  "training-walkthrough": "Training Walkthrough",
  "releases-and-branches": "Releases and Branches",
};

export default async function GuidesPage() {
  await requireStaff(["owner", "secretary"]);
  const backup = String(((await getSettings()) as unknown as Record<string, unknown>).incidentBackupContact ?? "").trim();
  return (
    <div className="w-full" data-guides>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Guides</h1>
      <p className="mb-5 text-muted">What to do when something goes wrong. Call Abraham first{backup ? <>; if Abraham cannot be reached, call <b data-incident-backup>{backup}</b></> : ""}.</p>
      <nav className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Guides">
        {Object.keys(GUIDES).map((id) => (
          <Link key={id} className="text-navy underline" href={{ hash: id }}>{TITLES[id] ?? id}</Link>
        ))}
      </nav>
      {Object.entries(GUIDES).map(([id, text]) => (
        <section key={id} id={id} className="card mb-5 p-5" data-guide={id}>
          <h2 className="mb-2 text-lg font-bold">{TITLES[id] ?? id}</h2>
          <Doc text={text} />
        </section>
      ))}
    </div>
  );
}
