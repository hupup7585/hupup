import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { WORD_SECTIONS } from "@/lib/customer-words";
import { listTranslations, translatableDefs, translationRules } from "@/lib/word-translations";
import { trustedMsg } from "@/lib/url-message";
import { saveTranslationAction } from "./actions";

export const metadata = { title: "Translations | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** A838: the Owner's translations of the customer words (Off to start; never shown to customers until approved). */
export default async function TranslationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/words/translations");
  const sp = await searchParams;
  const rules = translationRules((await getSettings()) as unknown as Record<string, unknown>);
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="mx-auto max-w-4xl p-4">
      <p className="mb-2 text-sm"><Link href="/admin/owner-settings/words" className="underline">Back to Wording</Link></p>
      <h1 className="mb-2 text-2xl font-bold">Translations</h1>
      {!rules.on ? (
        <p className="card p-5" data-translations-off>Translations are Off. Turn on &ldquo;Translations of the customer words: page on&rdquo; in All Settings to use this page.</p>
      ) : (
        await (async () => {
          const saved = await listTranslations();
          const defs = translatableDefs();
          return (
            <>
              <p className="mb-4 text-sm text-muted" data-translations-status>
                Language: {rules.language || "not chosen yet (All Settings)"}. {saved.size} of {defs.length} written. {rules.ready ? "Approved." : "Not approved yet: customers see English only."} The English words never change here.
              </p>
              {ok && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-navy">{ok}</p>}
              {err && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-red-700">{err}</p>}
              {defs.map((d) => (
                <form key={d.id} id={d.id} action={saveTranslationAction} className="card mb-3 p-4" data-translation={d.id}>
                  <input type="hidden" name="id" value={d.id} />
                  <p className="text-xs text-muted">{WORD_SECTIONS[d.section]?.title ?? d.section}</p>
                  <p className="font-semibold">{d.label}</p>
                  <p className="mb-2 whitespace-pre-wrap text-sm">{d.text}</p>
                  <textarea name="text" dir="auto" aria-label={`Translation of ${d.label}`} className="input min-h-20 w-full" defaultValue={saved.get(d.id) ?? ""} placeholder="The translation (leave empty for English)" maxLength={(d.max ?? 500) + 50} />
                  {d.blanks.length > 0 && <p className="mt-1 text-xs text-muted">Keep {d.blanks.map((b) => `{${b}}`).join(", ")} in the translation.</p>}
                  <SubmitButton className="btn-dark mt-2">Save Translation</SubmitButton>
                </form>
              ))}
            </>
          );
        })()
      )}
    </div>
  );
}
