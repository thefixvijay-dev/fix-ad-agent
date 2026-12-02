import { db } from '../db.js';

export interface AuditEntry {
  id: string;
  user_id: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  details: Record<string, unknown>;
  created_at: Date;
}

export async function writeAuditEntry(input: { userId: string; action: string; resourceType?: string; resourceId?: string; details?: Record<string, unknown> }) {
  if (!input.userId) throw new Error('Authenticated user ID is required for audit logging.');
  if (!input.action || input.action.length > 120) throw new Error('Audit action must be 1-120 characters.');
  const result = await db.query<AuditEntry>(
    `INSERT INTO audit_logs (user_id,action,resource_type,resource_id,details)
     VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *`,
    [input.userId,input.action,input.resourceType ?? null,input.resourceId ?? null,JSON.stringify(input.details ?? {})],
  );
  return result.rows[0];
}

export async function listAuditEntries(userId: string, requestedLimit = 50) {
  if (!userId) throw new Error('Authenticated user ID is required to read audit logs.');
  const limit = Math.max(1, Math.min(200, Math.trunc(requestedLimit) || 50));
  const result = await db.query<AuditEntry>(
    `SELECT id,user_id,action,resource_type,resource_id,details,created_at
       FROM audit_logs WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2`,
    [userId,limit],
  );
  return result.rows;
}
