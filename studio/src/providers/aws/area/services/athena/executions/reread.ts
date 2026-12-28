const FIRST_WAIT = 1000;
const LONGEST_WAIT = 15_000;

/** How long an execution that has not ended is left alone after its read number `round`, from 0. */
export const rereadWait = (round: number) => Math.min(FIRST_WAIT * 2 ** round, LONGEST_WAIT);

/** Runs `reread` once that wait is over. The function returned calls it off. */
export function afterRereadWait(round: number, reread: () => void): () => void {
  const timer = setTimeout(reread, rereadWait(round));
  return () => clearTimeout(timer);
}
