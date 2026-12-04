"use client";

import { useActionState } from "react";
import type { InquiryKind, InquiryWords } from "@/lib/inquiry-copy";
import type { ExtraWords } from "@/lib/inquiry-extra";
import type { PhotoWords } from "@/lib/inquiry-photos";
import { titleCase } from "@/lib/title-case";
import LeadPagesField from "@/components/site/LeadPagesField";
import InquiryPhotoField from "@/components/site/InquiryPhotoField";
import { sendContactInquiry, sendOrgInquiry, type InquiryState } from "./actions";

const box = "mt-1 w-full rounded-xl border-2 border-hu-deep/30 bg-white px-4 py-3 text-lg focus:border-hu-deep focus:outline-none";

/** New plan NP-W28..W33: the inquiry form. Both text boxes start empty and neither is needed to send. */
export default function InquiryForm({ kind, words, today, extra, photos, pagesOn = false }: { kind: InquiryKind; words: InquiryWords; today?: string; extra?: ExtraWords | null; photos?: PhotoWords | null; pagesOn?: boolean }) {
  const [state, action, pending] = useActionState<InquiryState, FormData>(kind === "organization" ? sendOrgInquiry : sendContactInquiry, {});
  if (state.done) {
    return (
      <div role="status" data-inquiry-done className="rounded-2xl border-2 border-hu-deep bg-hu-tint p-6">
        <p className="text-xl font-bold">{words.done}</p>
        <p className="mt-2">{words.doneLine}</p>
      </div>
    );
  }
  const field = (name: string, label: string, opts: { type?: string; required?: boolean; auto?: string; area?: boolean; min?: string } = {}) => (
    <label className="block font-semibold" key={name}>
      {titleCase(label)}
      {opts.area ? (
        <textarea name={name} rows={4} maxLength={2000} className={box} aria-invalid={state.field === name || undefined} />
      ) : (
        <input name={name} type={opts.type ?? "text"} min={opts.min} required={opts.required} autoComplete={opts.auto} className={box} aria-invalid={state.field === name || undefined} />
      )}
    </label>
  );
  return (
    <form action={action} className="space-y-4" data-inquiry-form={kind} noValidate>
      {kind === "organization" && field("orgName", words.orgName, { required: true, auto: "organization" })}
      {field("name", kind === "organization" ? words.contactPerson : words.name, { required: true, auto: "name" })}
      {field("phone", words.phone, { type: "tel", required: true, auto: "tel" })}
      {field("email", words.email, { type: "email", auto: "email" })}
      {field("eventDate", words.eventDate, { type: "date", min: today })}
      {kind === "organization" ? field("location", words.location) : field("town", words.town, { auto: "address-level2" })}
      {kind === "contact" && field("address", words.address, { auto: "street-address" })}
      {kind === "organization" && field("attendance", words.attendance, { type: "number" })}
      {field("interest", words.interest)}
      {field("message", words.message, { area: true })}
      {field("callbackTime", words.callbackTime)}
      {/* New plan (switch siteInquiryExtraOn, Off): the longer party planner form; answers go to the message for staff */}
      {extra && kind === "contact" && (
        <fieldset className="space-y-4" data-inquiry-extra>
          {field("xOnSite", extra.onSite)}
          {field("xQuantity", extra.quantity, { type: "number", min: "1" })}
          {(
            [
              ["xDelivery", extra.delivery, [["drop", extra.deliveryDrop], ["ask", extra.deliveryAsk]]],
              ["xSurface", extra.surface, [["grass", extra.surfaceGrass], ["hard", extra.surfaceHard], ["indoor", extra.surfaceIndoor], ["other", extra.surfaceOther]]],
              ["xPower", extra.power, [["yes", extra.powerYes], ["no", extra.powerNo], ["unsure", extra.powerUnsure]]],
            ] as [string, string, [string, string][]][]
          ).map(([name, label, opts]) => (
            <label className="block font-semibold" key={name}>
              {titleCase(label)}
              <select name={name} defaultValue="" className={box}>
                <option value=""></option>
                {opts.map(([v, l]) => <option key={v} value={v}>{titleCase(l)}</option>)}
              </select>
            </label>
          ))}
          {field("xAccess", extra.access)}
          {field("xGuests", extra.guests, { type: "number", min: "1" })}
          <label className="flex items-start gap-3 text-lg">
            <input type="checkbox" name="xAck" className="mt-1 h-5 w-5" aria-invalid={state.field === "xAck" || undefined} data-inquiry-ack />
            <span>{extra.ack}</span>
          </label>
        </fieldset>
      )}
      {pagesOn && <LeadPagesField />}
      {/* New plan (switch siteInquiryPhotosOn, Off): up to 3 photos, seen only by staff */}
      {photos && kind === "contact" && (
        <label className="block font-semibold" data-inquiry-photos>
          {titleCase(photos.label)}
          <span className="mt-1 block font-normal">{photos.help}</span>
          <InquiryPhotoField className={box} invalid={state.field === "xPhotos"} tooBig={photos.tooBig} />
        </label>
      )}
      {kind === "organization" && (
        <label className="flex items-start gap-3 text-lg">
          <input type="checkbox" name="poRequired" className="mt-1 h-5 w-5" />
          <span>{words.poRequired}</span>
        </label>
      )}
      {/* People never see or fill this field; forms that fill it are not saved */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <fieldset className="space-y-3 rounded-xl bg-white/70 p-4">
        <label className="flex items-start gap-3 text-lg">
          <input type="checkbox" name="orderTexts" className="mt-1 h-5 w-5" data-inquiry-order-texts />
          <span>{words.orderTexts}</span>
        </label>
        <label className="flex items-start gap-3 text-lg">
          <input type="checkbox" name="promoTexts" className="mt-1 h-5 w-5" data-inquiry-promo-texts />
          <span>{words.promoTexts}</span>
        </label>
        <p className="text-sm opacity-80">{words.consentNote}</p>
      </fieldset>
      {state.error && <p role="alert" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">{state.error}</p>}
      {state.limit && <p role="alert" className="rounded-xl bg-hu-yellow/40 p-3 font-semibold">{words.limit}</p>}
      <button type="submit" disabled={pending} className="rounded-full bg-hu-deep px-8 py-3 text-lg font-bold text-white hover:opacity-90 disabled:opacity-60">
        {titleCase(words.send)}
      </button>
    </form>
  );
}
