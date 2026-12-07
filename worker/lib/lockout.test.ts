import { describe, expect, it } from "vitest";
import {
  LOCKOUT_BASE_SECONDS,
  LOCKOUT_MAX_SECONDS,
  LOCKOUT_THRESHOLD,
  clearedState,
  isLocked,
  recordFailure,
} from "./lockout";

describe("lockout (spec §3)", () => {
  const t0 = 1_700_000_000_000;

  it("does not lock before the threshold", () => {
    let state = { failedAttempts: 0, lockedUntil: null as number | null };
    for (let i = 0; i < LOCKOUT_THRESHOLD - 1; i++) {
      state = recordFailure(state, t0);
      expect(isLocked(state, t0)).toBe(false);
    }
    expect(state.failedAttempts).toBe(LOCKOUT_THRESHOLD - 1);
  });

  it("locks at the threshold for the base duration", () => {
    let state = { failedAttempts: 0, lockedUntil: null as number | null };
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) state = recordFailure(state, t0);
    expect(isLocked(state, t0)).toBe(true);
    expect(state.lockedUntil).toBe(t0 + LOCKOUT_BASE_SECONDS * 1000);
    expect(isLocked(state, state.lockedUntil!)).toBe(false); // boundary: unlocked once expired
  });

  it("doubles the lock with each further failure", () => {
    let state = { failedAttempts: 0, lockedUntil: null as number | null };
    for (let i = 0; i < LOCKOUT_THRESHOLD + 1; i++) state = recordFailure(state, t0); // 6th failure
    expect(state.lockedUntil).toBe(t0 + LOCKOUT_BASE_SECONDS * 2 * 1000);
    state = recordFailure(state, t0); // 7th failure
    expect(state.lockedUntil).toBe(t0 + LOCKOUT_BASE_SECONDS * 4 * 1000);
  });

  it("caps the lock at the maximum", () => {
    let state = { failedAttempts: 0, lockedUntil: null as number | null };
    for (let i = 0; i < LOCKOUT_THRESHOLD + 20; i++) state = recordFailure(state, t0);
    expect(state.lockedUntil).toBe(t0 + LOCKOUT_MAX_SECONDS * 1000);
  });

  it("clears state on successful login", () => {
    expect(clearedState()).toEqual({ failedAttempts: 0, lockedUntil: null });
  });
});
