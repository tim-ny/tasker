import { describe, expect, it } from "vitest";
import { DrizzleQueryError } from "drizzle-orm";
import { serverErrorLog } from "./logging";

describe("serverErrorLog", () => {
  it("drops Drizzle query params, messages and cause details", () => {
    const secret = "pbkdf2-sha256$100000$secret-salt$secret-hash";
    const err = new DrizzleQueryError(
      "UPDATE auth_config SET pin_hash = $1 WHERE id = $2",
      [secret, 1, "personal task title"],
      Object.assign(new Error(`invalid input includes ${secret}`), { code: "22000", detail: secret }),
    );

    const rendered = JSON.stringify(serverErrorLog(err));

    expect(rendered).toContain("UPDATE auth_config SET pin_hash = $1");
    expect(rendered).toContain("22000");
    expect(rendered).not.toContain(secret);
    expect(rendered).not.toContain("personal task title");
    expect(rendered).not.toContain("params");
    expect(rendered).not.toContain("invalid input includes");
    expect(rendered).not.toContain("detail");
  });

  it("leaves non-Drizzle errors unchanged", () => {
    const err = new Error("ordinary failure");
    expect(serverErrorLog(err)).toBe(err);
  });
});
