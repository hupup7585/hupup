import Link from "next/link";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { getSettings } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { HELP_REPLY } from "@/lib/sms-inbound";
import { STOP_WORDS, START_WORDS, HELP_WORDS, NOPROMO_WORDS, JOIN_WORDS } from "@/lib/sms-inbound";
import { saveRuleAction, undoRuleAction } from "./actions";
import { startReplyConsoleStep, startReplyMode } from "@/lib/start-reply";

/** The fields on Text rules (new plan item 35), each with its current value as the default and one plain sentence. */
export const RULE_FIELDS: { key: string; kind: "int" | "text" | "list"; help: string }[] = [
  { key: "orderStopGapDays", kind: "int", help: "\"Reply STOP to opt out.\" goes on the first order text, and again after this many days without one (1 to 90; 30 today)." },
  { key: "smsCatalogRepeatDays", kind: "int", help: "The catalog by text is sent to the same number once in this many days (7 today)." },
  { key: "helpReplyText", kind: "text", help: "The HELP reply. It must name Hup Up Attractions, give (845) 777-7585 and the email, and say Reply STOP to opt out. Empty = today's reply." },
  { key: "extraStopWords", kind: "list", help: "More words that mean STOP, one per line. A text of only that word stops every text, with the one opt-out confirmation." },
  { key: "extraHelpWords", kind: "list", help: "More words that mean HELP, one per line. A text of only that word gets the HELP reply." },
  { key: "extraNopromoWords", kind: "list", help: "More words that mean NOPROMO, one per line: promotions stop, order texts keep coming." },
];

/** Messages and triggers > Text rules (new plan item 35). */
export default async function RulesTab() {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  return (
    <div data-tab="rules">
      <section className="card mb-4 p-4" data-locked-rules>
        <h2 className="text-lg font-bold">Rules That Stay Fixed</h2>
        <p className="text-sm text-muted">These protect customers and follow the law and the SMS Terms, so they are shown here but cannot be changed.</p>
        <ul className="mt-2 grid gap-1 text-sm">
          <li data-locked="stop"><b>STOP always stops every text</b> ({STOP_WORDS.join(", ")}, and a clear request like “stop texting me”), with one confirmation. Locked: the law.</li>
          <li data-locked="start"><b>START and JOIN sign up only as the SMS Terms say</b> ({[...START_WORDS, ...JOIN_WORDS].join(", ")}; decision U26, Nov 30, 2026: START signs up right away). Words that sign a number up cannot be added. Locked: the law.</li>
          <li data-locked="help"><b>HELP is always answered</b> ({HELP_WORDS.join(", ")}), and NOPROMO ({NOPROMO_WORDS.join(", ")}) always stops promotions only.</li>
          <li><b>Texting CATALOG</b> is a normal message in the inbox today. To have it answered by itself, add a CATALOG reply on <Link className="font-semibold text-navy underline" href="/admin/owner-settings/auto-replies">Automatic Replies</Link> (on or off there).</li>
        </ul>
      </section>
      {(() => {
        // WB-35: what Twilio's own START / JOIN reply should say (a console step; the app cannot change it)
        const step = startReplyConsoleStep(startReplyMode(s));
        return (
          <section className="card mb-4 p-4" data-start-reply>
            <h2 className="text-lg font-bold">Twilio&apos;s Own START and JOIN Reply</h2>
            <p className="text-sm text-muted">Chosen in All settings (Texts and promotions). {step.step}</p>
            {step.text && <p className={`mt-2 whitespace-pre-line rounded-lg border p-3 text-sm ${step.draft ? "border-[#E0B100] bg-[#FFFBEA]" : "border-line"}`}>{step.text}</p>}
          </section>
        );
      })()}
      <section className="card p-4" data-rule-fields>
        <h2 className="text-lg font-bold">Rules You Can Change</h2>
        <div className="mt-2 grid gap-4">
          {RULE_FIELDS.map((f) => {
            const def = configDef(f.key)!;
            const v = String(s[f.key] ?? "");
            return (
              <div key={f.key} id={f.key} data-rule={f.key}>
                <form action={saveRuleAction} className="grid gap-1">
                  <input type="hidden" name="key" value={f.key} />
                  <label className="font-semibold" htmlFor={`r-${f.key}`}>{def.label.replace(/^Text rules: /, "").replace(/^Text auto-replies: /, "")}</label>
                  {f.kind === "int" ? (
                    <input id={`r-${f.key}`} name="value" type="number" min={def.min} max={def.max} defaultValue={v} className="input w-32" />
                  ) : f.kind === "text" ? (
                    <textarea id={`r-${f.key}`} name="value" rows={2} maxLength={160} defaultValue={v} placeholder={HELP_REPLY} className="input" />
                  ) : (
                    <textarea id={`r-${f.key}`} name="value" rows={3} defaultValue={v} className="input" />
                  )}
                  <p className="text-sm text-muted">{f.help}</p>
                  {f.key === "helpReplyText" && <p className="text-xs text-muted" data-needs-claude>Twilio answers the word HELP itself, and Twilio has no way for the app to change its words. Put the same words in the Twilio Console (Messaging Service › Opt-Out Management › HELP) so both match, or remove Twilio&apos;s HELP reply there and turn on &quot;the app answers HELP&quot; in All Settings › Texts and emails. Today the Console says: “{HELP_REPLY}”.</p>}
                  <div><SubmitButton>Save</SubmitButton></div>
                </form>
                <form action={undoRuleAction} className="mt-1"><input type="hidden" name="key" value={f.key} /><ConfirmSubmit message="Undo the last change to this rule? The value from before it comes back now." className="text-xs font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
