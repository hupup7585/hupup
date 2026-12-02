import { getSettings } from "@/lib/settings";
import { PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";

/** The yearly limit in force (server only): the Admin setting "promosPerYear" (5 to start). The words customers see say 5. */
export async function promosPerYear(): Promise<number> {
  const n = Math.round(Number((await getSettings()).promosPerYear));
  // New plan item 36 (Dec 2, 2026): never above what the SMS Terms say
  return Number.isFinite(n) && n >= 1 && n <= PROMOS_PER_YEAR ? n : PROMOS_PER_YEAR;
}
