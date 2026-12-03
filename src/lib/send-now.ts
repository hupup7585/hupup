/**
 * Decided item A44 (Abraham, Dec 1, Q59): staff texts and info@ emails typed during Shabbos or Yom Tov wait until after
 * (the default). The listed alternative, staffSendNowOn (Off): the Owner may press Send Now on a held one; each is
 * logged in the Activity log.
 */
export const staffSendNowOn = (st: Record<string, unknown> | null | undefined) => st?.staffSendNowOn === true;
