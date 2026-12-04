import { trustedMsg } from "@/lib/url-message";
import { shownPhrase } from "@/lib/switch-phrase";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { recentAttempts } from "@/lib/sola-phonepay";
import { listenMaxMinutes, listenPauseMs, listenSteps, phonePayLimits, solaNoResultMs } from "@/lib/phonepay-watch";
import { graceMs, keyDays, keyInfo } from "@/lib/sola-listen-key";
import { digitWaits } from "@/lib/phonepay-digits";
import { orderNumber } from "@/lib/orders";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { dualDateTime } from "@/lib/dual-date";
import { changeListenKeyAction, savePayHoldAction, savePhonePayAction, undoPhonePayAction, savePhonePaySafetyAction, undoPayHoldAction, undoPhonePaySafetyAction } from "./actions";
import { FAIL_EMAILS, LOCKED_EMAILS, LOCKED_LOOKUP_RULES, blockHoursOf, failEmailOn } from "@/lib/phonepay-safety";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SwitchConfirm } from "@/components/staff/SwitchConfirm";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import PayMusicWarning from "@/components/PayMusicWarning";
import { orderPath } from "@/lib/order-path";
import Segmented from "@/components/Segmented";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sola PhonePay · Hup Up Attractions", robots: { index: false } };

const NOTE: Record<string, string> = {
  Paid: "Paid",
  not_found: "No Sola payment found",
  amount_mismatch: "Different amount",
  ambiguous: "Two payments with the same amount",
};

