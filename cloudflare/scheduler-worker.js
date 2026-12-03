/**
 * Free scheduler for Hup Up Attractions (Cloudflare Workers, free plan, no card needed). Nov 15, 2026.
 *
 * Every 5 minutes (the schedule each live build sets; src/lib/scheduler-cron.ts) it calls the website's short jobs:
 * /api/cron/frequent (held texts, phone hang-up checks, address re-checks, Sola watch); the full jobs (release ended holds,
 * voicemail safety net, held promotional texts) run every 3 hours inside the site. Vercel's free plan can only run its own
 * scheduler once a day.
 *
 * Worker settings (set by cloudflare/wrangler.scheduler.toml, plus one secret):
 *   SITE_URL      https://hupupattractions.com   (plain text, in the toml file)
 *   CRON_SECRET   the same value as CRON_SECRET in Vercel   (secret: wrangler secret put CRON_SECRET)
 *
 * Uses Workers only. No R2, no storage, no DNS.
 *
 * Uptime alerts (Phase 1 item O20; Website-First p9 §14 "uptime alerts"; Complete Rental System p16 "Monitor uptime"):
 * each run also opens /api/health. When it fails twice in a row (20 seconds apart) the Owner gets ONE email that the
 * site is down, and one email when it is back. It only works when the Admin switch "uptimeAlertsOn" is on (off by
 * default; the health page reports it, and the Worker remembers the last answer for when the site is down) AND these
 * three Worker secrets are set (none set = nothing changes): RESEND_API_KEY, ALERT_EMAIL (the Owner's email),
 * EMAIL_FROM (the same sender as the website). Free: Resend's free plan and the Worker's own cache.
 */
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.all([runJobs(env), checkUptime(env)]));
  },
  // Opening the Worker's own address shows only whether it is set up; it never runs the jobs.
  async fetch(request, env) {
    return new Response(env.SITE_URL && env.CRON_SECRET ? "Hup Up Attractions scheduler: set up." : "Hup Up Attractions scheduler: missing SITE_URL or CRON_SECRET.", { headers: { "content-type": "text/plain" } });
  },
};

async function runJobs(env) {
  if (!env.SITE_URL || !env.CRON_SECRET) {
    console.log("scheduler: SITE_URL or CRON_SECRET is missing");
    return;
  }
  const url = `${env.SITE_URL.replace(/\/$/, "")}/api/cron/frequent`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
      console.log(`scheduler: ${res.status} ${(await res.text()).slice(0, 300)}`);
      if (res.ok) return;
    } catch (e) {
      console.log(`scheduler: try ${attempt} failed: ${e}`);
    }
  }
}

const MARK = (name) => new Request(`https://hupup-scheduler.internal/${name}`);
const defaultStore = () => ({
  async get(name) {
    const r = await caches.default.match(MARK(name));
    return r ? await r.text() : null;
  },
  async set(name, value) {
    await caches.default.put(MARK(name), new Response(value, { headers: { "cache-control": "max-age=2592000" } }));
  },
  async del(name) {
    await caches.default.delete(MARK(name));
  },
});

async function siteUp(env, deps) {
  try {
    const res = await deps.fetch(`${env.SITE_URL.replace(/\/$/, "")}/api/health`, { headers: { "cache-control": "no-store" } });
    const body = await res.json().catch(() => ({}));
    return { up: res.ok && body.ok === true, alerts: body.uptimeAlerts };
  } catch {
    return { up: false };
  }
}

async function sendAlert(env, deps, subject, text) {
  const res = await deps.fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: env.ALERT_EMAIL, subject, text }),
  });
  console.log(`uptime: alert ${res.status}`);
  return res.ok;
}

/** One uptime check (see the note at the top). `deps` is for the tests. */
export async function checkUptime(env, deps = { fetch: (...a) => fetch(...a), store: defaultStore(), wait: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => new Date() }) {
  if (!env.SITE_URL) return { skipped: "no SITE_URL" };
  let r = await siteUp(env, deps);
  if (!r.up) {
    await deps.wait(20_000);
    r = await siteUp(env, deps);
  }
  if (typeof r.alerts === "boolean") await deps.store.set("alerts", r.alerts ? "on" : "off");
  const on = (await deps.store.get("alerts")) === "on";
  const ready = on && env.RESEND_API_KEY && env.ALERT_EMAIL && env.EMAIL_FROM;
  const downSince = await deps.store.get("down-since");
  if (!r.up && !downSince) {
    const at = deps.now().toISOString();
    await deps.store.set("down-since", at);
    if (ready) await sendAlert(env, deps, "Hup Up Attractions: the website is not answering", `The website (${env.SITE_URL}) did not answer its health check twice in a row, at ${at} (UTC). Customers may not reach the website or Admin, and payments by link may not work. The phone line runs on Twilio and is checked separately. You get one more email when it is back.`);
    return { state: "down", alerted: Boolean(ready) };
  }
  if (r.up && downSince) {
    await deps.store.del("down-since");
    if (ready) await sendAlert(env, deps, "Hup Up Attractions: the website is back", `The website (${env.SITE_URL}) answers again. It was not answering from ${downSince} (UTC) until ${deps.now().toISOString()} (UTC).`);
    return { state: "back", alerted: Boolean(ready) };
  }
  return { state: r.up ? "up" : "still down", alerted: false };
}
