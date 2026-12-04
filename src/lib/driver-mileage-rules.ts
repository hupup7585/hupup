/** Delivery idea #7: the mileage vehicle list, checked (no database; safe for the settings list). See driver-mileage.ts. */
export const checkVehicleList = (v: string): string | null => {
  const lines = v.split("\n").map((x) => x.trim()).filter(Boolean);
  if (lines.length > 20) return "Up to 20 vehicles.";
  return lines.every((l) => l.length <= 40) ? null : "Each vehicle name up to 40 characters, one per line.";
};
