import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import { SURFACES, SURFACE_LABEL, parseSurfaceRules } from "@/lib/surface-rules";

export const metadata = { title: "Surface Accessories | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * New plan A458 (Dec 3, 2026): surface load options. The switch and the rules are in All Settings (Off to start); the
 * customer question waits here as a draft for Abraham's OK (the website asks nothing; the phone's site question is a
 * draft prompt on the Phone pages). Owner only. Saves surfaceQuestionWordsDraft and surfaceQuestionWords.
 */
export default async function SurfaceAccessoriesPage() {
  await requireOwner("/admin/owner-settings/surface-accessories");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.surfaceAccessoriesOn === true || st.surfaceAccessoriesOn === "true";
  const rules = parseSurfaceRules(st.surfaceAccessoryRules);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Surface Accessories
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Surface Accessories</h1>
      <p className="mb-4 mt-1 text-muted">Staff pick the setup surface on New Booking and Edit Order, and the free accessories for it (for example stakes on grass, sandbags on concrete) are added to the order for the crew. Nothing is charged and customers are not asked.</p>
      <section className="card space-y-1 p-4 text-sm" data-surface-accessories-settings>
        <p><b>Setup Surface Adds Free Accessories:</b> {on ? "On" : "Off"}</p>
        <ul className="list-disc pl-5">
          {SURFACES.map((s) => (
            <li key={s}>
              {SURFACE_LABEL[s]}: {(rules.get(s) ?? []).map((i) => `${i.accessory} × ${i.qty}${i.per ? ` per ${i.per}` : " per order"}`).join(", ") || "nothing"}
            </li>
          ))}
        </ul>
        <p><Link className="font-semibold text-navy underline" href="/admin/config?q=surface">Change This in All Settings</Link></p>
      </section>
      <DraftWordsForm id="surfaceQuestion" title={DRAFT_WORDS.surfaceQuestion.title} help={DRAFT_WORDS.surfaceQuestion.help} {...draftWordsState("surfaceQuestion", st)} />
    </div>
  );
}
