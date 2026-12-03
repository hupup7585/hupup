import { requireOwner } from "@/lib/auth";
import { PageHeader, Section } from "@/components/staff/ui";
import { getSettings } from "@/lib/settings";
import { PRONUNCIATION_CONNECTED, pronunciationList } from "@/lib/pronunciation";
import PronunciationForm from "./PronunciationForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pronunciation · Hup Up Attractions", robots: { index: false } };

/** Item 73 (new plan, Abraham, Dec 2, 2026): Hotline prompts > Pronunciation. Owner only. */
export default async function PronunciationPage() {
  await requireOwner("/admin/phone/pronunciation");
  const list = pronunciationList((await getSettings()) as unknown as Record<string, unknown>);
  return (
    <div className="w-full space-y-6">
      <PageHeader title="Pronunciation" subtitle="How the live voice says a word: the word as written, and how the voice should say it." />
      <Section title="Words">
        {!PRONUNCIATION_CONNECTED && (
          <p className="mb-3">
            <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>{" "}
            <span className="text-sm text-muted">Until it is connected the phone says Chanukah as &ldquo;Hanukkah&rdquo; and Chol Hamoed as &ldquo;Hola moed&rdquo;, as today.</span>
          </p>
        )}
        <p className="mb-3 text-sm text-muted">Dates (&ldquo;Sunday, November twenty-second&rdquo;), Saturday said as Shabbos and &ldquo;1 dollar&rdquo; are recordings and do not change here.</p>
        <PronunciationForm initial={list} />
      </Section>
    </div>
  );
}
