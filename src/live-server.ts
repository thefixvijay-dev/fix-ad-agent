import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { decryptToken } from './security/token-crypto.js';
import { listActiveMetaConnectionsWithTokens } from './repositories/meta-connections.js';
import { listAuditEntries } from './repositories/audit-logs.js';
import { getAdAccounts, getCampaigns, getInsights, type MetaAdAccount } from './meta/client.js';

const NAME='fix-ad-agent';
const VERSION='6.0.0-live-reporting';

function fail(message:string) { return {content:[{type:'text' as const,text:message}],isError:true}; }
function result(value:unknown) { return {content:[{type:'text' as const,text:JSON.stringify(value)}]}; }
function validDate(value:string) {
  return /^\\d{4}-\\d{2}-\\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) &&
    new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
function range(kind:'daily'|'weekly'|'monthly',start?:string,end?:string) {
  const to=end??new Date().toISOString().slice(0,10);
  let from=start;
  if(!from) {
    const d=new Date(to+'T00:00:00Z');
    if(kind==='daily') from=to;
    else if(kind==='monthly') from=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)).toISOString().slice(0,10);
    else { const day=d.getUTCDay(); from=new Date(d.getTime()-(day===0?6:day-1)*86400000).toISOString().slice(0,10); }
  }
  if(!validDate(from)||!validDate(to)||from>to) throw new Error('Use valid startDate/endDate values in YYYY-MM-DD format; startDate must not be later than endDate.');
  if((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000>92) throw new Error('For performance and Meta API limits, request a maximum 93-day range.');
  return {since:from,until:to};
}
function number(value:unknown):number { const n=Number(value??0); return Number.isFinite(n)?n:0; }
function actionValue(actions:unknown,types:string[]):number {
  if(!Array.isArray(actions)) return 0;
  return actions.filter((x:any)=>types.includes(String(x.action_type))).reduce((sum:number,x:any)=>sum+number(x.value),0);
}
function totals(rows:Array<Record<string,any>>) {
  const sum=(field:string)=>rows.reduce((n,row)=>n+number(row[field]),0);
  const spend=sum('spend'), impressions=sum('impressions'), reach=sum('reach'), clicks=sum('clicks');
  const linkClicks=sum('inline_link_clicks');
  const messages=rows.reduce((n,row)=>n+actionValue(row.actions,['onsite_conversion.messaging_conversation_started_7d','messaging_conversation_started_7d','onsite_conversion.messaging_first_reply']),0);
  const leads=rows.reduce((n,row)=>n+actionValue(row.actions,['lead','onsite_conversion.lead_grouped','offsite_conversion.fb_pixel_lead']),0);
  const purchases=rows.reduce((n,row)=>n+actionValue(row.actions,['purchase','omni_purchase','offsite_conversion.fb_pixel_purchase']),0);
  const purchaseValue=rows.reduce((n,row)=>n+actionValue(row.action_values,['purchase','omni_purchase','offsite_conversion.fb_pixel_purchase']),0);
  const round=(n:number)=>Math.round(n*100)/100;
  return {
    spend:round(spend),currency:'account currency',impressions,reach,clicks,linkClicks,
    messages,leads,purchases,purchaseValue:round(purchaseValue),
    cpm:impressions?round(spend/impressions*1000):null,
    cpc:clicks?round(spend/clicks):null,
    ctr:impressions?round(clicks/impressions*100):null,
    costPerMessage:messages?round(spend/messages):null,
    costPerLead:leads?round(spend/leads):null,
    costPerPurchase:purchases?round(spend/purchases):null,
    roas:spend?round(purchaseValue/spend):null,
    rows:rows.length,
  };
}

