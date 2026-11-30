import { describe, expect, it } from "vitest";
import { phoneMutzeSaturday } from "@/lib/mutze-price";
import { staffMutze } from "@/lib/staff-mutze";
import { dayInfo } from "@/lib/jewish-calendar";
import { addDays } from "@/lib/dates";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check Nov 30 06:00, A2 follow-up check (deep-check column): the phone saves the Mutze delivery time from
   staffMutze's label. Every Saturday the phone offers as Mutze Shabbos (holiday weeks, and regular weeks with the switch
   on) must get that label, or the order would have no delivery time. Every Saturday from Sep 2026 to Dec 2031. */
describe("A2: every phone Mutze Saturday has the shared delivery label", () => {
  for (const regular of [false, true])
    it(`regular weeks ${regular ? "on" : "off"}`, () => {
      const s = { ...SETTING_DEFAULTS, phoneMutzeRegularWeeks: regular, staffMutzeEveryWeek: true } as never;
      let offered = 0;
      for (let d = "2026-09-05"; d <= "2031-12-31"; d = addDays(d, 7)) {
        if (!phoneMutzeSaturday(d, s, (iso) => dayInfo(iso, s).closed)) continue;
        offered++;
        const m = staffMutze(d, s);
        expect(m.ok, d).toBe(true);
        if (m.ok) expect(m.deliveryLabel, d).toMatch(/^Mutze Shabbos, delivery from \d{1,2}:\d{2} [AP]M$/);
      }
      expect(offered).toBeGreaterThan(regular ? 200 : 10);
    });
});
