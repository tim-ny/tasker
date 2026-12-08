import { describe, expect, it } from "vitest";
import {
  addDaysToDate,
  addMonthsToDate,
  nextOccurrenceSchedule,
  recurrenceFromRule,
  recurrenceToRule,
} from "./recurrence";

describe("recurrence rules", () => {
  it.each(["daily", "weekly", "monthly"] as const)("round-trips %s recurrence", (frequency) => {
    const recurrence = { frequency };
    expect(recurrenceFromRule(recurrenceToRule(recurrence).rrule, recurrenceToRule(recurrence).mode)).toEqual(recurrence);
  });

  it("round-trips N days after completion", () => {
    const recurrence = { frequency: "after_completion", days: 14 } as const;
    const rule = recurrenceToRule(recurrence);
    expect(rule).toEqual({ rrule: "FREQ=DAILY;INTERVAL=14", mode: "after_completion" });
    expect(recurrenceFromRule(rule.rrule, rule.mode)).toEqual(recurrence);
  });
});

describe("calendar recurrence", () => {
  it("adds days across month and leap-year boundaries", () => {
    expect(addDaysToDate("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysToDate("2024-02-29", 1)).toBe("2024-03-01");
    expect(addDaysToDate("2024-12-31", 1)).toBe("2025-01-01");
  });

  it("clamps monthly dates to the last valid day", () => {
    expect(addMonthsToDate("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsToDate("2023-01-31", 1)).toBe("2023-02-28");
    expect(addMonthsToDate("2024-12-31", 1)).toBe("2025-01-31");
  });

  it.each([
    [{ frequency: "daily" }, "2024-02-28", "2024-03-02"],
    [{ frequency: "weekly" }, "2024-02-28", "2024-03-06"],
    [{ frequency: "monthly" }, "2024-01-31", "2024-03-31"],
  ] as const)("advances scheduledFor for %s recurrence", (recurrence, scheduledFor, expected) => {
    expect(
      nextOccurrenceSchedule(
        { scheduledFor, dueAt: null },
        recurrence,
        new Date("2024-03-01T12:00:00.000Z"),
        "2024-03-01",
      ).scheduledFor,
    ).toBe(expected);
  });

  it("rolls missed fixed occurrences forward instead of creating past recurrences", () => {
    expect(
      nextOccurrenceSchedule(
        { scheduledFor: "2024-01-01", dueAt: null },
        { frequency: "daily" },
        new Date("2024-01-04T12:00:00.000Z"),
        "2024-01-04",
      ).scheduledFor,
    ).toBe("2024-01-05");

    expect(
      nextOccurrenceSchedule(
        { scheduledFor: null, dueAt: new Date("2024-01-01T10:00:00.000Z") },
        { frequency: "daily" },
        new Date("2024-01-04T12:00:00.000Z"),
        "2024-01-04",
      ).dueAt?.toISOString(),
    ).toBe("2024-01-05T10:00:00.000Z");
  });

  it("schedules N days after completion using the owner's completion date", () => {
    const completedAt = new Date("2024-03-01T23:30:00.000Z");
    const next = nextOccurrenceSchedule(
      { scheduledFor: "2024-02-01", dueAt: new Date("2024-02-01T10:00:00.000Z") },
      { frequency: "after_completion", days: 14 },
      completedAt,
      "2024-03-02", // owner-local completion date can differ from UTC
    );
    expect(next.scheduledFor).toBe("2024-03-16");
    expect(next.dueAt?.toISOString()).toBe("2024-03-15T23:30:00.000Z");
  });

  it("does not invent schedule fields", () => {
    expect(
      nextOccurrenceSchedule(
        { scheduledFor: null, dueAt: null },
        { frequency: "daily" },
        new Date(),
        "2024-03-01",
      ),
    ).toEqual({ scheduledFor: null, dueAt: null });
  });
});
