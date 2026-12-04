import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, NEW_PLAN_WORD_GROUPS, approvedWords, draftWordsState, type DraftWordsId, type NewPlanWordGroup } from "@/lib/draft-words";

export const metadata = { title: "New Plan Words | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const GROUPS: [NewPlanWordGroup, string, string][] = [
  ["quoteAccept", "Quote: Accept Online", "The box under a quote on the customer's own link (switch: Quotes: Customer Can Accept Online)."],
  ["eventPlan", "Quote: Event Planning Form", "The form under a quote on the customer's own link (switch: Quotes: Event Planning Form on the Customer's Quote)."],
  ["pickupSheet", "Customer Pickup Sheet", "The printed sheet a customer signs when collecting the items (switch: Customer Pickup Sheet)."],
  ["docView", "Quotes and Invoices: Extra Lines", "The guest count, event type and sender lines on quotes and invoices (switches: Show the Event and Show the Sender)."],
  ["survey", "Satisfaction Survey by Phone", "The questions staff read to the customer after the event (Marketing page, switch: Satisfaction Survey by Phone)."],
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Admin deep audit (Dec 4, 2026): the new plan words customers would read, each line a draft and Abraham's approved copy
 * (src/lib/draft-words.ts). A part shows to customers only once every line in it is approved, even with its switch On.
 * Owner only; every save and approval is logged and can be undone. Edits the settings surveyServiceWordsDraft, surveyServiceWords, surveyExperienceWordsDraft, surveyExperienceWords, surveyItemWordsDraft, surveyItemWords, quoteAcceptHeadingWordsDraft, quoteAcceptHeadingWords, quoteAcceptBodyWordsDraft, quoteAcceptBodyWords, quoteAcceptButtonWordsDraft, quoteAcceptButtonWords, quoteAcceptDoneWordsDraft, quoteAcceptDoneWords, eventPlanHeadingWordsDraft, eventPlanHeadingWords, eventPlanBodyWordsDraft, eventPlanBodyWords, eventPlanButtonWordsDraft, eventPlanButtonWords, eventPlanDoneWordsDraft, eventPlanDoneWords, eventPlanErrorWordsDraft, eventPlanErrorWords, pickupSheetTitleWordsDraft, pickupSheetTitleWords, pickupSheetIntroWordsDraft, pickupSheetIntroWords, pickupSheetAgreeWordsDraft, pickupSheetAgreeWords, pickupSheetSignatureWordsDraft, pickupSheetSignatureWords, pickupSheetPrintedNameWordsDraft, pickupSheetPrintedNameWords, pickupSheetDateWordsDraft, pickupSheetDateWords, docViewGuestsWordsDraft, docViewGuestsWords, docViewEventTypeWordsDraft, docViewEventTypeWords, docViewSenderWordsDraft, docViewSenderWords.
 */
export default async function NewPlanWordsPage() {
  await requireOwner("/admin/owner-settings/new-plan-words");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › New Plan Words
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">New Plan Words</h1>
      <p className="mb-4 mt-1 text-muted">Words for new parts customers would see. Each part stays hidden from customers until every line in it is approved, even if its switch is On.</p>
      {GROUPS.map(([g, title, help]) => (
        <section key={g} className="mt-8" data-new-plan-words={g}>
          <h2 className="text-xl font-black">{title}</h2>
          <p className="text-sm text-muted">{help}</p>
          <p className="mt-1 text-sm font-semibold" data-group-state>{approvedWords(g, st) ? "Every line approved: customers see this part while its switch is On." : "Not every line is approved yet: customers do not see this part."}</p>
          {NEW_PLAN_WORD_GROUPS[g].map((f) => {
            const id = `${g}${cap(f)}` as DraftWordsId;
            return <DraftWordsForm key={id} id={id} title={DRAFT_WORDS[id].title} help={DRAFT_WORDS[id].help} {...draftWordsState(id, st)} />;
          })}
        </section>
      ))}
    </div>
  );
}
