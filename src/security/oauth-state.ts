import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db.js';

const STATE_TTL_SECONDS = 10 * 60;
const hashState = (value: string) => createHash('sha256').update(value).digest('hex');

export async function createOAuthState(userId: string, provider: 'meta'): Promise<string> {
  if (!userId) throw new Error('Authenticated user ID is required to start OAuth.');
  const state = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + STATE_TTL_SECONDS * 1000);
  await db.query('INSERT INTO oauth_states (state_hash,user_id,provider,expires_at) VALUES ($1,$2,$3,$4)', [hashState(state),userId,provider,expiresAt]);
  return state;
}

// The random state is the callback's one-time capability. Its stored owner is returned only after an atomic consume.
export async function consumeOAuthState(state: string, provider: 'meta'): Promise<string | null> {
  if (!state) return null;
  const result = await db.query<{ user_id: string }>(
    `UPDATE oauth_states SET consumed_at=NOW()
      WHERE state_hash=$1 AND provider=$2 AND expires_at>NOW() AND consumed_at IS NULL
      RETURNING user_id`,
    [hashState(state),provider],
  );
  return result.rows[0]?.user_id ?? null;
}

export async function purgeExpiredOAuthStates(): Promise<number> {
  const result = await db.query("DELETE FROM oauth_states WHERE expires_at < NOW() OR consumed_at < NOW() - INTERVAL '1 day'");
  return result.rowCount ?? 0;
}
