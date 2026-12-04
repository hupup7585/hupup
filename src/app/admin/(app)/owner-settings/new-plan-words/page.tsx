import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { trustedMsg } from "@/lib/url-message";
import { DOC_LANGUAGE_DRAFT, languageApproved } from "@/lib/doc-view";
import { docLanguageApprovalAction } from "./actions";
import { DRAFT_WORDS, NEW_PLAN_WORD_GROUPS, approvedWords, draftWordsState, type DraftWordsId, type NewPlanWordGroup } from "@/lib/draft-words";

export const metadata = { title: "New Plan Words | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const GROUPS: [NewPlanWordGroup, string, string][] = [
  ["quoteAccept", "Quote: Accept Online", "The box under a quote on the customer's own link (switch: Quotes: Customer Can Accept Online)."],
  ["eventPlan", "Quote: Event Planning Form", "The form under a quote on the customer's own link (switch: Quotes: Event Planning Form on the Customer's Quote)."],
  ["pickupSheet", "Customer Pickup Sheet", "The printed sheet a customer signs when collecting the items (switch: Customer Pickup Sheet)."],
  ["docView", "Quotes and Invoices: Extra Lines", "The guest count, event type and sender lines on quotes and invoices (switches: Show the Event and Show the Sender)."],
  ["survey", "Satisfaction Survey by Phone", "The questions staff read to the customer after the event (Marketing page, switch: Satisfaction Survey by Phone)."],
  ["afterSaleSurvey", "After-Sale Survey Message", "Sent some days after pickup with the survey link (Settings, After-Sale Messages)."],
  ["afterSaleUpsell", "After-Sale Add-On Suggestion", "Sent some days after a booking, suggesting the add-on from the offer rules (Settings, After-Sale Messages)."],
  ["afterSaleReferral", "After-Sale Referral Invitation", "Sent some days after pickup with the customer's own code (Settings, After-Sale Messages)."],
  ["upsellCheckout", "Add-On Line Before Checkout", "The add-on suggestion a customer would see before checkout (Marketing page preview; switch: Offer at Checkout). Not on the website yet."],
  ["statementEmail", "Statement Email", "The email staff can send from Bookkeeping, Customer Statement. Until both lines are approved there is no Email Statement button. There is no customer statement page yet, so leave {link} out to send the balance only."],
  ["invoiceText", "Invoice by Text", "The text staff can send from the order page with the customer's invoice link. Until it is approved there is no Send Invoice by Text button and nothing is texted."],
  ["changedTime", "Changed Delivery Time", "The text or email staff can choose to send from the order page, Notify the Customer of a Changed Time. Until both lines are approved, staff see the draft only and nothing is sent."],
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Admin deep audit (Dec 4, 2026): the new plan words customers would read, each line a draft and Abraham's approved copy
 * (src/lib/draft-words.ts). A part shows to customers only once every line in it is approved, even with its switch On.
 * Owner only; every save and approval is logged and can be undone. Edits the settings docLanguageSpanishApproved, docLanguageFrenchApproved, surveyServiceWordsDraft, surveyServiceWords, surveyExperienceWordsDraft, surveyExperienceWords, surveyItemWordsDraft, surveyItemWords, quoteAcceptHeadingWordsDraft, quoteAcceptHeadingWords, quoteAcceptBodyWordsDraft, quoteAcceptBodyWords, quoteAcceptButtonWordsDraft, quoteAcceptButtonWords, quoteAcceptDoneWordsDraft, quoteAcceptDoneWords, eventPlanHeadingWordsDraft, eventPlanHeadingWords, eventPlanBodyWordsDraft, eventPlanBodyWords, eventPlanButtonWordsDraft, eventPlanButtonWords, eventPlanDoneWordsDraft, eventPlanDoneWords, eventPlanErrorWordsDraft, eventPlanErrorWords, pickupSheetTitleWordsDraft, pickupSheetTitleWords, pickupSheetIntroWordsDraft, pickupSheetIntroWords, pickupSheetAgreeWordsDraft, pickupSheetAgreeWords, pickupSheetSignatureWordsDraft, pickupSheetSignatureWords, pickupSheetPrintedNameWordsDraft, pickupSheetPrintedNameWords, pickupSheetDateWordsDraft, pickupSheetDateWords, docViewGuestsWordsDraft, docViewGuestsWords, docViewEventTypeWordsDraft, docViewEventTypeWords, docViewSenderWordsDraft, docViewSenderWords, afterSaleSurveySubjectWordsDraft, afterSaleSurveySubjectWords, afterSaleSurveyMessageWordsDraft, afterSaleSurveyMessageWords, afterSaleUpsellSubjectWordsDraft, afterSaleUpsellSubjectWords, afterSaleUpsellMessageWordsDraft, afterSaleUpsellMessageWords, afterSaleReferralSubjectWordsDraft, afterSaleReferralSubjectWords, afterSaleReferralMessageWordsDraft, afterSaleReferralMessageWords, upsellCheckoutLineWordsDraft, upsellCheckoutLineWords, changedTimeTextWordsDraft, changedTimeTextWords, changedTimeSubjectWordsDraft, changedTimeSubjectWords, invoiceTextMessageWordsDraft, invoiceTextMessageWords, statementEmailSubjectWordsDraft, statementEmailSubjectWords, statementEmailMessageWordsDraft, statementEmailMessageWords.
 */
export default async function NewPlanWordsPage({ searchParams }: { searchParams: Promise<{ nw?: string; nws?: string }> }) {
  await requireOwner("/admin/owner-settings/new-plan-words");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const sp = await searchParams;
  const msg = trustedMsg(sp.nw, sp.nws);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › New Plan Words
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">New Plan Words</h1>
      <p className="mb-4 mt-1 text-muted">Words for new parts customers would see. Each part stays hidden from customers until every line in it is approved, even if its switch is On.</p>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      {GROUPS.map(([g, title, help]) => (
        <section key={g} className="mt-8" data-new-plan-words={g}>
          <h2 className="text-xl font-black">{title}</h2>
          <p className="text-sm text-muted">{help}</p>
          <p className="mt-1 text-sm font-semibold" data-group-state>{approvedWords(g, st) ? (g === "changedTime" || g === "invoiceText" || g === "statementEmail" ? "Every line approved: staff can send this message from the order page." : "Every line approved: customers see this part while its switch is On.") : "Not every line is approved yet: customers do not see this part."}</p>
          {NEW_PLAN_WORD_GROUPS[g].map((f) => {
            const id = `${g}${cap(f)}` as DraftWordsId;
            return <DraftWordsForm key={id} id={id} title={DRAFT_WORDS[id].title} help={DRAFT_WORDS[id].help} {...draftWordsState(id, st)} />;
          })}
        </section>
      ))}
      <section className="mt-8" data-new-plan-words="docLanguage">
        <h2 className="text-xl font-black">Quotes and Invoices: Headings in Another Language</h2>
        <p className="text-sm text-muted">When the document language is Spanish or French, staff can print the quote or invoice with these headings. The customer&apos;s own link shows them only once that language is approved here; until then it stays in English.</p>
        {(["spanish", "french"] as const).map((l) => {
          const ok = languageApproved(st, l);
          const name = l === "spanish" ? "Spanish" : "French";
          return (
            <div key={l} className="card mt-4 p-4 text-sm" data-doc-language={l}>
              <h3 className="font-bold">{name} Headings</h3>
              <p className="mt-1 font-semibold">{ok ? "Approved: customers see these headings." : "Not approved: customers see English."}</p>
              <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
                {Object.entries(DOC_LANGUAGE_DRAFT[l]).map(([k, v]) => <li key={k}>{v}</li>)}
              </ul>
              <form action={docLanguageApprovalAction} className="mt-3">
                <input type="hidden" name="lang" value={l} />
                <input type="hidden" name="approve" value={ok ? "0" : "1"} />
                <button className={ok ? "btn-ghost" : "btn"} type="submit">{ok ? `Withdraw ${name} Approval` : `Approve ${name} Headings`}</button>
              </form>
            </div>
          );
        })}
      </section>
    </div>
  );
}
