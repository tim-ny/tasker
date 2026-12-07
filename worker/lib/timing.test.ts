import { describe, expect, it } from "vitest";
import { constantTimeEquals } from "./timing";

describe("constantTimeEquals (spec §3)", () => {
  it("matches identical strings", () => {
    expect(constantTimeEquals("secret-token", "secret-token")).toBe(true);
    expect(constantTimeEquals("", "")).toBe(true);
  });

  it("rejects different strings of the same length", () => {
    expect(constantTimeEquals("secret-token", "secret-tokeN")).toBe(false);
    expect(constantTimeEquals("aaaa", "aaab")).toBe(false);
  });

  // Regression: a wrong-length setup token used to return true (setup bypass)
  it("rejects different lengths in both directions", () => {
    expect(constantTimeEquals("x", "a-much-longer-token")).toBe(false);
    expect(constantTimeEquals("a-much-longer-token", "x")).toBe(false);
    expect(constantTimeEquals("", "anything")).toBe(false);
  });
});
