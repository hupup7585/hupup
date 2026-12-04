import { cronAuthorized } from "@/lib/cron-auth";
import { releaseExpired } from "@/lib/orders";
import { notifyStragglers } from "@/lib/voicemail";
import { processHeldPromotions } from "@/lib/sms";
import { runJob } from "@/lib/jobs";
import { sendScheduledEmails } from "@/lib/inbox";
import { fullJobsDue, fullHoursOf, markFullJobsDone } from "@/lib/cron-schedule";

export const dynamic = "force-dynamic";

/**
 * Called every 5 minutes by the free Cloudflare scheduler Worker; does its work every 3 hours (src/lib/cron-schedule.ts) (cloudflare/scheduler-worker.js). Vercel's free
 * plan runs its own scheduler only once a day, so the short jobs run here as well:
 * - release phone holds and unpaid orders whose time ran out
 * - send voicemail alerts that never went out
 * - send promotional texts held for quiet hours (each one is checked again for consent and opt-out; nothing is
 *   sent while promotional texts are switched off)
 * - send emails scheduled in the Admin Inbox (Schedule send)
 * The daily Vercel job (/api/cron/release-holds) stays as a backup and keeps the weekly backup email.
 * Protected by CRON_SECRET (the same value is saved in the Worker as a secret).
 */
