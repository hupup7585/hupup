/* Types for the tests of the Google speech relay (the Worker itself is plain JavaScript). */
export class StepAudio {
  parts: Uint8Array[];
  bytes: number;
  sent: boolean;
  onMessage(data: string): { url: string; body: { callSid: string; name: string; token: string; hints: string; audio: string } } | null;
  delivery(): { url: string; body: { callSid: string; name: string; token: string; hints: string; audio: string } } | null;
}
declare const worker: { fetch(req: Request, env: unknown, ctx?: unknown): Promise<Response> };
export default worker;
