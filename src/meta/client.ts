const graphVersion = (process.env.META_GRAPH_API_VERSION || '').trim();

function graphBase(): string {
  if (!/^v\d+\.\d+$/.test(graphVersion)) throw new Error('Set META_GRAPH_API_VERSION to a supported Meta Graph API version.');
  return `https://graph.facebook.com/${graphVersion}`;
}

export class MetaApiError extends Error {
  constructor(message: string, readonly status: number, readonly metaCode?: number) { super(message); this.name = 'MetaApiError'; }
}

async function request<T>(path: string, token: string, params: Record<string,string> = {}, method: 'GET'|'POST' = 'GET'): Promise<T> {
  if (!token) throw new Error('A user-authorized Meta access token is required.');
  const url = new URL(`${graphBase()}/${path.replace(/^\//, '')}`);
  const headers: Record<string,string> = { Accept: 'application/json' };
  let body: URLSearchParams | undefined;
  if (method === 'GET') {
    for (const [k,v] of Object.entries(params)) url.searchParams.set(k,v);
    url.searchParams.set('access_token', token);
  } else {
    body = new URLSearchParams({ ...params, access_token: token });
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  const response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(20000) });
  const json = await response.json() as { error?: { message?: string; code?: number } };
  if (!response.ok || json.error) throw new MetaApiError(json.error?.message || `Meta API HTTP ${response.status}`, response.status, json.error?.code);
  return json as T;
}

interface Page<T> { data: T[]; paging?: { next?: string; cursors?: { after?: string } } }
export interface MetaAdAccount { id: string; account_id?: string; name?: string; currency?: string; timezone_name?: string; account_status?: number }

export async function getAdAccounts(token: string): Promise<MetaAdAccount[]> {
  const result = await request<Page<MetaAdAccount>>('me/adaccounts', token, { fields: 'id,account_id,name,currency,timezone_name,account_status', limit: '100' });
  return result.data;
}

export async function getCampaigns(token: string, accountId: string) {
  const result = await request<Page<Record<string,unknown>>>(`${accountId}/campaigns`, token, { fields: 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,buying_type', limit: '100' });
  return result.data;
}

export async function getInsights(token: string, accountId: string, since: string, until: string) {
  return request<Page<Record<string,unknown>>>(`${accountId}/insights`, token, { level: 'campaign', time_increment: '1', time_range: JSON.stringify({ since, until }), fields: 'account_id,campaign_id,campaign_name,date_start,date_stop,spend,impressions,reach,clicks,inline_link_clicks,actions,action_values,cpm,cpc,ctr,frequency', limit: '500' });
}

export async function updateCampaignStatus(token: string, campaignId: string, status: 'ACTIVE'|'PAUSED') {
  return request<{success:boolean}>(campaignId, token, { status }, 'POST');
}

export async function updateCampaignDailyBudget(token: string, campaignId: string, dailyBudgetMinorUnits: number) {
  if (!Number.isSafeInteger(dailyBudgetMinorUnits) || dailyBudgetMinorUnits <= 0) throw new Error('Budget must be a positive integer in currency minor units.');
  return request<{success:boolean}>(campaignId, token, { daily_budget: String(dailyBudgetMinorUnits) }, 'POST');
}