import { createOAuthState, consumeOAuthState } from '../security/oauth-state.js';
import { encryptToken } from '../security/token-crypto.js';
import { saveMetaConnection } from '../repositories/meta-connections.js';

const META_DIALOG = 'https://www.facebook.com/vXX.X/dialog/oauth';
const META_GRAPH = 'https://graph.facebook.com/vXX.X';
const SCOPES = ['ads_read', 'ads_management', 'business_management'];

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

function metaEndpoints() {
  const version = requiredEnv('META_GRAPH_API_VERSION');
  if (!/^v\d+\.\d+$/.test(version)) throw new Error('META_GRAPH_API_VERSION must look like vXX.X.');
  return { dialog: `https://www.facebook.com/${version}/dialog/oauth`, graph: `https://graph.facebook.com/${version}` };
}

export async function createMetaAuthorizationUrl(userId: string): Promise<string> {
  const state = await createOAuthState(userId, 'meta');
  const { dialog } = metaEndpoints();
  const url = new URL(dialog);
  url.searchParams.set('client_id', requiredEnv('META_APP_ID'));
  url.searchParams.set('redirect_uri', requiredEnv('META_REDIRECT_URI'));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('scope', SCOPES.join(','));
  url.searchParams.set('auth_type', 'rerequest');
  return url.toString();
}

interface TokenResponse { access_token: string; token_type: string; expires_in?: number; error?: { message?: string; code?: number } }
interface MetaProfile { id: string; name?: string }
interface MetaPermission { permission: string; status: 'granted'|'declined'|'expired' }

async function metaFetch<T>(url: URL): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const body = await response.json() as T & { error?: { message?: string; code?: number } };
  if (!response.ok || body.error) throw new Error(`Meta OAuth failed: ${body.error?.message || `HTTP ${response.status}`}`);
  return body;
}

export async function completeMetaAuthorization(input: { state: string; code: string }) {
  const { state, code } = input;
  if (!code || !state) throw new Error('OAuth state and authorization code are required.');
  const userId = await consumeOAuthState(state, 'meta');
  if (!userId) throw new Error('OAuth state is invalid, expired, or already used. Restart Meta connection.');
  const { graph } = metaEndpoints();
  const redirectUri = requiredEnv('META_REDIRECT_URI');
  const appId = requiredEnv('META_APP_ID');
  const appSecret = requiredEnv('META_APP_SECRET');
  const shortUrl = new URL(`${graph}/oauth/access_token`);
  shortUrl.searchParams.set('client_id', appId);
  shortUrl.searchParams.set('client_secret', appSecret);
  shortUrl.searchParams.set('redirect_uri', redirectUri);
  shortUrl.searchParams.set('code', code);
  const shortToken = await metaFetch<TokenResponse>(shortUrl);
  if (!shortToken.access_token) throw new Error('Meta did not return an access token.');
  const longUrl = new URL(`${graph}/oauth/access_token`);
  longUrl.searchParams.set('grant_type', 'fb_exchange_token');
  longUrl.searchParams.set('client_id', appId);
  longUrl.searchParams.set('client_secret', appSecret);
  longUrl.searchParams.set('fb_exchange_token', shortToken.access_token);
  const longToken = await metaFetch<TokenResponse>(longUrl);
  const accessToken = longToken.access_token || shortToken.access_token;
  const profileUrl = new URL(`${graph}/me`);
  profileUrl.searchParams.set('fields', 'id,name');
  profileUrl.searchParams.set('access_token', accessToken);
  const profile = await metaFetch<MetaProfile>(profileUrl);
  if (!profile.id) throw new Error('Meta profile response did not include a user ID.');
  const permissionsUrl = new URL(`${graph}/me/permissions`);
  permissionsUrl.searchParams.set('access_token', accessToken);
  const permissionResponse = await metaFetch<{ data: MetaPermission[] }>(permissionsUrl);
  const grantedScopes = permissionResponse.data.filter((item) => item.status === 'granted').map((item) => item.permission);
  if (!grantedScopes.includes('ads_read')) throw new Error('The Meta account did not grant ads_read. Disconnect and reconnect with the required permission.');
  const expiresIn = longToken.expires_in ?? shortToken.expires_in;
  const tokenExpiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : undefined;
  const connection = await saveMetaConnection({
    userId, metaUserId: profile.id, accountName: profile.name,
    encryptedAccessToken: encryptToken(accessToken),
    tokenExpiresAt, grantedScopes,
  });
  return { connectionId: connection.id, metaUserId: profile.id, name: profile.name ?? null, tokenExpiresAt: tokenExpiresAt?.toISOString() ?? null, grantedScopes };
}

export { SCOPES as META_REQUESTED_SCOPES };
