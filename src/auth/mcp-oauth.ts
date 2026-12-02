import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Express, Request, Response, NextFunction } from 'express';
import express from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { db } from '../db.js';
import { encryptToken } from '../security/token-crypto.js';
import { saveMetaConnection } from '../repositories/meta-connections.js';

const ACCESS_TTL_SECONDS = 60 * 60;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const LOGIN_TTL_SECONDS = 10 * 60;
const CODE_TTL_SECONDS = 2 * 60;
const MCP_SCOPE = 'ads_read';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const randomSecret = () => randomBytes(32).toString('base64url');

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

function publicBase(): URL {
  const url = new URL(env('PUBLIC_BASE_URL'));
  if ((url.protocol !== 'https:' && url.hostname !== 'localhost') || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('PUBLIC_BASE_URL must be an HTTPS origin without credentials, path, query or fragment.');
  return url;
}

function metaConfig() {
  const version = env('META_GRAPH_API_VERSION');
  if (!/^v\d+\.\d+$/.test(version)) throw new Error('META_GRAPH_API_VERSION must use a supported vNN.N value.');
  const callback = new URL(env('META_MCP_REDIRECT_URI'));
  if (callback.protocol !== 'https:' || callback.username || callback.password || callback.hash) throw new Error('META_MCP_REDIRECT_URI must be a valid HTTPS callback URL without credentials or a fragment.');
  return {
    graph: `https://graph.facebook.com/${version}`,
    dialog: `https://www.facebook.com/${version}/dialog/oauth`,
    callback: callback.toString(),
    appId: env('META_APP_ID'),
    appSecret: env('META_APP_SECRET'),
  };
}

function redirectAllowed(requested: string, registered: string): boolean {
  if (requested === registered) return true;
  try {
    const a = new URL(requested), b = new URL(registered);
    const loopbacks = new Set(['localhost', '127.0.0.1', '[::1]']);
    return loopbacks.has(a.hostname) && a.hostname === b.hostname &&
      a.protocol === b.protocol && a.pathname === b.pathname && a.search === b.search;
  } catch { return false; }
}

function redirectUriMatches(requested: string, registered: string): boolean {
  if (requested === registered) return true;
  try {
    const a = new URL(requested), b = new URL(registered);
    const loopbacks = new Set(['localhost','127.0.0.1','[::1]']);
    return loopbacks.has(a.hostname) && a.hostname === b.hostname &&
      a.protocol === b.protocol && a.pathname === b.pathname && a.search === b.search;
  } catch { return false; }
}

function safeClientRedirect(uri: string, state?: string, values: Record<string,string> = {}): string {
  const target = new URL(uri);
  for (const [key,value] of Object.entries(values)) target.searchParams.set(key,value);
  if (state) target.searchParams.set('state',state);
  target.searchParams.set('iss', publicBase().origin);
  return target.toString();
}

async function metaJson<T>(url: URL): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const body = await response.json() as T & { error?: { message?: string } };
  if (!response.ok || body.error) throw new Error(body.error?.message || `Meta API returned HTTP ${response.status}`);
  return body;
}

