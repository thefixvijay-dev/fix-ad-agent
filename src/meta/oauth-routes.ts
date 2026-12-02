import type { Express, Request, RequestHandler } from 'express';
import { createMetaAuthorizationUrl, completeMetaAuthorization } from './oauth.js';
import { listMetaConnections, revokeMetaConnection } from '../repositories/meta-connections.js';

type UserIdResolver = (request: Request) => string;

/**
 * Mount Meta OAuth endpoints only after supplying the application's verified MCP/OIDC auth middleware.
 * The callback is intentionally public: the random, short-lived, one-time state is bound to the initiating user in PostgreSQL.
 */
export function mountMetaOAuthRoutes(app: Express, requireUser: RequestHandler, getUserId: UserIdResolver) {
  app.get('/auth/meta/start', requireUser, async (request, response) => {
    try {
      const userId = getUserId(request);
      if (!userId) return response.status(401).json({ error: 'Authentication required.' });
      const authorizationUrl = await createMetaAuthorizationUrl(userId);
      return response.redirect(302, authorizationUrl);
    } catch (error) {
      console.error('[Meta OAuth] Unable to start authorization', error);
      return response.status(500).json({ error: 'Unable to start Meta authorization. Check server configuration.' });
    }
  });

  app.get('/auth/meta/callback', async (request, response) => {
    const state = typeof request.query.state === 'string' ? request.query.state : '';
    const code = typeof request.query.code === 'string' ? request.query.code : '';
    // Never reflect provider-supplied error_description or other callback text.
    if (request.query.error || !state || !code) {
      return response.status(400).send('Meta authorization was not completed. You can close this page and try again.');
    }
    try {
      const connection = await completeMetaAuthorization({ state, code });
      return response.status(200).type('html').send(
        `<!doctype html><html><head><meta charset="utf-8"><title>Meta connected</title></head><body><h2>Meta account connected</h2><p>Your Meta authorization was saved securely. You can return to Fix Ad Agent.</p><p>Connection ID: ${connection.connectionId}</p></body></html>`,
      );
    } catch (error) {
      console.error('[Meta OAuth] Callback failed', error);
      return response.status(400).send('Meta authorization could not be completed. Please restart the connection from Fix Ad Agent.');
    }
  });

  app.get('/auth/meta/connections', requireUser, async (request, response) => {
    try {
      const userId = getUserId(request);
      if (!userId) return response.status(401).json({ error: 'Authentication required.' });
      const connections = await listMetaConnections(userId);
      return response.json({ connections });
    } catch (error) {
      console.error('[Meta OAuth] Could not list connections', error);
      return response.status(500).json({ error: 'Unable to load Meta connections.' });
    }
  });

  app.delete('/auth/meta/connections/:connectionId', requireUser, async (request, response) => {
    try {
      const userId = getUserId(request);
      if (!userId) return response.status(401).json({ error: 'Authentication required.' });
      const rawConnectionId = request.params.connectionId;
      const connectionId = Array.isArray(rawConnectionId) ? rawConnectionId[0] : rawConnectionId;
      if (!connectionId) return response.status(400).json({ error: 'Connection ID is required.' });
      const revoked = await revokeMetaConnection(userId, connectionId);
      return response.status(revoked ? 200 : 404).json({ success: revoked });
    } catch (error) {
      console.error('[Meta OAuth] Could not revoke connection', error);
      return response.status(500).json({ error: 'Unable to disconnect Meta account.' });
    }
  });
}