/**
 * Neon free plan (Abraham, Nov 26, 2026, 12:00 PM ET): the scheduler calls every 5 minutes, which kept the database
 * awake day and night. Now the jobs touch the database only in the first minutes of each hour (one wake an hour when
 * nobody uses the site); the other calls answer at once without the database. Nothing caller-facing depends on the
 * 5 minutes: a phone hold that ran out already stops counting for stock the moment it ends (availability.ts); these
 * jobs only tidy up after it. ?all=1 runs them now (manual check, with the secret). Schedule: src/lib/cron-schedule.ts.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!cronAuthorized(req.headers.get("authorization"), secret)) return new Response("Unauthorized", { status: 401 });
  // Address re-checks (Abraham, Nov 27, 2026): every 15 minutes for the first hour, then hourly. A small file on our
  // free Cloudflare storage says when the next one is due, so the database wakes only then (Neon free plan)
  const { recheckDue, runAddressChecks } = await import("@/lib/address-checks");
  if (!(await fullJobsDue()) && new URL(req.url).searchParams.get("all") !== "1") {
    // Held offer texts and staff alerts (Abraham, Nov 27, 2026, option B): sent when their time has come, oldest first
    const { wakeDue } = await import("@/lib/wake-flags");
    const out: Record<string, unknown> = {};
    // Extra check G5 (Nov 27, 2026): a job that failed moves its timer an hour ahead, so it is not tried (and the
    // database woken) again every 5 minutes; the 3-hourly run is the safety net as before
    const { armWake } = await import("@/lib/wake-flags");
    const inAnHour = () => new Date(Date.now() + 3600_000);
    if (await wakeDue("held-texts")) {
      out.heldTexts = await runJob("Held texts (when due)", () => processHeldPromotions());
      if (out.heldTexts === null) await armWake("held-texts", inAnHour());
      // new-device sign-in alerts held over Shabbes / Yom Tov (Abraham, Nov 29, 2026) wake with the held staff alerts
      out.deviceAlerts = await runJob("New-device alerts held for Shabbos (when due)", async () => (await import("@/lib/known-devices")).sendPendingDeviceAlerts());
      // Deep check Nov 29 14:58 V28: invoice emails held over Shabbes / Yom Tov (and other scheduled emails now due) go
      // out with the same wake right after it ends (they waited for the 3-hourly run, up to 3 hours late)
      out.scheduledEmails = await runJob("Scheduled emails (when due)", () => sendScheduledEmails());
      // Deep check W-03: order emails held over Shabbos / Yom Tov go out with the same wake right after it ends
      out.heldEmails = await runJob("Order emails held for Shabbos (when due)", async () => (await import("@/lib/held-emails")).sendHeldEmails());
    }
    // Q24 (Abraham, Dec 2, 2026): Sola checks 5, 10 and 60 minutes after a caller hung up during a phone card payment
    // Payments deep check Dec 2 items 19, 20, 22, 24: the Sola health check (every 15 minutes) and the daily payment
    // checks, only while one of them is switched on (a small file says when; the database sleeps otherwise)
    if (await wakeDue("shift-reminders")) out.shiftReminders = await runJob("Staff shift reminder texts (when due)", async () => (await import("@/lib/shift-reminders")).runShiftReminders()); // A47 (Off)
    if (await wakeDue("payments-daily")) out.paymentsDaily = await runJob("Payment checks (when due)", async () => (await import("@/lib/payments-daily")).runPaymentsDaily());
    if (await wakeDue("phone-hangup-checks")) out.hangupChecks = await runJob("Phone hang-up checks (when due)", async () => (await import("@/lib/hangup-checks")).runHangupChecks());
    if (await recheckDue()) {
      out.addressChecks = await runJob("Address re-checks (when due)", () => runAddressChecks());
      if (out.addressChecks === null) await armWake("address-rechecks", inAnHour());
    }
    // Order 1098 (Hark for Abraham, Nov 30, 2026): every 5 minutes, approved Sola sales of the last 24 hours are
    // compared with the references already handled (Sola and our free Cloudflare storage only); the database wakes
    // only for a new one, which is recorded on its order by its Sola reference (src/lib/sola-watch.ts)
    // (called directly, not as a job: a run with nothing new must not write a job row and wake the database)
    // Sola auto-match (Abraham, Dec 3, 2026): every 5 minutes while an order is Card Approved (a small file says when)
    if (await wakeDue("card-approved")) out.solaAutoMatch = await runJob("Sola auto-match (Card Approved orders)", async () => (await import("@/lib/sola-automatch")).autoMatchWaiting());
    const watch = await (await import("@/lib/sola-watch")).solaWatch();
    if (watch.woke) out.solaWatch = watch;
    if (Object.keys(out).length) return Response.json(out);
    return Response.json({ skipped: "not due: the jobs run every 3 hours, without waking the database in between" });
  }
  const addressChecks = await runJob("Address re-checks (every 3 hours, and when due)", () => runAddressChecks());
  const released = await runJob("Release ended holds (every 3 hours)", () => releaseExpired());
  await runJob("Unmatched phone charges (every 3 hours)", async () => (await import("@/lib/unmatched-phone-charges")).runUnmatchedPhoneChargeReport());
  await runJob("Payment checks (every 3 hours)", async () => (await import("@/lib/payments-daily")).runPaymentsDaily());
  // Staff holds (Nov 26, 2026): the items are free at the end time anyway; this shows the order as Hold expired
  const staffHolds = await runJob("Staff holds whose time is up (every 3 hours)", async () => (await import("@/lib/staff-hold")).expireStaffHolds());
  // Abraham, Nov 29, 2026, 7:12 PM: approved Sola card sales that never reached their order are recorded
  // Hotline deep check B item 9 (Dec 1, 2026): phone card tries nobody checked for 20 minutes are checked in Sola
  await runJob("Phone hang-up checks (every 3 hours)", async () => (await import("@/lib/hangup-checks")).runHangupChecks());
  await runJob("Sola helper key change (every 3 hours)", async () => (await import("@/lib/sola-listen-key")).rotateListenKeyIfDue((await (await import("@/lib/settings")).getSettings()) as never));
  await runJob("Sola word listener safety check (every 3 hours)", async () => (await import("@/lib/sola-words")).runHeardChecks());
  await runJob("Phone card tries never checked", async () => (await import("@/lib/sola-phonepay")).checkOpenPhoneTries({ olderThanMin: 20 }));
  await runJob("Sola auto-match (Card Approved orders)", async () => (await import("@/lib/sola-automatch")).autoMatchWaiting("3-hourly check"));
  await runJob("Card Approved banners on orders paid in full", async () => (await import("@/lib/sola-automatch")).clearStaleCardBanners());
  await runJob("info@ emails digest text", async () => (await import("@/lib/info-digest")).sendInfoDigest()); // decided item A25 (does nothing unless chosen)
  await runJob("Sola sales not on their order", async () => (await import("@/lib/sola-sweep")).sweepSolaSales("hourly job", { lookBackDays: await (await import("@/lib/sola-sweep")).sweepLookbackDays(), timeoutMs: 20_000 }));
  const voicemailAlerts = await runJob("Voicemail alerts safety net (every 3 hours)", () => notifyStragglers());
  // Deleted voicemails are kept 30 days, then erased forever with their pieces (Nov 23, 2026)
  await runJob("Erase deleted voicemails after 30 days", async () => (await import("@/lib/vm-boxes")).purgeOldDeleted(new Date(), (await import("@/lib/job-settings")).voicemailKeepDays(await (await import("@/lib/job-settings")).jobSettings())));
  // Deep check Dec 2 item 30: old call events erased after the Admin days (0 = keep forever, today)
  await runJob("Erase old call events (Admin days; off when 0)", async () => {
    const { callEventsKeepDays, purgeOldCallEvents } = await import("@/lib/call-journey");
    const { getSettings } = await import("@/lib/settings");
    return purgeOldCallEvents(new Date(), callEventsKeepDays((await getSettings()) as Record<string, unknown>));
  });
  // Deep check Dec 2 item 27: one short Google voice check (off by default)
  await runJob("Google voice check (Admin; off by default)", async () => (await import("@/lib/phone-health")).runTtsHealthCheck());
  const heldPromotions = await runJob("Held promotional texts (every 3 hours)", () => processHeldPromotions());
  // deep check A-23: the Owner's own triggers (only while "Your own triggers send" is on; Off = nothing)
  await runJob("Your own triggers (every 3 hours)", async () => (await import("@/lib/own-triggers")).runOwnTriggers());
  // deep check A-20: review requests after pickup (only while "Ask for a review after pickup" is on; Off = nothing)
  await runJob("Review requests (every 3 hours)", async () => (await import("@/lib/review-requests")).runReviewRequests());
  // After-sale messages (Dec 4, 2026): survey, add-on suggestion and referral invitation (each Off by default; nothing is sent until its words are approved)
  await runJob("After-sale messages (every 3 hours)", async () => (await import("@/lib/after-sale")).runAfterSale());
  await runJob("Staff shift reminder texts (every 3 hours)", async () => (await import("@/lib/shift-reminders")).runShiftReminders()); // A47: sets the next wake (Off = nothing)
  await runJob("New-device alerts held for Shabbos (every 3 hours)", async () => (await import("@/lib/known-devices")).sendPendingDeviceAlerts());
  // Schedule send in the Admin Inbox (Abraham, Nov 19, 2026)
  const scheduledEmails = await runJob("Scheduled emails (every 3 hours)", () => sendScheduledEmails());
  await runJob("Order emails held for Shabbos (every 3 hours)", async () => (await import("@/lib/held-emails")).sendHeldEmails());
  // Extra check G7 (Nov 27, 2026): the JOIN invitation also runs here, in the daytime runs; the daily run is at 4-5 AM,
  // outside promo hours, so it could never send one. Still switched off until Abraham picks the wording.
  const joinInvites = await runJob("JOIN invitations (every 3 hours)", async () => (await import("@/lib/join-invite")).sendJoinInvites());
  // O52: serious weather alerts on booked days, emailed to the Owner (switch weatherAlertsOn, off = today)
  await runJob("Weather alerts on booked days (every 3 hours)", async () => (await import("@/lib/weather-alerts")).runWeatherAlerts());
  await runJob("Wind alerts on booked days (every 3 hours)", async () => (await import("@/lib/weather-alerts")).runWindAlerts());
  // W5 (Website): rain alert the day before (switch rainAlert, Off = nothing runs; customer words only the Owner's)
  await runJob("Rain alerts the day before (every 3 hours)", async () => (await import("@/lib/rain-alert")).runRainAlerts());
  // W2 (Website): safety rules signing link after booking, and the optional reminder (switch safetyRulesOnline, Off = nothing runs)
  await runJob("Safety rules signing links (every 3 hours)", async () => (await import("@/lib/safety-rules")).runSafetyRules());
  // W3 (Website): website gift cards paid at Sola and not issued or sent yet (switch siteGiftCardsOn, Off = none exist)
  await runJob("Website gift cards to issue (every 3 hours)", async () => (await import("@/lib/gift-card-sale")).issuePaidSales());
  // ideas list Website #9 and #13 (quoteAutoRemindOn, siteWaitlistOn: Off = nothing)
  await runJob("Quote reminders sent automatically (every 3 hours)", async () => (await import("@/lib/web-ideas-4")).runQuoteReminders());
  await runJob("Website waitlist (every 3 hours)", async () => (await import("@/lib/web-ideas-4")).runWaitlist());
  // plan O60: budget emails at 50/75/90% (switch budgetAlertsOn, off = today)
  await runJob("Budget alerts (every 3 hours)", async () => (await import("@/lib/budget-alerts")).runBudgetAlerts());
  // A530, A533, A538: survey, add-on suggestion and referral invitation after a sale (each Off; words draft until approved)
  // CR-B133, A786-A788: deliveries and pickups to Google Calendar (switch calendarSyncOn, off = nothing)
  await runJob("Google Calendar sync (every 3 hours)", async () => (await import("@/lib/google-calendar")).runCalendarSync());
  // O-13: no info@ email for the days set: the Owner's alert (off by default; once a day at most)
  await runJob("No email received at info@ (every 3 hours)", async () => (await import("@/lib/inbound-quiet")).inboundQuietAlert());
  // O-02: the next full run is written only now, after the batch finished (a run cut off midway is tried again)
  const { jobSettings } = await import("@/lib/job-settings");
  await markFullJobsDone(new Date(), fullHoursOf((await jobSettings()).fullJobsEveryHours)).catch(() => undefined);
  return Response.json({ released, staffHolds, voicemailAlerts, heldPromotions, scheduledEmails, addressChecks, joinInvites });
}
