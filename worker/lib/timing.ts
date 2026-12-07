/**
 * Constant-time string comparison for secrets (spec §3).
 * Equal-length comparisons never short-circuit on the first differing byte.
 * Length itself is not secret (tokens are fixed-format), so a wrong length
 * fails immediately.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= (ab[i] as number) ^ (bb[i] as number);
  return diff === 0;
}
