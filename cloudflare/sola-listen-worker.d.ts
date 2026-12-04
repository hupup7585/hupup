/* Types for the tests of the Sola hang-up helper (the Worker itself is plain JavaScript). */
export function frameRms(b64: string): number;
export function tryKey(secret: string, tryId: string | number): Promise<string>;
/** Sola word listener: a key tone in one frame (binary mu-law string). */
export function frameHasKeyTone(bin: string): boolean;
export class SolaListen {
  constructor(state: unknown);
  resultAt: number;
  /** Sola word listener: done for this stream (heard, or gave up) */
  wordsDone: boolean;
  onMessage(data: string): void;
  tick(): void;
  stop(): void;
}
declare const worker: { fetch(req: Request, env: unknown): Promise<Response> };
export default worker;
