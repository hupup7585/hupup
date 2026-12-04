import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import { PAID_SWITCHES } from "@/lib/feature-approvals";
import { embedUrl, googleRouteCheck, GoogleRouteError, googleTimesOn, routeLinks, routeMapVia, routeMapViaRule } from "@/lib/route-google";

/* Admin idea #6 (Dec 4, 2026): a real Google map on the Route Planner. routeMapVia "grid" (today) and routeGoogleTimesOn
   Off (paid: Google Routes about $0.005 per check). Nothing calls Google by itself. */
const D = SETTING_DEFAULTS as Record<string, unknown>;

describe("Admin idea #6: route map options", () => {
  it("defaults are today's: plain grid, Google check Off; both in All Settings and explained", () => {
    expect(D.routeMapVia).toBe("grid");
    expect(D.routeGoogleTimesOn).toBe(false);
    expect(routeMapVia(D)).toBe("grid");
    expect(routeMapVia({ routeMapVia: "nonsense" })).toBe("grid");
    expect(googleTimesOn(D)).toBe(false);
    for (const k of ["routeMapVia", "routeGoogleTimesOn"]) {
      expect(configDef(k)?.mode, k).toBe("edit");
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
    expect(routeMapViaRule("link")).toBeNull();
    expect(routeMapViaRule("satellite")).toMatch(/grid, link, embed/);
  });
  it("the paid check needs the typed confirmation and is on the paid list with its cost", () => {
    expect(SENSITIVE_SWITCHES).toHaveProperty("routeGoogleTimesOn");
    expect(PAID_SWITCHES.routeGoogleTimesOn).toMatch(/\$0\.005/);
    expect(CONFIG_EXPLANATIONS.routeGoogleTimesOn.what).toMatch(/Costs money/);
  });
  it("link: free Google Maps directions from the stock address and back", () => {
    const [l] = routeLinks(["1 Main St, Monroe NY", null, "5 Elm St, Monroe NY"], "10 Stock Rd, Monroe NY");
    const u = new URL(l.url);
    expect(u.hostname).toBe("www.google.com");
    expect(u.searchParams.get("origin")).toBe("10 Stock Rd, Monroe NY");
    expect(u.searchParams.get("destination")).toBe("10 Stock Rd, Monroe NY");
    expect(u.searchParams.get("waypoints")).toBe("1 Main St, Monroe NY|5 Elm St, Monroe NY");
    expect(u.searchParams.has("key")).toBe(false);
  });
  it("embed: needs a key, else nothing (the page shows the link instead)", () => {
    expect(embedUrl(undefined, ["1 Main St"], null)).toBeNull();
    expect(embedUrl("k", [], null)).toBeNull();
    const u = new URL(embedUrl("k", ["A", "B", "C"], null)!);
    expect(u.pathname).toBe("/maps/embed/v1/directions");
    expect([u.searchParams.get("origin"), u.searchParams.get("waypoints"), u.searchParams.get("destination")]).toEqual(["A", "B", "C"]);
  });
  it("paid check: no key = Google is never asked; with a key one request returns minutes and miles", async () => {
    let calls = 0;
    const fake = (async (_u: unknown, init?: RequestInit) => {
      calls++;
      expect(JSON.parse(String(init?.body)).intermediates).toEqual([{ address: "B" }]);
      return new Response(JSON.stringify({ routes: [{ duration: "1800s", distanceMeters: 16093 }] }));
    }) as typeof fetch;
    await expect(googleRouteCheck(["A", "B", "C"], undefined, fake)).rejects.toBeInstanceOf(GoogleRouteError);
    expect(calls).toBe(0);
    expect(await googleRouteCheck(["A", "B", "C"], "k", fake)).toEqual({ minutes: 30, miles: 10 });
    expect(calls).toBe(1);
  });
  it("the page shows the button and map only by the switches; the action refuses while Off", () => {
    const page = readFileSync("src/app/admin/(app)/route-planner/page.tsx", "utf8");
    expect(page).toContain("{G.googleTimesOn(st) && <form action={googleCheckAction}>");
    expect(page).toContain('mapVia !== "grid" &&');
    const act = readFileSync("src/app/admin/(app)/route-planner/actions.ts", "utf8");
    expect(act).toContain('if (!G.googleTimesOn(st)) return "The Google drive-time check is turned off in Settings.";');
  });
});
