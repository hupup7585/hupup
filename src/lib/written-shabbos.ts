/**
 * Abraham, Nov 30, 2026, 12:42 AM ET (final, his words: "'Shabbes' is only for recordings"): every WRITTEN word uses
 * "Shabbos" (website, the pay page, /paid, Admin, emails, text messages, invoices); "Shabbes" stays only in phone
 * recordings and spoken lines. Shared words that the phone also speaks keep "Shabbes" in the code and go through this
 * where they are written out.
 */
export const writtenShabbos = (t: string) => t.replace(/Shabbes/g, "Shabbos").replace(/shabbes/g, "shabbos").replace(/SHABBES/g, "SHABBOS");
