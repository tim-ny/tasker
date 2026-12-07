/**
 * PIN lockout with exponential backoff (spec §3).
 * Pure functions — unit tested (spec §6).
 *
 * Policy: the first LOCKOUT_THRESHOLD failures do not lock; each further
 * failure doubles the lock duration from LOCKOUT_BASE_SECONDS up to
 * LOCKOUT_MAX_SECONDS. A successful login clears the state.
 * Attempts made while locked are rejected before verification and do not
 * increment the counter.
 */

export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_BASE_SECONDS = 30;
export const LOCKOUT_MAX_SECONDS = 900; // 15 minutes

export interface LockoutState {
  failedAttempts: number;
  /** Epoch milliseconds; null = not locked. */
  lockedUntil: number | null;
}

export function isLocked(state: LockoutState, now: number): boolean {
  return state.lockedUntil !== null && state.lockedUntil > now;
}

export function recordFailure(state: LockoutState, now: number): LockoutState {
  const failedAttempts = state.failedAttempts + 1;
  let lockedUntil: number | null = null;
  if (failedAttempts >= LOCKOUT_THRESHOLD) {
    const exponent = failedAttempts - LOCKOUT_THRESHOLD;
    const seconds = Math.min(LOCKOUT_BASE_SECONDS * 2 ** exponent, LOCKOUT_MAX_SECONDS);
    lockedUntil = now + seconds * 1000;
  }
  return { failedAttempts, lockedUntil };
}

export function clearedState(): LockoutState {
  return { failedAttempts: 0, lockedUntil: null };
}
