import { describe, expect, it } from "vitest";
import { isRouteActive } from "./navigation";

describe("isRouteActive", () => {
  it("matches exact routes", () => {
    expect(isRouteActive("/projects", "/projects")).toBe(true);
    expect(isRouteActive("/projects", "/projects/")).toBe(true);
    expect(isRouteActive("/today", "/today")).toBe(true);
    expect(isRouteActive("/today", "/upcoming")).toBe(false);
  });

  it("matches child routes without matching shared prefixes", () => {
    expect(isRouteActive("/projects", "/projects/c7f549d4-9288-4a70-a303-a209006be164")).toBe(true);
    expect(isRouteActive("/projects", "/projects/c7f549d4-9288-4a70-a303-a209006be164/tasks")).toBe(true);
    expect(isRouteActive("/projects", "/projects-archive")).toBe(false);
    expect(isRouteActive("/notes", "/notesfoo")).toBe(false);
    expect(isRouteActive("/settings", "/settings/profile")).toBe(true);
  });

  it("handles root separately", () => {
    expect(isRouteActive("/", "/")).toBe(true);
    expect(isRouteActive("/", "/projects")).toBe(false);
  });
});
