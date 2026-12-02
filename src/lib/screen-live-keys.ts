import { endingKeys, endingMenuHeard } from "@/lib/email-endings";
import { zipMenuHeard, zipMenuKeys, zipTown } from "@/lib/zip-menu";
import type { PromptOverrides } from "@/lib/ivr/prompts";

/**
 * Phone screens (new plan 3D, with Phone Line items 26 and 27, Dec 2, 2026): the keys a list menu really uses now.
 * The email-ending and zip menus are one recorded line naming every option, so Phone Line's list is used only once that
 * line's approved words name it; until then the phone keeps today's keys. This reads the same functions the phone line
 * uses, so the screen page always shows what a caller gets. Admin only; nothing here changes the phone line.
 */
export type LiveKeys = { rows: { key: string; does: string }[]; waiting: boolean; settingsHref: string };

export function liveListKeys(id: string, settings: Record<string, unknown>, prompts: PromptOverrides): LiveKeys | null {
  if (id === "catalog-ending") {
    const k = endingKeys(settings, endingMenuHeard(prompts));
    return { rows: [...Object.entries(k.keys).map(([key, d]) => ({ key, does: `@${d}` })), { key: k.other, does: "a different ending (typed)" }], waiting: !k.live, settingsHref: "/admin/phone/settings#email-endings" };
  }
  if (id === "addr-zip") {
    const k = zipMenuKeys(settings, zipMenuHeard(prompts));
    return { rows: [...Object.entries(k.keys).map(([key, z]) => ({ key, does: `${zipTown(z)} ${z}` })), { key: k.other, does: "a different zip code (typed)" }], waiting: !k.live, settingsHref: "/admin/phone/settings#zip-menu" };
  }
  return null;
}