async function finishMetaLogin(transactionHash: string, metaCode: string) {
  const txResult = await db.query<{
    client_id:string; redirect_uri:string; client_state:string|null; code_challenge:string;
    resource:string|null; scopes:string[]; expires_at:Date;
  }>(
    `UPDATE mcp_login_transactions SET consumed_at=NOW()
      WHERE meta_state_hash=$1 AND consumed_at IS NULL AND expires_at>NOW()
      RETURNING client_id,redirect_uri,client_state,code_challenge,resource,scopes,expires_at`,
    [transactionHash],
  );
  const tx = txResult.rows[0];
  if (!tx) throw new Error('Login request expired or was already used. Restart the connection from your MCP client.');

  const cfg = metaConfig();
  const shortUrl = new URL(`${cfg.graph}/oauth/access_token`);
  shortUrl.searchParams.set('client_id',cfg.appId);
  shortUrl.searchParams.set('client_secret',cfg.appSecret);
  shortUrl.searchParams.set('redirect_uri',cfg.callback);
  shortUrl.searchParams.set('code',metaCode);
  const shortToken = await metaJson<{access_token:string;expires_in?:number}>(shortUrl);
  const longUrl = new URL(`${cfg.graph}/oauth/access_token`);
  longUrl.searchParams.set('grant_type','fb_exchange_token');
  longUrl.searchParams.set('client_id',cfg.appId);
  longUrl.searchParams.set('client_secret',cfg.appSecret);
  longUrl.searchParams.set('fb_exchange_token',shortToken.access_token);
  const longToken = await metaJson<{access_token:string;expires_in?:number}>(longUrl);
  const accessToken = longToken.access_token || shortToken.access_token;
  const profileUrl = new URL(`${cfg.graph}/me`);
  profileUrl.searchParams.set('fields','id,name');
  profileUrl.searchParams.set('access_token',accessToken);
  const profile = await metaJson<{id:string;name?:string}>(profileUrl);
  if (!profile.id) throw new Error('Meta did not return a valid account identity.');
  const permissionsUrl = new URL(`${cfg.graph}/me/permissions`);
  permissionsUrl.searchParams.set('access_token',accessToken);
  const permissions = await metaJson<{data:Array<{permission:string;status:string}>}>(permissionsUrl);
  const granted = permissions.data.filter(x=>x.status==='granted').map(x=>x.permission);
  if (!granted.includes('ads_read')) throw new Error('Please grant the ads_read permission to connect your Meta Ads account.');

  const userResult = await db.query<{id:string}>(
    `INSERT INTO app_users(auth_subject,display_name) VALUES($1,$2)
     ON CONFLICT(auth_subject) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=NOW()
     RETURNING id`,
    [`meta:${profile.id}`,profile.name ?? null],
  );
  const userId = userResult.rows[0].id;
  await saveMetaConnection({
    userId,metaUserId:profile.id,accountName:profile.name,
    encryptedAccessToken:encryptToken(accessToken),
    tokenExpiresAt:(longToken.expires_in ?? shortToken.expires_in)
      ? new Date(Date.now()+(longToken.expires_in ?? shortToken.expires_in ?? 0)*1000) : undefined,
    grantedScopes:granted,
  });

  const authorizationCode = randomSecret();
  await db.query(
    `INSERT INTO mcp_authorization_codes(code_hash,client_id,user_id,redirect_uri,code_challenge,resource,scopes,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,NOW()+($8 * INTERVAL '1 second'))`,
    [sha256(authorizationCode),tx.client_id,userId,tx.redirect_uri,tx.code_challenge,tx.resource,tx.scopes,CODE_TTL_SECONDS],
  );
  return safeClientRedirect(tx.redirect_uri,tx.client_state ?? undefined,{code:authorizationCode});
}

