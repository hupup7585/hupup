/** Recording Studio values the browser editor shares with the server (no database here). */
export const STUDIO_MAX_BYTES = 10 * 1024 * 1024;
export const STUDIO_CHUNK_BYTES = 3 * 1024 * 1024;
/** The words the Owner sees before saving a clip in another voice into a slot (Abraham's spec, voice note). */
export const NOT_PUCK_WARNING = "Hotline lines are Puck";
export const isPuck = (voice: string | null | undefined) => !voice || /puck/i.test(voice);
