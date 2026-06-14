import AuditLog from "../models/auditLog";

export const logAdminAction = async ({
  actor,
  action,
  targetModel,
  targetId,
  metadata,
  ip,
}: {
  actor: string;
  action: string;
  targetModel?: string;
  targetId?: string;
  metadata?: object;
  ip?: string;
}) => {
  try {
    await AuditLog.create({ actor, action, targetModel, targetId, metadata, ip });
  } catch (err) {
    // Audit logging must never crash the main operation
    console.error("Failed to write audit log:", err);
  }
};
