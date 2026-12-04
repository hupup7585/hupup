/** Delivery idea #5: the Running Late minute choices, checked (no database; safe for the settings list). See running-late.ts. */
export const checkLateMinutes = (v: string): string | null => {
  const parts = v.split(/[,\s]+/).filter(Boolean);
  if (!parts.length) return null;
  return parts.every((x) => /^\d{1,3}$/.test(x) && Number(x) >= 5 && Number(x) <= 240) ? null : "Minutes from 5 to 240, separated by commas, like 15, 30, 45, 60.";
};
