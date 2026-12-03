/* Types for the tests of the free scheduler (the Worker itself is plain JavaScript). */
type Store = { get(n: string): Promise<string | null>; set(n: string, v: string): Promise<void>; del(n: string): Promise<void> };
export function checkUptime(
  env: Record<string, string | undefined>,
  deps?: { fetch: (url: string, init?: RequestInit) => Promise<Response>; store: Store; wait: (ms: number) => Promise<void>; now: () => Date },
): Promise<{ state?: string; alerted?: boolean; skipped?: string }>;
declare const worker: { fetch(req: Request, env: unknown): Promise<Response>; scheduled(e: unknown, env: unknown, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> };
export default worker;
