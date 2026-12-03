/*
 * O27 (Phase 1): a reference for each request, so a problem in System Status can be found in Vercel's logs. Vercel
 * already gives every request an id (the x-vercel-id header, free); nothing new is created. Only used while
 * requestRefOn is on (off by default): the error log then ends each problem with "[ref <id>]". Open question for
 * Abraham: whether customers ever see a reference on an error page (that wording would stay draft until approved).
 */
export const REF_HEADERS = ["x-vercel-id", "x-request-id"] as const;

/** The request's id from its headers, or null (a job outside a request, or local). */
export function refFrom(get: (name: string) => string | null | undefined): string | null {
  for (const h of REF_HEADERS) {
    const v = get(h)?.trim();
    if (v) return v.slice(0, 120);
  }
  return null;
}

/** The current request's id, or null; never throws. */
export async function currentRequestRef(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return refFrom((n) => h.get(n));
  } catch {
    return null;
  }
}

export const withRef = (message: string, ref: string | null) => (ref ? `${message} [ref ${ref}]` : message);