/** Owner only (Abraham, Nov 14, 2026): callers pay by card through Sola's free PhonePay line. No card data, ever. */
export default async function PhonePayPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string; safe?: string; safes?: string; safeErr?: string; safeErrs?: string }> }) {
  await requireOwner("/admin/phone/phonepay");
  const sp = await searchParams;
  const { m: rawM, ms } = sp;
  const m = trustedMsg(rawM, ms);
  const safeOk = trustedMsg(sp.safe, sp.safes);
  const safeErr = trustedMsg(sp.safeErr, sp.safeErrs);
  const [s, attempts] = await Promise.all([getSettings(), recentAttempts(20)]);
  const key = await keyInfo(s as never); // P1 item 3: when the helper key changed and changes next
  const ready = {
    pin: Boolean(process.env.SOLA_PHONEPAY_PIN),
    api: Boolean(process.env.SOLA_API_KEY),
  };
  return (
    <div className="w-full" data-phonepay>
      <h1 className="text-2xl font-black sm:text-3xl">Sola PhonePay</h1>
      <p className="mb-4 mt-1 text-muted">
        Callers pay by card on the phone. After the order is read back, a caller who presses 1 is passed to Sola&rsquo;s secure PhonePay line, types the card on the keypad, and comes back to finish the order. We never hear, record or keep the card number. The payment is then found in Sola and the order is marked paid.
      </p>
      {m && <p className="card mb-4 p-3 text-sm font-semibold" data-phonepay-message>{m}</p>}
      <PayMusicWarning />

      <section className="card mb-5 p-5" data-phonepay-ready>
        <h2 className="mb-2 text-lg font-bold">Set Up</h2>
        <ul className="space-y-1 text-sm">
          <li>{ready.pin ? "Yes" : "Not yet"}: our PhonePay merchant PIN (SOLA_PHONEPAY_PIN in Vercel, added by Hark)</li>
          <li>Yes: the hotline dials PhonePay itself ({s.solaPhonePayNumber}, backup {s.solaPhonePayBackup}); no payment subaccount is needed</li>
          <li>{ready.api ? "Yes" : "Not yet"}: the Sola key used to find each payment (SOLA_API_KEY)</li>
        </ul>
      </section>

      <form action={savePhonePayAction} className="card mb-5 grid gap-4 p-5" data-phonepay-form>
        <label className="block" data-phone-card-provider>
          <span className="label">Card Payments on the Phone Line Go Through</span>
          <select name="provider" defaultValue={s.phoneCardProvider} className="input">
            <option value="sola">Sola PhonePay (The Live Choice)</option>
            <option value="stripe">Stripe through Twilio Pay (test numbers only until you approve Stripe live mode)</option>
          </select>
          <span className="mt-1 block text-xs text-muted">Only you can change this. The staff POS and the website always use Sola.</span>
        </label>
        <div className="flex items-start gap-2">
          <Segmented name="on" defaultOn={s.solaPhonePayOn} ariaLabel="Turn on phone payments by card" />
          <span><b>Turn on phone payments by card.</b> <span className="text-sm text-muted">When off, every caller gets the secure payment link, as today.</span></span>
        </div>
        <div className="flex items-start gap-2">
          <Segmented name="ownerOnly" defaultOn={s.solaPhonePayOwnerOnly} ariaLabel="Only test calls from the numbers below" />
          <span><b>Only test calls</b> from the numbers below. <span className="text-sm text-muted">Untick this to offer it to every caller, after your test payment and once the 5 phone lines are approved.</span></span>
        </div>
        <label className="block" data-payment-test-numbers>
          <span className="label">Payment Test Numbers</span>
          <textarea name="testNumbers" rows={3} defaultValue={s.paymentTestNumbers.split(/[\n,;]+/).filter(Boolean).map((n) => formatPhone(n)).join("\n")} className="input font-mono" />
          <span className="mt-1 block text-xs text-muted">One phone number per line. While &ldquo;Only test calls&rdquo; is ticked, only calls from these numbers (and always (845) 777-7585) are offered pay by card.</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">PhonePay Number</span><input name="number" type="tel" inputMode="tel" defaultValue={formatPhone(s.solaPhonePayNumber)} className="input" placeholder="(833) 434-3354" /></label>
          <label className="block"><span className="label">Backup Number (Used If the First Does Not Answer)</span><input name="backup" type="tel" inputMode="tel" defaultValue={formatPhone(s.solaPhonePayBackup)} className="input" placeholder="(844) 422-7356" /></label>
          <label className="block" data-phonepay-limits><span className="label">Card Tries per Call</span><input name="triesPerCall" type="number" min={1} max={20} defaultValue={String(s.phonePayTriesPerCall)} className="input" /></label>
          <label className="block">
            <span className="label">Calls with card tries per caller number in {blockHoursOf(s as never)} hours, then card by phone is blocked</span>
            <input name="callsPerDay" type="number" min={1} max={20} defaultValue={String(s.phonePayCallsPerDay)} className="input" />
            <span className="mt-1 block text-xs text-muted">Blocked numbers are on <a className="underline" href="/admin/phone/card-blocks">Card Blocks</a>, where staff can unlock them.</span>
          </label>
          <label className="block">
            <span className="label">After a Decline, Seconds Before Hanging up Sola</span>
            <input name="declineHangupSeconds" type="number" min={0} max={15} step={0.5} defaultValue={String(s.phonePayDeclineHangupSeconds)} className="input" />
            <span className="mt-1 block text-xs text-muted">Sola is saying the result during this time; we hang up right after, before Sola asks for a new amount. Used when the hang-up helper is off or does not answer.</span>
          </label>
        </div>
        <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2" data-sola-listen>
          <div className="flex items-start gap-2 sm:col-span-2">
            <Segmented name="listenOn" defaultOn={s.solaListenOn} ariaLabel="Sola hang-up helper" />
            <span>
              <b>Sola hang-up helper.</b>{" "}
              <span className="text-sm text-muted">The sound of the call to Sola goes to our free Cloudflare helper (about 1 cent per payment call, Twilio). Once Sola&rsquo;s record shows approved or declined, it hangs up about half a second after Sola stops talking. Nothing is recorded or kept; it only listens for when Sola is talking. Turn on after the real test call. When off, or if the helper does not answer, the seconds above are used.</span>
            </span>
          </div>
          <label className="block">
            <span className="label">Silence Check, in Seconds</span>
            <input name="silenceSeconds" type="number" min={5} max={120} defaultValue={String(s.phonePaySilenceSeconds)} className="input" />
            <span className="mt-1 block text-xs text-muted">With the helper on: no Sola voice, no key tones and no result in Sola&rsquo;s record for this long = check Sola&rsquo;s record once more. It never hangs up the call (Abraham, Dec 3, 2026): still nothing = it checks again after the same silence, and a stuck call ends at the payment call&rsquo;s normal time limit.</span>
          </label>
          <input type="hidden" name="listenShown" value="1" />
          <fieldset className="block sm:col-span-2" data-listen-steps>
            <span className="label">Payment Steps It Listens On</span>
            {([["direct", "The direct call to Sola (no music)"], ["music", "The call to Sola with hold music"], ["backup", "The backup Sola number"]] as const).map(([k, label]) => (
              <label key={k} className="mr-4 inline-flex items-center gap-2 text-sm"><input type="checkbox" name={`listenStep_${k}`} defaultChecked={listenSteps(s as never).includes(k)} /> {label}</label>
            ))}
          </fieldset>
          <label className="block"><span className="label">Longest Time It Listens, in Minutes</span><input name="listenMaxMinutes" type="number" min={1} max={30} defaultValue={String(listenMaxMinutes(s as never))} className="input" /><span className="mt-1 block text-xs text-muted">After this it stops listening; nothing is hung up.</span></label>
          <label className="block"><span className="label">Pause After Sola Stops Talking, in Milliseconds</span><input name="listenPauseMs" type="number" min={200} max={3000} defaultValue={String(listenPauseMs(s as never))} className="input" /><span className="mt-1 block text-xs text-muted">Once Sola&rsquo;s record shows the result, the hang-up waits for this much quiet (the end of Sola&rsquo;s sentence).</span></label>
          <label className="block"><span className="label">Change the Helper Key Every, in Days</span><input name="listenKeyDays" type="number" min={1} max={365} defaultValue={String(keyDays(s as never))} className="input" /><span className="mt-1 block text-xs text-muted">The key changes by itself (last changed {key.since.toLocaleDateString("en-US", { timeZone: "America/New_York" })}, next {key.next.toLocaleDateString("en-US", { timeZone: "America/New_York" })}). Calls already on the line keep working with the old key for the hours below.</span></label>
          <label className="block"><span className="label">Hours the Old Key Still Works</span><input name="listenKeyGraceHours" type="number" min={1} max={24} defaultValue={String(graceMs(s as never) / 3600_000)} className="input" /><span className="mt-1 block text-xs text-muted">After a key change, the old key keeps working this long, so no call on the line is cut off. 2 to start (1 to 24).</span></label>
        </div>
        <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2" data-sola-words>
          <input type="hidden" name="wordsShown" value="1" />
          <div className="flex items-start gap-2 sm:col-span-2">
            <Segmented name="wordsOn" defaultOn={s.solaWordsOn === true} ariaLabel="Sola word listener" />
            <span>
              <b>Sola word listener.</b>{" "}
              <span className="text-sm text-muted">Needs the hang-up helper above (and its key). The helper also listens to what Sola says, on Sola&rsquo;s side of the call only (never the caller&rsquo;s side): declined = hang up Sola at once (the caller hears the usual retry line); approved = hang up right after Sola reads the reference number, save the number, and play our approved line. Key tones are never sent and nothing is recorded or kept. Uses Google Speech-to-Text (data logging off): about $0.024 a minute after the first 60 free minutes a month, each piece of Sola talking counted as at least 15 seconds, so about 5 to 8 cents a card try. When the words are not heard clearly, today&rsquo;s way decides. A payment taken on the heard number is checked against Sola&rsquo;s report; if it does not match, you get an email. Nothing is ever voided or refunded by it. Off: exactly as today.</span>
            </span>
          </div>
          <label className="block"><span className="label">Sola&rsquo;s Approved Words</span><input name="wordsApproved" defaultValue={String(s.solaWordsApproved ?? "approved")} className="input" /></label>
          <label className="block"><span className="label">Sola&rsquo;s Declined Words</span><input name="wordsDeclined" defaultValue={String(s.solaWordsDeclined ?? "declined,denied,not approved")} className="input" /></label>
          <label className="block"><span className="label">Pause After the Reference Number, in Milliseconds</span><input name="wordsRefPauseMs" type="number" min={300} max={5000} defaultValue={String(s.solaWordsRefPauseMs ?? "1000")} className="input" /></label>
          <label className="block"><span className="label">Seconds to Wait for the Reference Number</span><input name="wordsRefWaitSeconds" type="number" min={5} max={60} defaultValue={String(s.solaWordsRefWaitSeconds ?? "15")} className="input" /></label>
          <label className="block"><span className="label">Safety Check, in Minutes</span><input name="wordsCheckMinutes" type="number" min={5} max={120} defaultValue={String(s.solaWordsCheckMinutes ?? "15")} className="input" /></label>
        </div>
        <label className="block">
          <span className="label">Digits Sent to PhonePay</span>
          <input name="digits" defaultValue={s.solaPhonePayDigits} className="input font-mono" />
          <span className="mt-1 block text-xs text-muted">
            Sent automatically after PhonePay answers. <code>w</code> waits half a second. <code>{"{pin}"}</code> is our merchant PIN (kept secret in Vercel), <code>{"{amount}"}</code> the total in cents with no point (230.00 is 23000), <code>{"{dollars}"}</code> whole dollars, <code>{"{order}"}</code> the order number. {(() => { const w = digitWaits(String(s.solaPhonePayDigits ?? "")); return w.length >= 3 ? `As saved now: it waits ${w[0]} seconds for the greeting, enters the PIN and pound, waits ${w[1]} seconds for the amount question, enters the amount and pound, waits ${w[2]} seconds, then presses 1 to confirm.` : "The waits are the w letters in the digits above (each w is half a second)."; })()} After that it sends nothing more, and the caller types the card.
          </span>
        </label>
        <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2" data-phonepay-custom>
          <p className="text-sm sm:col-span-2"><b>Owner custom charge</b> (owner voicemail menu, key 7): charge any amount by phone, after your voicemail password.</p>
          <label className="block"><span className="label">Highest Amount Allowed, in Dollars</span><input name="customCap" inputMode="decimal" defaultValue={(Number(s.solaPhonePayCustomCapCents) / 100).toFixed(2)} className="input" placeholder="5000.00" /></label>
          <label className="block"><span className="label">Digits Sent to PhonePay for a Custom Charge</span><input name="customDigits" defaultValue={s.solaPhonePayCustomDigits} className="input font-mono" /><span className="mt-1 block text-xs text-muted">Same rules as above. Leave {"{amount}"} out if PhonePay should let you type the amount yourself.</span></label>
        </div>
        {s.sensitiveSwitchGuard && !s.solaPhonePayOn && <SwitchConfirm sw="solaPhonePayOn" label={SENSITIVE_SWITCHES.solaPhonePayOn.label} phrase={shownPhrase(SENSITIVE_SWITCHES.solaPhonePayOn.phrase, (s as Record<string, unknown>).guardPhraseStyle)} />}
        {s.sensitiveSwitchGuard && s.solaPhonePayOn && s.phoneCardProvider !== "stripe" && <SwitchConfirm sw="stripeProvider" label={SENSITIVE_SWITCHES.stripeProvider.label} phrase={shownPhrase(SENSITIVE_SWITCHES.stripeProvider.phrase, (s as Record<string, unknown>).guardPhraseStyle)} />}
        <button className="btn-dark w-fit">Save</button>
      </form>
      <form action={undoPhonePayAction} className="-mt-3 mb-5" data-phonepay-undo>
        <ConfirmSubmit message="Undo the last save of the numbers and digits above? Press again later to step back further." className="text-sm font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit>
        <span className="block text-xs text-muted">Puts back the numbers, phone numbers and digits. It never turns on card payments by phone, Stripe, calls from every number or the hang-up helper: use their switches above (with the safety check).</span>
      </form>
      <form action={changeListenKeyAction} className="-mt-2 mb-5" data-listen-key-change>
        <ConfirmSubmit message="Change the Sola helper key now? Calls already on the line keep working for 2 hours." className="text-sm font-semibold text-navy underline">Change Key Now</ConfirmSubmit>
      </form>

      <section id="safety" className="card mb-5 p-5" data-phonepay-safety>
        <h2 className="mb-1 text-lg font-bold">Card by Phone Safety</h2>
        <p className="mb-3 text-sm text-muted">Choose which failed card tries email you, and how far back the card block counts. With nothing changed, every email goes and the block counts 24 hours, as before.</p>
        {safeOk && <p className="mb-3 text-sm font-semibold text-[#13895C]" data-safety-message>{safeOk}</p>}
        {safeErr && <p className="mb-3 text-sm font-semibold text-[#C83A2F]" data-safety-message>{safeErr}</p>}
        <form action={savePhonePaySafetyAction} className="grid gap-4">
          <label className="block max-w-sm">
            <span className="label">Card Block Window, in Hours</span>
            <input name="blockHours" type="number" min={1} max={168} defaultValue={String(blockHoursOf(s as never))} className="input" />
            <span className="mt-1 block text-xs text-muted">Calls with card tries from one caller number are counted over this many hours; at the limit above, card by phone is blocked for that number. 24 is one day (as before); 168 is one week.</span>
          </label>
          <label className="block max-w-sm">
            <span className="label">Minutes with No Result From Sola, Then Hang up the Sola Line</span>
            <input name="solaNoResultMinutes" type="number" min={1} max={14} defaultValue={String(Math.round(solaNoResultMs(s as never) / 60_000))} className="input" />
            <span className="mt-1 block text-xs text-muted">A caller on Sola&rsquo;s payment line with no approved or declined result in Sola for this long is brought back to our line, and the try counts as not gone through. Sola is checked once more first. 3 as before.</span>
          </label>
          <div className="flex items-start gap-2" data-unconfirmed-ending>
            <Segmented name="unconfirmedTryAgainEnding" defaultOn={(s as Record<string, unknown>).unconfirmedTryAgainEnding === true} ariaLabel="Payment not confirmed: also end with try again later and Bye for now" />
            <span><b>Payment Not Confirmed: Also End with Try Again Later and Bye for Now.</b> <span className="text-sm text-muted">Question for Abraham (Q-P4b); Off as today. When on and the caller presses no key after the not-confirmed line, the call also plays &ldquo;Please try again later.&rdquo;, the thank-you and &ldquo;Bye for now!&rdquo;. Careful: a charge may already have gone through, so trying again could pay twice.</span></span>
          </div>
          <fieldset className="grid gap-3">
            <legend className="label">Emails to You When a Card Try Fails</legend>
            {FAIL_EMAILS.map((e) => (
              <div key={e.key} className="flex items-start gap-2" data-fail-email={e.key}>
                <Segmented name={`email_${e.key}`} defaultOn={failEmailOn(s as never, e.key)} ariaLabel={e.label} />
                <span><b>{e.label}.</b> <span className="text-sm text-muted">{e.help}</span></span>
              </div>
            ))}
          </fieldset>
          <button className="btn-dark w-fit">Save</button>
        </form>
        <form action={undoPhonePaySafetyAction} className="mt-3"><ConfirmSubmit message="Undo the last change here? Press again later to step back further." className="text-sm font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
        <div className="mt-4 border-t border-line pt-4 text-sm" data-phonepay-locked>
          <p className="font-semibold">Locked: Always Emailed</p>
          <p className="text-muted">These always go, because a charge may have been taken and you need to know.</p>
          <ul className="mb-3 mt-1 list-disc pl-5">{LOCKED_EMAILS.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="font-semibold">Locked: How a Payment Is Found in Sola</p>
          <p className="text-muted">These rules protect your money and the customer&rsquo;s card, so they cannot be changed here. Ask Claude if one needs to change.</p>
          <ul className="mt-1 list-disc pl-5">{LOCKED_LOOKUP_RULES.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      </section>

      {/* New plan 9B item 17 (Abraham, Dec 2, 2026): the hold line before the payment line, and its two waits */}
      <form action={savePayHoldAction} className="card mb-5 grid gap-4 p-5" id="pay-hold" data-pay-hold-form>
        <h2 className="text-lg font-bold">Hold Line Before the Payment Line</h2>
        <div className="flex items-start gap-3">
          <Segmented name="holdLineOn" defaultOn={s.phonePayHoldLineOn !== false} ariaLabel="Hold line before the payment line" />
          <span className="text-sm text-muted">On (default): the caller hears the hold line below while the payment line is called. Off: no line; the music, or the payment line, starts at once.</span>
        </div>
        <label className="block">
          <span className="label">Which Recording</span>
          <input name="holdLine" defaultValue={String(s.phonePayHoldLine || "pay_hold_secure")} className="input font-mono" />
          <span className="mt-1 block text-xs text-muted">A recording slot name from Hotline prompts. Default: pay_hold_secure.</span>
        </label>
        <label className="block">
          <span className="label">Longest Wait for the Hold Line, in Seconds</span>
          <input name="holdMaxWait" type="number" min={10} max={120} defaultValue={String(s.phonePayHoldMaxWait)} className="input" />
          <span className="mt-1 block text-xs text-muted">With music for the payment line: when Sola is ready first, it waits for the hold line to finish, at most this long. Default 60.</span>
        </label>
        <label className="block">
          <span className="label">Wait Before Calling Sola Again, in Seconds</span>
          <input name="retryWait" type="number" min={1} max={15} defaultValue={String(s.phonePayRetryWaitSeconds)} className="input" />
          <span className="mt-1 block text-xs text-muted">Before a second call to the payment line (another try, or Sola dropped the call). Sola can drop a call made right after the last one. Default 3.</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-dark w-fit">Save</button>
        </div>
      </form>
      <form action={undoPayHoldAction} className="-mt-3 mb-5">
        <ConfirmSubmit message="Undo the last change to the hold line settings?" className="btn-ghost px-3 py-1 text-sm" data-pay-hold-undo>Undo Last Change (Hold Line)</ConfirmSubmit>
      </form>

      <section className="card p-5" data-phonepay-attempts>
        <h2 className="mb-2 text-lg font-bold">Last 20 Attempts</h2>
        {attempts.length === 0 ? (
          <p className="text-sm text-muted">No attempts yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">When</th><th className="th">Order</th><th className="th">Try</th><th className="th">Amount</th><th className="th">Matched</th><th className="th">Card</th><th className="th">Sola Reference</th></tr></thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td className="td">{dualDateTime(a.startedAt)}</td>
                  <td className="td">
                    {a.orderId ? <a className="underline" href={orderPath(a.orderId)}>Order Number {orderNumber(a.orderId)}</a> : "No order number"}
                    {a.kind === "custom" && <span className="block text-xs text-muted">Custom charge (owner)</span>}
                  </td>
                  <td className="td">{a.kind === "custom" ? "" : `${a.tryNumber} of ${phonePayLimits(s as never).triesPerCall}`}</td>
                  <td className="td">{formatMoney(a.amountCents)}</td>
                  <td className={`td font-semibold ${a.matched ? "text-[#13895C]" : a.matched === false ? "text-[#C83A2F]" : "text-muted"}`}>{a.matched ? "Yes" : a.matched === false ? `No (${NOTE[a.note ?? ""] ?? a.note ?? ""})` : Date.now() - new Date(a.startedAt).getTime() > 30 * 60_000 ? "No result" : "In progress"}</td>
                  <td className="td">{a.cardType ?? ""}{a.last4 ? ` ending ${a.last4}` : ""}</td>
                  <td className="td font-mono text-xs">{a.solaRef ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
