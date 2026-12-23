/**
 * Match jobs settled in a date range. Rows from before `settledAt` existed fall
 * back to `updatedAt`. Combine with other `$or` conditions through `$and`.
 */
export const settledBetween = (start: Date, end?: Date) => {
  const range = end ? { $gte: start, $lte: end } : { $gte: start };
  return { $or: [{ settledAt: range }, { settledAt: null, updatedAt: range }] };
};

const FINISHED_STATUSES = ["paid", "delivered", "completed", "collected", "cancelled", "rejected"];

export const FINISHED_JOB_MESSAGE = "This job is finished, so it can't move to another rider.";

/** A finished job that already has a rider keeps that rider, because pay follows the assignment. */
export const isLockedToRider = (job: { status?: string | null; deliveryPersonnel?: unknown }): boolean =>
  Boolean(job.deliveryPersonnel) && FINISHED_STATUSES.includes(job.status || "");
