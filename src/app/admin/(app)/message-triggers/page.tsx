import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { trustedMsg } from "@/lib/url-message";
import { configHistory } from "@/lib/config-versions";
import { WORD_DEFS, loadWords, word } from "@/lib/customer-words";
import { PROMPTS, loadPromptOverrides, promptText, type PromptDef, type PromptKey } from "@/lib/ivr/prompts";
import { DELIVERY_TEMPLATES, type TemplateKey } from "@/lib/delivery-templates";
import { MAX_LABEL_CHARS, MAX_TEMPLATE_CHARS, TEMPLATES_KEY, driverOrder, loadTemplates } from "@/lib/message-templates";
import TriggersTab from "./TriggersTab";
import RulesTab from "./RulesTab";
import AlertsTab from "./AlertsTab";
import DatesTab from "./DatesTab";
import { addTemplateAction, approveTemplateAction, discardTemplateAction, draftTemplateAction, moveTemplateAction, removeTemplateAction, renameTemplateAction, toggleTemplateAction, undoTemplatesAction } from "./actions";

export const metadata = { title: "Messages and Triggers | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** The tabs of Messages and triggers (new plan, Abraham, Dec 2, 2026); each is filled in item by item. */
const MESSAGE_TABS: { id: string; label: string }[] = [
  { id: "templates", label: "Templates" },
  { id: "triggers", label: "Triggers" },
  { id: "rules", label: "Text Rules" },
  { id: "alerts", label: "Owner Alerts" },
  { id: "dates", label: "Dates" },
];

const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const Locked = ({ why }: { why: string }) => <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-semibold text-muted" title={why}>Always On: {why}</span>;

/** Messages and triggers (new plan items 33-39, Abraham, Dec 2, 2026). Owner only. */
export default async function MessageTriggersPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/message-triggers");
  const sp = await searchParams;
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  const tab = MESSAGE_TABS.some((t) => t.id === sp.tab) ? sp.tab! : "templates";
  return (
    <div className="w-full" data-message-triggers>
      <h1 className="text-2xl font-black sm:text-3xl">Messages and Triggers</h1>
      <p className="mb-3 mt-1 text-muted">Every text and email the system sends, in one place. Only words you approved are ever sent. Every change is kept in the history and the Activity log, and Undo the Last Change steps back one change at a time.</p>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Messages and triggers">
        {MESSAGE_TABS.map((t) => (
          <Link key={t.id} href={`/admin/message-triggers?tab=${t.id}`} aria-current={t.id === tab ? "page" : undefined} className={`pill rounded-full border text-sm font-semibold ${t.id === tab ? "border-transparent bg-[#D3E7F8] text-navy" : "border-line bg-white"}`}>{t.label}</Link>
        ))}
      </nav>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      {tab === "templates" && <TemplatesTab />}
      {tab === "triggers" && <TriggersTab />}
      {tab === "rules" && <RulesTab />}
      {tab === "alerts" && <AlertsTab />}
      {tab === "dates" && <DatesTab />}
    </div>
  );
}