export function mountMcpOAuth(app: Express) {
  app.use('/.well-known',cors());
  app.use(express.urlencoded({extended:false,limit:'16kb'}));
  app.use(express.json({limit:'32kb'}));

  const issuer = publicBase();
  const resource = new URL('/mcp',issuer);

  // RFC 8414 authorization-server metadata and RFC 9728 protected-resource metadata.
  app.get('/.well-known/oauth-authorization-server',(_req,res)=>res.json({
    issuer:issuer.origin,
    authorization_endpoint:new URL('/authorize',issuer).toString(),
    token_endpoint:new URL('/token',issuer).toString(),
    registration_endpoint:new URL('/register',issuer).toString(),
    revocation_endpoint:new URL('/revoke',issuer).toString(),
    response_types_supported:['code'],
    grant_types_supported:['authorization_code','refresh_token'],
    code_challenge_methods_supported:['S256'],
    token_endpoint_auth_methods_supported:['none'],
    revocation_endpoint_auth_methods_supported:['none'],
    scopes_supported:[MCP_SCOPE],
    authorization_response_iss_parameter_supported:true,
  }));
  app.get('/.well-known/oauth-protected-resource/mcp',(_req,res)=>res.json({
    resource:resource.toString(),
    authorization_servers:[issuer.origin],
    scopes_supported:[MCP_SCOPE],
    bearer_methods_supported:['header'],
    resource_name:'Fix Ad Agent',
  }));

  // Dynamic client registration: public clients only; redirect URIs are strictly validated.
  app.post('/register',cors(),rateLimit({windowMs:60*60*1000,max:20,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    try {
      const body=req.body as {client_name?:string;redirect_uris?:unknown;token_endpoint_auth_method?:string};
      if(body.token_endpoint_auth_method && body.token_endpoint_auth_method!=='none') return res.status(400).json({error:'invalid_client_metadata'});
      if(!Array.isArray(body.redirect_uris)||body.redirect_uris.length<1||body.redirect_uris.length>10) return res.status(400).json({error:'invalid_redirect_uri'});
      const redirects=body.redirect_uris.filter((x):x is string=>typeof x==='string');
      if(redirects.length!==body.redirect_uris.length||redirects.some(uri=>{
        try { const u=new URL(uri); return !(u.protocol==='https:' || ['localhost','127.0.0.1','[::1]'].includes(u.hostname)) || !!u.username || !!u.password || !!u.hash; } catch { return true; }
      })) return res.status(400).json({error:'invalid_redirect_uri'});
      const clientId=randomUUID();
      const name=typeof body.client_name==='string'?body.client_name.slice(0,120):'MCP Client';
      await db.query('INSERT INTO mcp_oauth_clients(client_id,client_name,redirect_uris) VALUES($1,$2,$3::jsonb)',[clientId,name,JSON.stringify([...new Set(redirects)])]);
      return res.status(201).json({client_id:clientId,client_id_issued_at:Math.floor(Date.now()/1000),client_name:name,redirect_uris:redirects,token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']});
    } catch(error) { console.error('[MCP OAuth] client registration failed',error); return res.status(500).json({error:'server_error'}); }
  });

  // Authorization starts with Meta login. The PKCE challenge is retained server-side.
  app.get('/authorize',rateLimit({windowMs:15*60*1000,max:60,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    try {
      const clientId=String(req.query.client_id??'');
      const redirectUri=String(req.query.redirect_uri??'');
      const responseType=String(req.query.response_type??'');
      const challenge=String(req.query.code_challenge??'');
      const method=String(req.query.code_challenge_method??'');
      const requestedResource=String(req.query.resource??resource.toString());
      const state=typeof req.query.state==='string'?req.query.state:undefined;
      if(responseType!=='code'||method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return res.status(400).send('OAuth authorization requires response_type=code and PKCE S256.');
      if(requestedResource!==resource.toString()) return res.status(400).send('Invalid MCP resource audience.');
      const result=await db.query<{redirect_uris:string[]}>('SELECT redirect_uris FROM mcp_oauth_clients WHERE client_id=$1',[clientId]);
      const client=result.rows[0];
      if(!client||!client.redirect_uris.some(uri=>redirectUriMatches(redirectUri,uri))) return res.status(400).send('Unknown client or unregistered redirect URI.');
      const scopes=String(req.query.scope??MCP_SCOPE).split(' ').filter(Boolean);
      if(scopes.length!==1||scopes[0]!==MCP_SCOPE) return res.status(400).send('Only the ads_read scope is currently available.');
      const transaction=randomSecret();
      const metaState=randomSecret();
      await db.query(
        `INSERT INTO mcp_login_transactions(state_hash,client_id,redirect_uri,client_state,code_challenge,resource,scopes,meta_state_hash,expires_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW()+($9 * INTERVAL '1 second'))`,
        [sha256(transaction),clientId,redirectUri,state??null,challenge,requestedResource,scopes,sha256(metaState),LOGIN_TTL_SECONDS],
      );
      const cfg=metaConfig();
      const metaUrl=new URL(cfg.dialog);
      metaUrl.searchParams.set('client_id',cfg.appId);
      metaUrl.searchParams.set('redirect_uri',cfg.callback);
      metaUrl.searchParams.set('response_type','code');
      metaUrl.searchParams.set('state',metaState);
      metaUrl.searchParams.set('scope','ads_read');
      metaUrl.searchParams.set('auth_type','rerequest');
      return res.redirect(302,metaUrl.toString());
    } catch(error) { console.error('[MCP OAuth] authorize failed',error); return res.status(500).send('Unable to start secure Meta sign-in.'); }
  });

  app.get('/auth/mcp/meta/callback',async(req,res)=>{
    const state=typeof req.query.state==='string'?req.query.state:'';
    const code=typeof req.query.code==='string'?req.query.code:'';
    if(!state||!code||req.query.error) return res.status(400).send('Meta sign-in was cancelled or incomplete. Return to your MCP client and try again.');
    try {
      const redirect=await finishMetaLogin(sha256(state),code);
      return res.redirect(302,redirect);
    } catch(error) {
      console.error('[MCP OAuth] Meta callback failed',error);
      return res.status(400).send('Meta sign-in could not be completed. Check that ads_read is available and try again.');
    }
  });

  app.post('/token',cors(),rateLimit({windowMs:15*60*1000,max:50,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    try {
      const body=req.body as Record<string,string>;
      const clientId=body.client_id;
      if(!clientId||body.client_secret) return res.status(401).json({error:'invalid_client'});
      const client=await db.query('SELECT client_id FROM mcp_oauth_clients WHERE client_id=$1',[clientId]);
      if(!client.rowCount) return res.status(401).json({error:'invalid_client'});
      if(body.grant_type==='authorization_code') {
        if(!body.code||!body.code_verifier||!body.redirect_uri||! /^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier)) return res.status(400).json({error:'invalid_request'});
        const codeHash=sha256(body.code);
        const verifierDigest=createHash('sha256').update(body.code_verifier).digest('base64url');
        const result=await db.query<{user_id:string;redirect_uri:string;code_challenge:string;resource:string|null;scopes:string[]}>(
          `UPDATE mcp_authorization_codes SET consumed_at=NOW()
           WHERE code_hash=$1 AND client_id=$2 AND consumed_at IS NULL AND expires_at>NOW()
             AND redirect_uri=$3 AND code_challenge=$4 RETURNING user_id,redirect_uri,code_challenge,resource,scopes`,
          [codeHash,clientId,body.redirect_uri,verifierDigest],
        );
        const grant=result.rows[0];
        if(!grant) return res.status(400).json({error:'invalid_grant'});
        return issueTokens(res,clientId,grant.user_id,grant.scopes,grant.resource);
      }
      if(body.grant_type==='refresh_token') {
        if(!body.refresh_token) return res.status(400).json({error:'invalid_request'});
        const oldHash=sha256(body.refresh_token);
        const result=await db.query<{user_id:string;scopes:string[];resource:string|null}>(
          `UPDATE mcp_oauth_tokens SET revoked_at=NOW()
           WHERE token_hash=$1 AND token_type='refresh' AND client_id=$2 AND revoked_at IS NULL AND expires_at>NOW()
           RETURNING user_id,scopes,resource`,
          [oldHash,clientId],
        );
        const old=result.rows[0];
        if(!old) return res.status(400).json({error:'invalid_grant'});
        return issueTokens(res,clientId,old.user_id,old.scopes,old.resource);
      }
      return res.status(400).json({error:'unsupported_grant_type'});
    } catch(error) { console.error('[MCP OAuth] token exchange failed',error); return res.status(500).json({error:'server_error'}); }
  });

  app.post('/revoke',cors(),rateLimit({windowMs:15*60*1000,max:50,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    try {
      const token=typeof req.body?.token==='string'?req.body.token:'';
      if(token) await db.query('UPDATE mcp_oauth_tokens SET revoked_at=NOW() WHERE token_hash=$1',[sha256(token)]);
      return res.status(200).json({});
    } catch(error) { console.error('[MCP OAuth] revoke failed',error); return res.status(200).json({}); }
  });
}

async function issueTokens(res:Response,clientId:string,userId:string,scopes:string[],resource:string|null) {
  const access=randomSecret(),refresh=randomSecret();
  await db.query(
    `INSERT INTO mcp_oauth_tokens(token_hash,token_type,client_id,user_id,scopes,resource,expires_at)
     VALUES($1,'access',$2,$3,$4,$5,NOW()+($6 * INTERVAL '1 second')),
           ($7,'refresh',$2,$3,$4,$5,NOW()+($8 * INTERVAL '1 second'))`,
    [sha256(access),clientId,userId,scopes,resource,ACCESS_TTL_SECONDS,sha256(refresh),REFRESH_TTL_SECONDS],
  );
  return res.status(200).json({access_token:access,token_type:'bearer',expires_in:ACCESS_TTL_SECONDS,refresh_token:refresh,scope:scopes.join(' ')});
}

export async function authenticateMcpBearer(req:Request,res:Response,next:NextFunction) {
  const authorization=req.header('authorization')??'';
  const match=/^Bearer ([A-Za-z0-9_-]{40,})$/.exec(authorization);
  if(!match) return res.status(401).set('WWW-Authenticate',`Bearer realm="Fix Ad Agent", resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", publicBase()).toString()}"`).json({error:'unauthorized'});
  try {
    const result=await db.query<{user_id:string;scopes:string[];resource:string|null}>(
      `SELECT user_id,scopes,resource FROM mcp_oauth_tokens
       WHERE token_hash=$1 AND token_type='access' AND revoked_at IS NULL AND expires_at>NOW()`,
      [sha256(match[1])],
    );
    const token=result.rows[0];
    if(!token||!token.scopes.includes(MCP_SCOPE)|| (token.resource && token.resource!==new URL('/mcp',publicBase()).toString())) {
      return res.status(401).set('WWW-Authenticate','Bearer error="invalid_token"').json({error:'invalid_token'});
    }
    res.locals.authenticatedUserId=token.user_id;
    return next();
  } catch(error) {
    console.error('[MCP OAuth] bearer verification failed',error);
    return res.status(503).json({error:'authentication_unavailable'});
  }
}

export function authenticatedUserId(res:Response):string {
  const userId=res.locals.authenticatedUserId;
  if(typeof userId!=='string'||!userId) throw new Error('Verified MCP caller identity is missing.');
  return userId;
}
