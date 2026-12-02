import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db.js';

const STATE_TTL_SECONDS = 10 * 60;
const hashState = (value: string) => createHash('sha256').update(value).digest('hex');

export async function createOAuthState(userId: string, provider: 'meta'): Promise<string> {
  if (!userId) throw new Error('Authenticated user ID is required to start OAuth.');
  const state = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + STATE_TTL_SECONDS * 1000);
  await db.query(
    'INSERT INTO oauth_states (state_hash,user_id,provider,expires_at) VALUES ($1,$2,$3,$4)',
    [hashState(state), userId, provider, expiresAt],
  );
  return state;
}

export async function consumeOAuthState(state: string, userId: string, provider: 'meta'): Promise<boolean> {
  if (!state || !userId) return false;
  const result = await db.query(
    `UPDATE oauth_states SET consumed_at=NOW()
      WHERE state_hash=$1 AND user_id=$2 AND provider=$3
        AND expires_at > NOW() AND consumed_at IS NULL
      RETURNING state_hash`,
    [hashState(state), userId, provider],
  );
  return result.rowCount === 1;
}

export async function purgeExpiredOAuthStates(): Promise<number> {
  const result = await db.query('DELETE FROM oauth_states WHERE expires_at < NOW() OR consumed_at < NOW() - INTERVAL \'1 day\'');
  return result.rowCount ?? 0;
}