/** Messages and triggers > Templates: every text and email in one list (new plan item 33). */
async function TemplatesTab() {
  await loadWords();
  const [state, overrides, hist] = await Promise.all([loadTemplates(), loadPromptOverrides(), configHistory(TEMPLATES_KEY, 5)]);
  const off = new Set(state.off);
  const order = driverOrder(state);
  const phoneMessages = (Object.entries(PROMPTS) as [PromptKey, PromptDef][]).filter(([, d]) => d.message);
  const adminWords = WORD_DEFS.filter((d) => d.section === "paylinktexts");
  const others = state.custom.filter((c) => c.use === "other");
  const published = hist.filter((h) => h.status === "live" || h.status === "replaced");
  return (
    <div data-tab="templates">

      <section className="card mb-4 p-4" data-driver-texts>
        <h2 className="text-lg font-bold">Driver Texts</h2>
        <p className="text-sm text-muted">The texts a driver (or staff) can send a customer from Deliveries, in this order. Off takes a text out of the driver's list and keeps it. The four approved texts are worded on <Link className="font-semibold text-navy underline" href="/admin/owner-settings/words?section=deliverytexts">Settings › Wording</Link>; your own are worded here.</p>
        <ol className="mt-3 grid gap-2">
          {order.map((k, i) => {
            const builtin = k.startsWith("deliverytext.");
            const c = builtin ? null : state.custom.find((x) => `custom.${x.id}` === k);
            const label = builtin ? DELIVERY_TEMPLATES[k.slice(13) as TemplateKey].label : (c?.label ?? k);
            const text = builtin ? word(k) : (c?.text ?? "(no approved words yet: not in the driver's list)");
            return (
              <li key={k} id={k} className="rounded-xl border border-line p-3" data-template={k}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{label}</b>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${off.has(k) ? "bg-[#FFE6E4] text-[#C83A2F]" : "bg-mint/15 text-[#13895C]"}`}>{off.has(k) ? "Off" : "On"}</span>
                  {c?.draft && <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-semibold">Waiting for Approval</span>}
                  <span className="ml-auto flex gap-1">
                    <form action={moveTemplateAction}><input type="hidden" name="key" value={k} /><input type="hidden" name="dir" value="up" /><button className="btn-ghost px-2 py-1 text-xs" disabled={i === 0} aria-label={`Move ${label} up`}>Up</button></form>
                    <form action={moveTemplateAction}><input type="hidden" name="key" value={k} /><input type="hidden" name="dir" value="down" /><button className="btn-ghost px-2 py-1 text-xs" disabled={i === order.length - 1} aria-label={`Move ${label} down`}>Down</button></form>
                    <form action={toggleTemplateAction}><input type="hidden" name="key" value={k} /><button className="btn-ghost px-2 py-1 text-xs">{off.has(k) ? "Turn On" : "Turn Off"}</button></form>
                  </span>
                </div>
                <p className="mt-1 text-sm">“{text}”</p>
                {c && <CustomEditor c={c} />}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="card mb-4 p-4" id="custom" data-add-template>
        <h2 className="text-lg font-bold">Add a Template</h2>
        <p className="text-sm text-muted">Plain words, up to {MAX_TEMPLATE_CHARS} characters. New words wait for your approval; nothing is sent before you approve them. A driver text joins the driver's list once approved. Any other template needs something to send it: it shows “Needs Claude to connect” until a trigger sends it.</p>
        <form action={addTemplateAction} className="mt-2 grid gap-2">
          <input name="label" required maxLength={MAX_LABEL_CHARS} className="input" placeholder="Name, for example: Running 15 Minutes Late" aria-label="Template name" />
          <textarea name="words" required maxLength={MAX_TEMPLATE_CHARS} rows={3} className="input" aria-label="Template words" />
          <label className="text-sm">Used for: <select name="use" className="input ml-1 inline-block w-auto"><option value="driver">Driver Texts (Deliveries)</option><option value="other">Other (Needs Claude to Connect)</option></select></label>
          <SubmitButton>Add Template</SubmitButton>
        </form>
        {others.length > 0 && (
          <ul className="mt-3 grid gap-2" data-other-templates>
            {others.map((c) => (
              <li key={c.id} id={c.id} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center gap-2"><b>{c.label}</b><span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-semibold" data-needs-claude>Needs Claude to Connect</span>{off.has(`custom.${c.id}`) && <span className="text-xs text-muted">Off</span>}</div>
                <p className="mt-1 text-sm">“{c.text ?? "(no approved words yet)"}”</p>
                <CustomEditor c={c} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card mb-4 p-4" data-admin-texts>
        <h2 className="text-lg font-bold">Texts Staff Send From Admin</h2>
        <p className="text-sm text-muted">Worded on <Link className="font-semibold text-navy underline" href="/admin/owner-settings/words?section=paylinktexts">Settings › Wording</Link>.</p>
        <ul className="mt-2 grid gap-2">
          {adminWords.map((d) => (
            <li key={d.id} className="rounded-xl border border-line p-3"><div className="flex flex-wrap items-center gap-2"><b>{d.label}</b><Locked why="the customer needs it to pay" /></div><p className="mt-1 text-sm">“{word(d.id, Object.fromEntries(d.blanks.map((b) => [b, `{${b}}`])))}”</p></li>
          ))}
        </ul>
      </section>

      <section className="card mb-4 p-4" data-phone-messages>
        <h2 className="text-lg font-bold">Texts and Emails From the Phone Line and Payments</h2>
        <p className="text-sm text-muted">Worded on <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>, with the same draft, approve and version history as every line.</p>
        <ul className="mt-2 grid gap-2">
          {phoneMessages.map(([k, d]) => (
            <li key={k} className="rounded-xl border border-line p-3" data-template={k}><b>{d.label}</b><p className="mt-1 whitespace-pre-line text-sm">“{promptText(overrides, k, Object.fromEntries((d.vars ?? []).map((v) => [v, `{${v}}`])))}”</p></li>
          ))}
        </ul>
      </section>

      <section className="card p-4" data-template-history>
        <h2 className="text-lg font-bold">History</h2>
        {published.length ? (
          <>
            <ul className="mt-2 grid gap-1 text-sm">{published.map((h) => <li key={h.id}>{eastern(h.publishedAt ?? h.createdAt)}: {h.reason}</li>)}</ul>
            <form action={undoTemplatesAction} className="mt-2"><ConfirmSubmit message="Undo the last change to this list? The list from before it comes back now." className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
          </>
        ) : (
          <p className="text-sm text-muted">No changes yet: today's list is live.</p>
        )}
      </section>
    </div>
  );
}

function CustomEditor({ c }: { c: { id: string; label: string; text: string | null; draft: string | null } }) {
  return (
    <div className="mt-2 grid gap-2 text-sm">
      {c.draft && (
        <div className="rounded-xl bg-[#FFF4D6] p-2" data-draft>
          <p>Waiting for approval: “{c.draft}”</p>
          <form action={approveTemplateAction} className="mt-1 flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={c.id} />
            <label className="flex items-center gap-1"><input type="checkbox" name="approve" /> I approve these exact words</label>
            <SubmitButton className="btn-dark">Approve</SubmitButton>
          </form>
          <form action={discardTemplateAction}><input type="hidden" name="id" value={c.id} /><button className="text-xs font-semibold text-navy underline">Discard Draft</button></form>
        </div>
      )}
      <form action={draftTemplateAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={c.id} />
        <textarea name="words" rows={2} maxLength={MAX_TEMPLATE_CHARS} defaultValue={c.draft ?? c.text ?? ""} className="input min-w-[16rem] flex-1" aria-label={`${c.label} words`} />
        <SubmitButton className="btn-ghost">Save as Draft</SubmitButton>
      </form>
      <form action={renameTemplateAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={c.id} />
        <input name="label" maxLength={MAX_LABEL_CHARS} defaultValue={c.label} className="input min-w-[12rem] flex-1" aria-label={`${c.label} name`} />
        <SubmitButton className="btn-ghost">Rename</SubmitButton>
      </form>
      <form action={removeTemplateAction}><input type="hidden" name="id" value={c.id} /><ConfirmSubmit message={`Remove "${c.label}"? Undo the Last Change brings it back.`} className="text-xs font-semibold text-[#C83A2F] underline">Remove</ConfirmSubmit></form>
    </div>
  );
}