export function createLiveMcpServer(userId:string) {
  if(!userId) throw new Error('Verified MCP user identity is required.');
  const server=new McpServer({name:NAME,version:VERSION,title:'Fix Ad Agent',description:'Live Meta Ads reporting for the signed-in account owner.'});

  async function connections() {
    const rows=await listActiveMetaConnectionsWithTokens(userId);
    return rows.filter(row=>!row.token_expires_at||new Date(row.token_expires_at).getTime()>Date.now());
  }
  async function tokenForAccount(accountId?:string,connectionId?:string) {
    const rows=await connections();
    const candidates=connectionId?rows.filter(x=>x.id===connectionId):rows;
    if(connectionId&&!candidates.length) throw new Error('That Meta connection does not belong to this signed-in user or is inactive.');
    for(const connection of candidates) {
      const token=decryptToken(connection.encrypted_access_token);
      if(!accountId) return {token,connection};
      const accounts=await getAdAccounts(token);
      const account=accounts.find(x=>x.id===accountId||x.account_id===accountId);
      if(account) return {token,connection,account};
    }
    if(!rows.length) throw new Error('No Meta account is connected. Start OAuth from your MCP client and grant ads_read.');
    throw new Error('The requested ad account was not found in any Meta connection belonging to this user.');
  }
  async function report(args:{accountId:string;connectionId?:string;startDate?:string;endDate?:string},kind:'daily'|'weekly'|'monthly') {
    const dates=range(kind,args.startDate,args.endDate);
    const {token,connection,account}=await tokenForAccount(args.accountId,args.connectionId);
    const rows=await getInsights(token,args.accountId,dates.since,dates.until,'campaign');
    return {
      source:'Meta Marketing API',dataMode:'LIVE',account:{id:account?.id??args.accountId,name:account?.name??null,currency:account?.currency??null},
      connectionId:connection.id,period:dates,metrics:totals(rows),dailyCampaignRows:rows,
      note:'Metrics are returned by Meta for the selected account and date range. Currency is the ad account currency.',
    };
  }

  server.registerTool('test_connection',{description:'Check this authenticated user session and its Meta Ads connection.',inputSchema:{}},async()=>{
    const rows=await connections();
    return result({success:true,server:NAME,version:VERSION,dataMode:'LIVE_REPORTING',authenticated:true,metaConnections:rows.length,metaApiConnected:rows.length>0});
  });
  server.registerTool('get_agent_status',{description:'Show live reporting availability for the authenticated user.',inputSchema:{}},async()=>{
    const rows=await connections();
    return result({server:NAME,version:VERSION,status:'RUNNING',dataMode:'LIVE_REPORTING',authenticated:true,metaConnections:rows.length,liveReportingAvailable:rows.length>0,liveCampaignWrites:false,limitations:rows.length?['Reporting tools use live Meta Marketing API data. Campaign publishing and editing are not enabled yet.']:['No active Meta connection. Connect a Meta account with ads_read.']});
  });
  server.registerTool('get_ad_accounts',{description:'List real Meta ad accounts accessible through this user’s connected Meta profiles.',inputSchema:{connectionId:z.string().optional()}},async({connectionId})=>{
    try {
      const rows=await connections();
      const selected=connectionId?rows.filter(x=>x.id===connectionId):rows;
      if(!selected.length) return fail('No active Meta connection found for this user.');
      const output=[];
      for(const connection of selected) {
        const accounts=await getAdAccounts(decryptToken(connection.encrypted_access_token));
        for(const account of accounts) output.push({...account,connectionId:connection.id});
      }
      return result({source:'Meta Marketing API',dataMode:'LIVE',accounts:output});
    } catch(e) { return fail(e instanceof Error?e.message:'Unable to retrieve Meta ad accounts.'); }
  });
  server.registerTool('get_campaign_list',{description:'List real Meta campaigns for an ad account owned by the authenticated user.',inputSchema:{accountId:z.string(),connectionId:z.string().optional()}},async({accountId,connectionId})=>{
    try { const {token,connection,account}=await tokenForAccount(accountId,connectionId); return result({source:'Meta Marketing API',dataMode:'LIVE',account,connectionId:connection.id,campaigns:await getCampaigns(token,accountId)}); }
    catch(e) { return fail(e instanceof Error?e.message:'Unable to retrieve campaigns.'); }
  });
  const reportSchema={accountId:z.string(),connectionId:z.string().optional(),startDate:z.string().optional(),endDate:z.string().optional()};
  for(const [name,kind,description] of [
    ['get_daily_ads_report','daily','Get live Meta campaign insights for one day.'],
    ['get_weekly_ads_report','weekly','Get live Meta campaign insights for the current or selected week.'],
    ['get_monthly_ads_report','monthly','Get live Meta campaign insights for the current or selected month.'],
  ] as const) {
    server.registerTool(name,{description,inputSchema:reportSchema},async(args)=>{try{return result(await report(args,kind));}catch(e){return fail(e instanceof Error?e.message:'Meta report failed.');}});
  }
  server.registerTool('get_custom_ads_report',{description:'Get live Meta campaign insights for an explicit date range.',inputSchema:{accountId:z.string(),startDate:z.string(),endDate:z.string(),connectionId:z.string().optional()}},async(args)=>{
    try { return result(await report(args,'daily')); } catch(e) { return fail(e instanceof Error?e.message:'Meta report failed.'); }
  });
  for(const [name,level,description] of [
    ['get_campaign_performance','campaign','Compare live performance by campaign.'],
    ['get_adset_performance','adset','Compare live performance by ad set.'],
    ['get_ad_performance','ad','Compare live performance by ad.'],
  ] as const) {
    server.registerTool(name,{description,inputSchema:{...reportSchema}},async(args)=>{
      try {
        const dates=range('weekly',args.startDate,args.endDate);
        const {token,connection,account}=await tokenForAccount(args.accountId,args.connectionId);
        const rows=await getInsights(token,args.accountId,dates.since,dates.until,level);
        return result({source:'Meta Marketing API',dataMode:'LIVE',account,connectionId:connection.id,period:dates,level,metrics:totals(rows),breakdown:rows});
      } catch(e) { return fail(e instanceof Error?e.message:'Meta breakdown report failed.'); }
    });
  }
  server.registerTool('get_cost_metrics_report',{description:'Get live Meta spend, CPM, CPC, CTR, cost per message/lead/purchase and ROAS.',inputSchema:reportSchema},async(args)=>{
    try { const r=await report(args,'weekly'); return result({source:r.source,dataMode:r.dataMode,account:r.account,period:r.period,costMetrics:r.metrics}); }
    catch(e) { return fail(e instanceof Error?e.message:'Cost metrics report failed.'); }
  });
  for(const [name,breakdowns,description] of [
    ['get_audience_performance','age,gender','Get Meta performance broken down by age and gender.'],
    ['get_placement_performance','publisher_platform,platform_position','Get Meta performance broken down by publisher platform and placement.'],
  ] as const) {
    server.registerTool(name,{description,inputSchema:reportSchema},async(args)=>{
      try {
        const dates=range('weekly',args.startDate,args.endDate);
        const {token,connection,account}=await tokenForAccount(args.accountId,args.connectionId);
        const rows=await getInsights(token,args.accountId,dates.since,dates.until,'ad',breakdowns);
        return result({source:'Meta Marketing API',dataMode:'LIVE',account,connectionId:connection.id,period:dates,breakdowns,metrics:totals(rows),breakdown:rows});
      } catch(e) { return fail(e instanceof Error?e.message:'Meta audience/placement report failed.'); }
    });
  }
  server.registerTool('get_audit_log',{description:'Read this user’s persisted Fix Ad Agent audit history.',inputSchema:{limit:z.number().int().min(1).max(200).optional()}},async({limit})=>{
    try { return result({entries:await listAuditEntries(userId,limit??50)}); } catch(e) { return fail(e instanceof Error?e.message:'Unable to read audit log.'); }
  });
  server.registerTool('get_data_coverage',{description:'Explain the live data coverage available from Meta for the requested date range.',inputSchema:{accountId:z.string(),connectionId:z.string().optional(),startDate:z.string().optional(),endDate:z.string().optional()}},async(args)=>{
    try { const dates=range('weekly',args.startDate,args.endDate); const {token,connection,account}=await tokenForAccount(args.accountId,args.connectionId); const rows=await getInsights(token,args.accountId,dates.since,dates.until,'campaign'); return result({source:'Meta Marketing API',dataMode:'LIVE',account,connectionId:connection.id,period:dates,recordCount:rows.length,firstDate:rows.map(x=>String(x.date_start??'')).sort()[0]??null,lastDate:rows.map(x=>String(x.date_start??'')).sort().at(-1)??null}); }
    catch(e) { return fail(e instanceof Error?e.message:'Unable to inspect Meta data coverage.'); }
  });
  return server;
}
