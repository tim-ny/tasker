import { activityLog } from "../db/schema";
import type { ActivityAction, ActivitySource } from "../db/schema";
import type { Db } from "../db/client";

export interface ActivityInput {
  entityType: "task" | "note" | "project";
  entityId: string;
  action: ActivityAction;
  field?: string;
  oldValue?: unknown;
  newValue?: unknown;
  source?: ActivitySource;
}

/**
 * Record a user-visible change (spec §6): history, "what did I do this week"
 * and undo all read from here. Call inside the same transaction as the change.
 */
export async function logActivity(db: Db, input: ActivityInput): Promise<void> {
  await db.insert(activityLog).values({
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    field: input.field ?? null,
    oldValue: input.oldValue ?? null,
    newValue: input.newValue ?? null,
    source: input.source ?? "user",
  });
}
