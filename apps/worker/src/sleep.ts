/** How long the loop was gone (the computer slept) before this pass; 0 when normal. */
export function sleptMinutes(prevTick: number, now: number, expectedMaxMs: number): number {
  const gap = now - prevTick;
  return gap > expectedMaxMs ? Math.round(gap / 60_000) : 0;
}
