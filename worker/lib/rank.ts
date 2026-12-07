/**
 * Fractional rank strings for list ordering (spec §4/§5).
 *
 * Ranks are fixed-width, zero-padded integers, so lexicographic order always
 * equals numeric order. Inserting between two ranks uses their midpoint and
 * updates only the moved row; when a gap is exhausted (adjacent integers) the
 * caller resequences the scope — rare, and boring on purpose (spec §10).
 */

const WIDTH = 9;

/** Thrown when no integer fits between two ranks — caller resequences. */
export class RankExhaustedError extends Error {
  constructor(before: string, after: string) {
    super(`No rank between ${before} and ${after}`);
    this.name = "RankExhaustedError";
  }
}

export function padRank(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 10 ** WIDTH) {
    throw new Error(`Invalid rank value: ${n}`);
  }
  return String(n).padStart(WIDTH, "0");
}

function parseRank(value: string): number {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n) || n < 0) throw new Error(`Invalid rank: ${value}`);
  return n;
}

/** Rank that sorts after `previous` (null = first item in the scope). */
export function rankAtEnd(previous: string | null): string {
  if (previous === null) return padRank(1);
  return padRank(parseRank(previous) + 1);
}

/**
 * Rank strictly between `before` and `after` (null = open end).
 * Throws RankExhaustedError when the gap holds no integer — the caller then
 * resequences the scope and retries.
 */
export function rankBetween(before: string | null, after: string | null): string {
  if (before !== null && after !== null && before >= after) {
    throw new Error(`Rank order violated: ${before} >= ${after}`);
  }
  if (before === null && after === null) return padRank(1);
  if (before === null) {
    const n = parseRank(after!);
    if (n <= 1) throw new RankExhaustedError("0", after!);
    return padRank(Math.floor(n / 2));
  }
  const a = parseRank(before);
  if (after === null) return padRank(a + 1);
  const b = parseRank(after);
  if (b - a <= 1) throw new RankExhaustedError(before, after);
  return padRank(a + Math.floor((b - a) / 2));
}
