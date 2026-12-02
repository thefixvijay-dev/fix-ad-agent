import { db } from '../db.js';

export interface MetaConnectionRow {
  id: string; user_id: string; meta_user_id: string; meta_account_id: string | null;
  account_name: string | null; encrypted_access_token: string; token_expires_at: Date | null;
  granted_scopes: string[]; status: 'active'|'expired'|'revoked';
}

export async function saveMetaConnection(input: { userId: string; metaUserId: string; metaAccountId?: string; accountName?: string; encryptedAccessToken: string; tokenExpiresAt?: Date; grantedScopes: string[] }): Promise<MetaConnectionRow> {
  const result = await db.query<MetaConnectionRow>(
    `INSERT INTO meta_connections (user_id,meta_user_id,meta_account_id,account_name,encrypted_access_token,token_expires_at,granted_scopes,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'active')
     ON CONFLICT (user_id,meta_user_id) DO UPDATE SET meta_account_id=EXCLUDED.meta_account_id, account_name=EXCLUDED.account_name, encrypted_access_token=EXCLUDED.encrypted_access_token, token_expires_at=EXCLUDED.token_expires_at, granted_scopes=EXCLUDED.granted_scopes, status='active', updated_at=NOW() RETURNING *`,
    [input.userId,input.metaUserId,input.metaAccountId ?? null,input.accountName ?? null,input.encryptedAccessToken,input.tokenExpiresAt ?? null,input.grantedScopes]
  );
  return result.rows[0];
}

export async function listMetaConnections(userId: string) {
  const result = await db.query(`SELECT id,user_id,meta_user_id,meta_account_id,account_name,token_expires_at,granted_scopes,status FROM meta_connections WHERE user_id=$1 ORDER BY created_at DESC`, [userId]);
  return result.rows;
}

export async function getMetaConnectionForUser(userId: string, connectionId: string) {
  const result = await db.query<MetaConnectionRow>('SELECT * FROM meta_connections WHERE user_id=$1 AND id=$2 AND status=$3 LIMIT 1', [userId,connectionId,'active']);
  return result.rows[0] ?? null;
}

export async function revokeMetaConnection(userId: string, connectionId: string) {
  const result = await db.query('UPDATE meta_connections SET status=$3, encrypted_access_token=$4, updated_at=NOW() WHERE user_id=$1 AND id=$2 AND status<>$3', [userId,connectionId,'revoked','']);
  return result.rowCount === 1;
}
export async function listActiveMetaConnectionsWithTokens(userId: string) {
  const result = await db.query<MetaConnectionRow>(
    `SELECT * FROM meta_connections WHERE user_id=$1 AND status='active' ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows;
}
