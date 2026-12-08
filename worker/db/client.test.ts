import { describe, expect, it } from "vitest";
import { isQueryReadTimeout, retryQueryReadTimeout } from "./client";

function queryReadTimeout(): Error {
  return new Error("Failed query", { cause: new Error("Query read timeout") });
}

describe("retryQueryReadTimeout", () => {
  it("retries only query read timeouts and returns a later success", async () => {
    let attempts = 0;
    const result = await retryQueryReadTimeout(async () => {
      attempts++;
      if (attempts < 3) throw queryReadTimeout();
      return "ok";
    });
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("does not retry other errors", async () => {
    let attempts = 0;
    await expect(
      retryQueryReadTimeout(async () => {
        attempts++;
        throw new Error("invalid credentials");
      }),
    ).rejects.toThrow("invalid credentials");
    expect(attempts).toBe(1);
  });

  it("throws after the configured number of attempts", async () => {
    let attempts = 0;
    await expect(
      retryQueryReadTimeout(async () => {
        attempts++;
        throw queryReadTimeout();
      }, 2),
    ).rejects.toThrow("Failed query");
    expect(attempts).toBe(2);
  });
});

describe("isQueryReadTimeout", () => {
  it("recognizes query read timeout causes", () => {
    expect(isQueryReadTimeout(queryReadTimeout())).toBe(true);
    expect(isQueryReadTimeout(new Error("Query read timeout"))).toBe(true);
    expect(isQueryReadTimeout(new Error("Query read timeout", { cause: "Query read timeout" }))).toBe(true);
    expect(isQueryReadTimeout(new Error("other"))).toBe(false);
  });
});
