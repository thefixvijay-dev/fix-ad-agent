# Fix Ad Agent

Fix Ad Agent is an MCP server project for reporting on and managing Meta Ads accounts.

## Current development status

This branch is an integration foundation and is **not production-ready**. The original MCP tools in `src/index.ts` still return demo data. The Meta API client, Meta OAuth service, encrypted token storage, OAuth state handling, PostgreSQL repositories, and initial schema are being built as separate modules.

Do not merge this branch into `main`, deploy it to the public service, or advertise it as a live Meta Ads integration until the remaining security and integration work is complete.

## What is present on this branch

- PostgreSQL connection module and repeatable schema migration.
- User-scoped Meta connection repository.
- AES-256-GCM encryption helper for Meta access tokens.
- One-time, expiring OAuth state values stored as SHA-256 hashes and bound to the initiating user.
- Meta authorization-code exchange, long-lived token exchange, profile lookup, and actual granted-permission lookup.
- Meta Marketing API helpers for ad accounts, campaigns, daily campaign insights, campaign status and daily budget.
- MCP OAuth endpoints: `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource/mcp`, `/register`, `/authorize`, `/token`, `/revoke`.
- Meta sign-in as the user identity step, with a short-lived, one-time server-side login transaction and an OAuth callback at `/auth/mcp/meta/callback`.
- Authenticated HTTP MCP tools for real ad accounts, campaigns, campaign/ad set/ad insights, daily/weekly/monthly/custom reports, cost metrics, age/gender audience breakdowns, placement breakdowns, audit history, and data coverage.
- Per-request bearer-token verification and tenant scoping: account connections are loaded only for the authenticated user.
- CI checks for TypeScript and token-encryption tests.

## Required environment variables

See `.env.example`. Never commit `.env` or put secrets in source code.

- `DATABASE_URL`: Neon PostgreSQL connection string.
- `META_APP_ID` and `META_APP_SECRET`: Meta Developer App credentials. Keep the secret only in Render's secret environment variables.
- `META_GRAPH_API_VERSION`: a currently supported Graph API version, in `vNN.N` format.
- `META_REDIRECT_URI`: legacy Meta callback for the separate Meta connection flow.
- `META_MCP_REDIRECT_URI`: `https://fix-ad-agent.onrender.com/auth/mcp/meta/callback`; add this exact URL to Valid OAuth Redirect URIs in the Meta Developer App.
- `TOKEN_ENCRYPTION_KEY`: 32 random bytes represented as 64 hexadecimal characters. Keep stable and private; losing it makes stored tokens unreadable.

Generate an encryption key locally with PowerShell:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$key = -join ($bytes | ForEach-Object { $_.ToString("x2") })
$key
```

Do not send the generated key to anyone or paste it into chat.

## Database

Run migrations only against a configured development database first:

```bash
npm install
npm run db:migrate
```

The initial migration uses `IF NOT EXISTS` and adds missing OAuth-state columns to accommodate the earlier development schema.

## Development checks

```bash
npm install
npm run typecheck
npm test
```

## Security and release gates still outstanding

1. Implement MCP-compatible OAuth authorization-server discovery, dynamic client registration, authorization-code + PKCE, token issuance/refresh/revocation, and a resource-server bearer-token verifier.
2. Connect verified MCP caller identity to `app_users`; do not accept user IDs supplied by tool arguments or query parameters.
3. Mount the Meta OAuth routes behind verified authentication and bind callback state to the initiating user.
4. Replace demo data in all 25 MCP tools with real Meta API calls scoped to the authenticated user's own Meta connection and ad account access.
5. Add pagination, rate-limit handling, token refresh/expiry handling, audit logging, user data deletion, and safe confirmation for every write operation.
6. Add automated tests, regenerate and commit the package lockfile, and validate the deployment on a separate staging service.
7. Complete Meta App Review / Advanced Access as required for the permissions and intended public use; publish privacy policy and terms; complete security review.

The requested permissions include `ads_read`, `ads_management`, and `business_management`. Meta may require App Review and Advanced Access before public users can use the corresponding capabilities. The app must check the permissions actually granted; requesting a permission does not mean it was approved.

## Important distinction

- Meta OAuth authorizes Fix Ad Agent to call Meta on behalf of a user.
- MCP OAuth authorizes a client such as Claude to call Fix Ad Agent.
- These are separate authorization flows. Neither one can replace the other.
