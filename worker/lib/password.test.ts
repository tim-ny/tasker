import { describe, expect, it } from "vitest";
import { DEFAULT_ITERATIONS, hashPassword, verifyPassword } from "./password";

const PEPPER = "test-pepper";

describe("PIN hashing (spec §3)", () => {
  it("round-trips the correct PIN", async () => {
    const stored = await hashPassword("123456", PEPPER);
    expect(await verifyPassword("123456", PEPPER, stored)).toBe(true);
  });

  it("rejects a wrong PIN", async () => {
    const stored = await hashPassword("123456", PEPPER);
    expect(await verifyPassword("123457", PEPPER, stored)).toBe(false);
    expect(await verifyPassword("", PEPPER, stored)).toBe(false);
  });

  it("salts every hash (same PIN, different output)", async () => {
    const a = await hashPassword("123456", PEPPER);
    const b = await hashPassword("123456", PEPPER);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^pbkdf2-sha256\$\d+\$/);
    expect(Number(a.split("$")[1])).toBe(DEFAULT_ITERATIONS);
  });

  it("peppers the input (different pepper fails)", async () => {
    const stored = await hashPassword("123456", PEPPER);
    expect(await verifyPassword("123456", "wrong-pepper", stored)).toBe(false);
  });

  it("fails closed on malformed stored values", async () => {
    expect(await verifyPassword("123456", PEPPER, "not-a-hash")).toBe(false);
    expect(await verifyPassword("123456", PEPPER, "pbkdf2-sha256$x$y$z")).toBe(false);
    expect(await verifyPassword("123456", PEPPER, "argon2$1$2$3")).toBe(false);
  });
});
