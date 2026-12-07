/**
 * Local calendar helpers (spec §5): the client owns its timezone. The server
 * only ever receives instants (`from`/`to`/`dueAt`) or plain local dates
 * (`date`/`scheduledFor`) computed here.
 */

/** Midnight of today + `daysAhead`, in the local timezone. */
export function startOfLocalDay(daysAhead = 0): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);
}

/** `yyyy-mm-dd` for the local calendar date. */
export function localDateKey(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Parses `yyyy-mm-dd` as a LOCAL date (never `new Date(string)`, which is UTC). */
export function parseLocalDate(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Window bounds for the date views, as the server expects them:
 * instants for `from`/`to`, the local calendar date for `date`.
 */
export function dayBounds(): { from: string; to: string; date: string } {
  const from = startOfLocalDay();
  const to = startOfLocalDay(1);
  return { from: from.toISOString(), to: to.toISOString(), date: localDateKey(from) };
}

/** True when the due instant falls before the start of the local day. */
export function isOverdue(dueAt: string | null | undefined): boolean {
  if (!dueAt) return false;
  return new Date(dueAt).getTime() < startOfLocalDay().getTime();
}

/** True when the due instant falls inside the local day starting at `daysAhead`. */
export function isDueOn(dueAt: string | null | undefined, daysAhead = 0): boolean {
  if (!dueAt) return false;
  const start = startOfLocalDay(daysAhead).getTime();
  return new Date(dueAt).getTime() >= start && new Date(dueAt).getTime() < start + 86_400_000;
}

/**
 * Human label for a due date: "Today 5:00 PM", "Tomorrow", "Yesterday",
 * "3 days ago", "Dec 12" (with the year when it is not the current one).
 */
export function formatDue(dueAt: string | null | undefined, dueHasTime: boolean): string | null {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  const today = startOfLocalDay();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const diffDays = Math.round((dueDay.getTime() - today.getTime()) / 86_400_000);
  const time = due.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  let label: string;
  if (diffDays <= -2) label = `${Math.abs(diffDays)} days ago`;
  else if (diffDays === -1) label = "Yesterday";
  else if (diffDays === 0) label = "Today";
  else if (diffDays === 1) label = "Tomorrow";
  else if (diffDays < 7) label = due.toLocaleDateString(undefined, { weekday: "short" });
  else
    label = due.toLocaleDateString(
      undefined,
      due.getFullYear() === today.getFullYear()
        ? { month: "short", day: "numeric" }
        : { month: "short", day: "numeric", year: "numeric" },
    );

  return dueHasTime ? `${label} · ${time}` : label;
}

/** Label for a plain `yyyy-mm-dd` date key ("Today", "Fri", "Dec 12"). */
export function formatDayKey(key: string): string {
  const date = parseLocalDate(key);
  if (!date) return key;
  return formatDue(date.toISOString(), false) ?? key;
}
