import type { Schema } from "mongoose";

/**
 * Records when a job first became payable. Pay weeks, remittances and finance
 * bucket on this date: `updatedAt` moves on every later save, so rating an old
 * delivery used to pull it into the current week's pay.
 */
export const settledAtPlugin = (schema: Schema<any>, opts: { statuses: readonly string[] }) => {
  const isPayable = (status: unknown) => opts.statuses.includes(String(status));

  schema.add({ settledAt: { type: Date, default: null, index: true } });

  schema.post("init", function (this: any) {
    this.$locals.loadedStatus = this.get("status");
    this.$locals.loadedUpdatedAt = this.get("updatedAt");
  });

  schema.pre("save", function (this: any, next) {
    // A partially selected document can't tell "not settled" from "not loaded".
    if (!this.isNew && (!this.isSelected("settledAt") || !this.isSelected("status"))) return next();

    if (!isPayable(this.get("status"))) {
      if (this.get("settledAt")) this.set("settledAt", null);
      return next();
    }
    if (this.get("settledAt")) return next();

    // Rows settled before this field existed keep their original date.
    const wasPayable = !this.isNew && isPayable(this.$locals.loadedStatus);
    const legacyDate = wasPayable
      ? (!this.isModified("deliveredAt") && this.get("deliveredAt")) || this.$locals.loadedUpdatedAt
      : null;
    this.set("settledAt", legacyDate || new Date());
    next();
  });
};
