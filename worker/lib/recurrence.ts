import type { Recurrence } from "../../shared/schemas/tasks";

const DAY_MS = 86_400_000;

export type RecurrenceMode = "fixed" | "after_completion";

export interface StoredRecurrenceRule {
  rrule: string;
  mode: RecurrenceMode;
}

export interface OccurrenceSchedule {
  scheduledFor: string | null;
  dueAt: Date | null;
}

/** Convert the public repeat choice to the existing RFC-5545 recurrence table. */
export function recurrenceToRule(recurrence: Recurrence): StoredRecurrenceRule {
  switch (recurrence.frequency) {
    case "daily":
      return { rrule: "FREQ=DAILY", mode: "fixed" };
    case "weekly":
      return { rrule: "FREQ=WEEKLY", mode: "fixed" };
    case "monthly":
      return { rrule: "FREQ=MONTHLY", mode: "fixed" };
    case "after_completion":
      return { rrule: `FREQ=DAILY;INTERVAL=${recurrence.days}`, mode: "after_completion" };
  }
}

/** Read recurrence rules created by `recurrenceToRule`. */
export function recurrenceFromRule(rrule: string, mode: RecurrenceMode): Recurrence | null {
  const components = Object.fromEntries(
    rrule
      .split(";")
      .map((part) => part.trim().split("=", 2))
      .filter((part): part is [string, string] => part.length === 2)
      .map(([key, value]) => [key.toUpperCase(), value]),
  );
  const freq = components.FREQ?.toUpperCase();

  if (mode === "after_completion") {
    const days = Number(components.INTERVAL ?? "1");
    if (freq !== "DAILY" || !Number.isInteger(days) || days < 1 || days > 3650) return null;
    return { frequency: "after_completion", days };
  }

  if (freq === "DAILY") return { frequency: "daily" };
  if (freq === "WEEKLY") return { frequency: "weekly" };
  if (freq === "MONTHLY") return { frequency: "monthly" };
  return null;
}

function isoParts(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid calendar date: ${value}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Add calendar days without relying on the process timezone. */
export function addDaysToDate(value: string, days: number): string {
  const { year, month, day } = isoParts(value);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

/** Add calendar months, clamping e.g. January 31 to February 28. */
export function addMonthsToDate(value: string, months: number): string {
  const { year, month, day } = isoParts(value);
  const monthIndex = month - 1 + months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return isoDate(targetYear, targetMonth + 1, Math.min(day, lastDay));
}

function advanceDate(value: string, recurrence: Exclude<Recurrence, { frequency: "after_completion" }>): string {
  if (recurrence.frequency === "daily") return addDaysToDate(value, 1);
  if (recurrence.frequency === "weekly") return addDaysToDate(value, 7);
  return addMonthsToDate(value, 1);
}

/** Roll a fixed schedule forward until its next occurrence is not in the past. */
function advanceDateUntilAfter(
  value: string,
  recurrence: Exclude<Recurrence, { frequency: "after_completion" }>,
  completionDate: string,
): string {
  if (recurrence.frequency === "monthly") return advanceMonthlyDateUntilAfter(value, completionDate);

  let next = advanceDate(value, recurrence);
  while (next <= completionDate) next = advanceDate(next, recurrence);
  return next;
}

/** Advance N months from the original day, clamping short months without drift. */
function advanceMonthlyDateUntilAfter(value: string, completionDate: string): string {
  let months = 1;
  let next = addMonthsToDate(value, months);
  while (next <= completionDate) {
    months++;
    next = addMonthsToDate(value, months);
  }
  return next;
}

function addMonthsToTimestamp(value: Date, months: number): Date {
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth();
  const day = value.getUTCDate();
  const monthIndex = month + months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      Math.min(day, lastDay),
      value.getUTCHours(),
      value.getUTCMinutes(),
      value.getUTCSeconds(),
      value.getUTCMilliseconds(),
    ),
  );
}

function advanceTimestamp(value: Date, recurrence: Exclude<Recurrence, { frequency: "after_completion" }>): Date {
  if (recurrence.frequency === "daily") return new Date(value.getTime() + DAY_MS);
  if (recurrence.frequency === "weekly") return new Date(value.getTime() + 7 * DAY_MS);
  return addMonthsToTimestamp(value, 1);
}

/** Roll a fixed schedule forward until its next occurrence is not in the past. */
function advanceTimestampUntilAfter(
  value: Date,
  recurrence: Exclude<Recurrence, { frequency: "after_completion" }>,
  completedAt: Date,
): Date {
  if (recurrence.frequency === "monthly") return advanceMonthlyTimestampUntilAfter(value, completedAt);

  const completedAtMs = completedAt.getTime();
  let next = advanceTimestamp(value, recurrence);
  while (next.getTime() <= completedAtMs) next = advanceTimestamp(next, recurrence);
  return next;
}

/** Advance N months from the original day, clamping short months without drift. */
function advanceMonthlyTimestampUntilAfter(value: Date, completedAt: Date): Date {
  const completedAtMs = completedAt.getTime();
  let months = 1;
  let next = addMonthsToTimestamp(value, months);
  while (next.getTime() <= completedAtMs) {
    months++;
    next = addMonthsToTimestamp(value, months);
  }
  return next;
}

/**
 * Compute schedule fields for the next occurrence. Existing scheduled/due
 * fields are retained when present; recurrence never invents an extra field.
 */
export function nextOccurrenceSchedule(
  current: OccurrenceSchedule,
  recurrence: Recurrence,
  completedAt: Date,
  completionDate: string,
): OccurrenceSchedule {
  const scheduledFor = current.scheduledFor;
  const dueAt = current.dueAt;

  if (recurrence.frequency === "after_completion") {
    return {
      scheduledFor: scheduledFor ? addDaysToDate(completionDate, recurrence.days) : scheduledFor,
      dueAt: dueAt ? new Date(completedAt.getTime() + recurrence.days * DAY_MS) : dueAt,
    };
  }

  return {
    scheduledFor: scheduledFor ? advanceDateUntilAfter(scheduledFor, recurrence, completionDate) : scheduledFor,
    dueAt: dueAt ? advanceTimestampUntilAfter(dueAt, recurrence, completedAt) : dueAt,
  };
}
