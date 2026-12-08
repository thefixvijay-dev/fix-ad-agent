
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { z } from "zod";
import { mountMcpOAuth, authenticateMcpBearer, authenticatedUserId } from "./auth/mcp-oauth.js";
import { createLiveMcpServer } from "./live-server.js";
import { legalPage, privacyPolicy, termsOfService, dataDeletion } from "./legal-pages.js";

// ======================================================
// META ADS INTELLIGENCE AI AGENT
// Version 4.0.0
// Current mode: DEMO DATA ONLY
// ======================================================

const SERVER_NAME = "fix-ad-agent";
const VERSION = "4.0.0";
const DATA_MODE = "DEMO_DATA_ONLY";
const CURRENCY = "USD";
function createMcpServer() {
const server = new McpServer({
  name: SERVER_NAME,
  version: VERSION,
  title: "Fix Ad Agent",
  description: "AI-powered Meta Ads reporting and campaign management assistant.",
  icons: [
    {
      src: "https://raw.githubusercontent.com/thefixvijay-dev/fix-ad-agent/main/assets/fix-ad-agent-logo.png",
      mimeType: "image/png",
      sizes: ["any"],
    },
  ],
});

// ======================================================
// TYPES
// ======================================================

interface DailyRecord {
  date: string;
  accountId: string;
  campaignId: string;
  campaignName: string;
  adSetName: string;
  adName: string;
  audience: string;
  placement: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  messages: number;
  leads: number;
  purchases: number;
  purchaseValue: number;
}

interface Totals {
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  messages: number;
  leads: number;
  purchases: number;
  purchaseValue: number;
}

interface CampaignDraft {
  id: string;
  name: string;
  objective: string;
  dailyBudget: number;
  currency: string;
  status: "DRAFT" | "VALIDATED" | "APPROVED" | "REJECTED";
  createdAt: string;
  notes: string;
}

// ======================================================
// DEMO ACCOUNTS AND CAMPAIGNS
// ======================================================

const accounts = [
  {
    id: "act_demo_001",
    name: "Demo Real Estate Account",
    currency: CURRENCY,
    timezone: "Asia/Tbilisi",
  },
  {
    id: "act_demo_002",
    name: "Demo Products Account",
    currency: CURRENCY,
    timezone: "Asia/Tbilisi",
  },
];

const campaignDefinitions = [
  {
    id: "campaign_001",
    accountId: "act_demo_001",
    name: "Batumi Apartment Messages",
    objective: "OUTCOME_ENGAGEMENT",
  },
  {
    id: "campaign_002",
    accountId: "act_demo_001",
    name: "Sea View Apartment Leads",
    objective: "OUTCOME_LEADS",
  },
  {
    id: "campaign_003",
    accountId: "act_demo_002",
    name: "Online Product Sales",
    objective: "OUTCOME_SALES",
  },
];

// ======================================================
// DATE HELPERS
// ======================================================

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, amount: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + amount);
  return result;
}

function daysBetween(start: string, end: string): string[] {
  const result: string[] = [];
  let current = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);

  while (current <= last) {
    result.push(dateString(current));
    current = addDays(current, 1);
  }

  return result;
}

const todayString = dateString(new Date());

// ======================================================
// GENERATED DEMO DATA
// ======================================================

const records: DailyRecord[] = [];

for (let day = 0; day < 30; day++) {
  const date = dateString(addDays(new Date(`${todayString}T00:00:00.000Z`), -day));

  for (const campaign of campaignDefinitions) {
    const seed = day + Number(campaign.id.slice(-1));

    const spend = 15 + seed * 1.7;

    records.push({
      date,
      accountId: campaign.accountId,
      campaignId: campaign.id,
      campaignName: campaign.name,
      adSetName: `Ad Set ${campaign.id.slice(-1)}`,
      adName: `Creative ${campaign.id.slice(-1)}`,
      audience: seed % 2 === 0 ? "Russian Audience" : "Georgian Audience",
      placement: seed % 2 === 0 ? "Instagram" : "Facebook",
      spend: Number(spend.toFixed(2)),
      impressions: 1200 + seed * 110,
      reach: 900 + seed * 80,
      clicks: 35 + seed * 3,
      linkClicks: 20 + seed * 2,
      messages: 3 + (seed % 8),
      leads: 1 + (seed % 4),
      purchases: seed % 3,
      purchaseValue: (seed % 3) * 85,
    });
  }
}

// ======================================================
// DRAFTS AND AUDIT LOG
// ======================================================

const campaignDrafts: CampaignDraft[] = [];
const auditLog: Array<{
  time: string;
  action: string;
  details: unknown;
}> = [];

let draftCounter = 1;

function logAction(action: string, details: unknown): void {
  auditLog.push({
    time: new Date().toISOString(),
    action,
    details,
  });
}

// ======================================================
// VALIDATION AND FILTERING
// ======================================================

function validateDateRange(start: string, end: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    return "startDate must use YYYY-MM-DD format.";
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return "endDate must use YYYY-MM-DD format.";
  }

  if (Number.isNaN(Date.parse(`${start}T00:00:00Z`)) ||
      Number.isNaN(Date.parse(`${end}T00:00:00Z`))) {
    return "Invalid calendar date.";
  }

  if (start > end) {
    return "startDate cannot be later than endDate.";
  }

  return null;
}

function filterRecords(args: {
  startDate: string;
  endDate: string;
  accountId?: string;
  campaignId?: string;
}): DailyRecord[] {
  return records.filter((record) => {
    if (record.date < args.startDate || record.date > args.endDate) {
      return false;
    }

    if (args.accountId && record.accountId !== args.accountId) {
      return false;
    }

    if (args.campaignId && record.campaignId !== args.campaignId) {
      return false;
    }

    return true;
  });
}

// ======================================================
// METRICS
// ======================================================

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function summarize(data: DailyRecord[]) {
  const totals: Totals = data.reduce(
    (sum, row) => {
      sum.spend += row.spend;
      sum.impressions += row.impressions;
      sum.reach += row.reach;
      sum.clicks += row.clicks;
      sum.linkClicks += row.linkClicks;
      sum.messages += row.messages;
      sum.leads += row.leads;
      sum.purchases += row.purchases;
      sum.purchaseValue += row.purchaseValue;
      return sum;
    },
    {
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      linkClicks: 0,
      messages: 0,
      leads: 0,
      purchases: 0,
      purchaseValue: 0,
    },
  );

  return {
    spend: round(totals.spend),
    impressions: totals.impressions,
    reach: totals.reach,
    clicks: totals.clicks,
    linkClicks: totals.linkClicks,
    messages: totals.messages,
    leads: totals.leads,
    purchases: totals.purchases,
    purchaseValue: round(totals.purchaseValue),
    currency: CURRENCY,

    cpm: totals.impressions
      ? round((totals.spend / totals.impressions) * 1000)
      : null,

    cpcAll: totals.clicks
      ? round(totals.spend / totals.clicks)
      : null,

    cpcLink: totals.linkClicks
      ? round(totals.spend / totals.linkClicks)
      : null,

    ctrAll: totals.impressions
      ? round((totals.clicks / totals.impressions) * 100)
      : null,

    ctrLink: totals.impressions
      ? round((totals.linkClicks / totals.impressions) * 100)
      : null,

    costPerMessage: totals.messages
      ? round(totals.spend / totals.messages)
      : null,

    costPerLead: totals.leads
      ? round(totals.spend / totals.leads)
      : null,

    costPerPurchase: totals.purchases
      ? round(totals.spend / totals.purchases)
      : null,

    roas: totals.spend
      ? round(totals.purchaseValue / totals.spend)
      : null,

    dataRows: data.length,
    dataMode: DATA_MODE,
  };
}

function groupBy(
  data: DailyRecord[],
  getKey: (row: DailyRecord) => string,
) {
  const groups = new Map<string, DailyRecord[]>();

  for (const row of data) {
    const key = getKey(row);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  return Array.from(groups.entries()).map(([name, rows]) => ({
    name,
    ...summarize(rows),
  }));
}

// ======================================================
// DATE RANGE AND COMPARISON
// ======================================================

function getDateRange(
  startDate?: string,
  endDate?: string,
  period: "daily" | "weekly" | "monthly" = "weekly",
) {
  const end = endDate ?? todayString;

  if (startDate) {
    return { startDate, endDate: end };
  }

  const endObject = new Date(`${end}T00:00:00.000Z`);
  let start: Date;

  if (period === "daily") {
    start = endObject;
  } else if (period === "monthly") {
    start = new Date(Date.UTC(
      endObject.getUTCFullYear(),
      endObject.getUTCMonth(),
      1,
    ));
  } else {
    const day = endObject.getUTCDay();
    const offset = day === 0 ? 6 : day - 1;
    start = addDays(endObject, -offset);
  }

  return {
    startDate: dateString(start),
    endDate: end,
  };
}

function previousPeriod(start: string, end: string) {
  const startDate = new Date(`${start}T00:00:00.000Z`);
  const endDate = new Date(`${end}T00:00:00.000Z`);

  const length =
    Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1;

  const previousEnd = addDays(startDate, -1);
  const previousStart = addDays(previousEnd, -(length - 1));

  return {
    startDate: dateString(previousStart),
    endDate: dateString(previousEnd),
  };
}

function percentageChange(current: number, previous: number) {
  if (previous === 0) return null;
  return round(((current - previous) / previous) * 100);
}

function reportWithComparison(
  startDate: string,
  endDate: string,
  accountId?: string,
) {
  const current = summarize(filterRecords({
    startDate,
    endDate,
    accountId,
  }));

  const previousRange = previousPeriod(startDate, endDate);

  const previous = summarize(filterRecords({
    ...previousRange,
    accountId,
  }));

  return {
    period: { startDate, endDate },
    current,
    previousPeriod: previousRange,
    previous,
    changes: {
      spendPercent: percentageChange(current.spend, previous.spend),
      impressionsPercent: percentageChange(
        current.impressions,
        previous.impressions,
      ),
      clicksPercent: percentageChange(current.clicks, previous.clicks),
      messagesPercent: percentageChange(current.messages, previous.messages),
      leadsPercent: percentageChange(current.leads, previous.leads),
    },
    dataMode: DATA_MODE,
    note: "All figures are generated demo data, not Meta Ads account results.",
  };
}

// ======================================================
// SHARED REPORT SCHEMA
// ======================================================

const reportSchema = {
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  accountId: z.string().optional(),
};

// ======================================================
// TOOL 1: CONNECTION TEST
// ======================================================

server.registerTool(
  "test_connection",
  {
    description: "Test whether the Meta Ads MCP server is responding.",
    inputSchema: {},
  },
  async () => ({
    content: [{
      type: "text",
      text: JSON.stringify({
        success: true,
        server: SERVER_NAME,
        version: VERSION,
        status: "CONNECTED",
        dataMode: DATA_MODE,
        metaApiConnected: false,
      }),
    }],
  }),
);

// ======================================================
// TOOL 2: AGENT STATUS
// ======================================================

server.registerTool(
  "get_agent_status",
  {
    description: "Show agent status and current limitations.",
    inputSchema: {},
  },
  async () => ({
    content: [{
      type: "text",
      text: JSON.stringify({
        server: SERVER_NAME,
        version: VERSION,
        status: "RUNNING",
        dataMode: DATA_MODE,
        metaApiConnected: false,
        liveReportingAvailable: false,
        accounts: accounts.length,
        campaigns: campaignDefinitions.length,
        records: records.length,
        limitations: [
          "Demo data only.",
          "No Meta access token configured.",
          "Live campaign changes are blocked.",
        ],
      }),
    }],
  }),
);

// ======================================================
// TOOL 3: AD ACCOUNTS
// ======================================================

server.registerTool(
  "get_ad_accounts",
  {
    description: "List available demo ad accounts.",
    inputSchema: {},
  },
  async () => ({
    content: [{
      type: "text",
      text: JSON.stringify({
        accounts,
        dataMode: DATA_MODE,
      }),
    }],
  }),
);

// ======================================================
// TOOL 4: CAMPAIGN LIST
// ======================================================

server.registerTool(
  "get_campaign_list",
  {
    description: "List demo campaigns. Optionally filter by account ID.",
    inputSchema: {
      accountId: z.string().optional(),
    },
  },
  async ({ accountId }) => {
    const result = campaignDefinitions.filter(
      (campaign) => !accountId || campaign.accountId === accountId,
    );

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          campaigns: result,
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 5: DAILY REPORT
// ======================================================

server.registerTool(
  "get_daily_ads_report",
  {
    description: "Get a daily demo ads report.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "daily");
    const error = validateDateRange(range.startDate, range.endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          ...reportWithComparison(range.startDate, range.endDate, accountId),
          dailyBreakdown: groupBy(data, (row) => row.date),
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 6: WEEKLY REPORT
// ======================================================

server.registerTool(
  "get_weekly_ads_report",
  {
    description: "Get a weekly demo ads report with previous-period comparison.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const error = validateDateRange(range.startDate, range.endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify(
          reportWithComparison(range.startDate, range.endDate, accountId),
        ),
      }],
    };
  },
);

// ======================================================
// TOOL 7: MONTHLY REPORT
// ======================================================

server.registerTool(
  "get_monthly_ads_report",
  {
    description: "Get a monthly demo ads report.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "monthly");
    const error = validateDateRange(range.startDate, range.endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify(
          reportWithComparison(range.startDate, range.endDate, accountId),
        ),
      }],
    };
  },
);

// ======================================================
// TOOL 8: CUSTOM DATE REPORT
// ======================================================

server.registerTool(
  "get_custom_ads_report",
  {
    description: "Get a demo report for a custom date range.",
    inputSchema: {
      startDate: z.string(),
      endDate: z.string(),
      accountId: z.string().optional(),
    },
  },
  async ({ startDate, endDate, accountId }) => {
    const error = validateDateRange(startDate, endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify(
          reportWithComparison(startDate, endDate, accountId),
        ),
      }],
    };
  },
);

// ======================================================
// TOOL 9: CAMPAIGN PERFORMANCE
// ======================================================

server.registerTool(
  "get_campaign_performance",
  {
    description: "Compare demo performance by campaign.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const error = validateDateRange(range.startDate, range.endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          campaigns: groupBy(data, (row) => row.campaignName),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 10: AD SET PERFORMANCE
// ======================================================

server.registerTool(
  "get_adset_performance",
  {
    description: "Compare demo performance by ad set.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          adSets: groupBy(data, (row) => row.adSetName),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 11: AD PERFORMANCE
// ======================================================

server.registerTool(
  "get_ad_performance",
  {
    description: "Compare demo performance by individual ad.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          ads: groupBy(data, (row) => row.adName),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 12: COST METRICS
// ======================================================

server.registerTool(
  "get_cost_metrics_report",
  {
    description: "Get CPM, CPC, CTR, cost per message, lead, purchase and ROAS.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          metrics: summarize(data),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 13: AUDIENCE PERFORMANCE
// ======================================================

server.registerTool(
  "get_audience_performance",
  {
    description: "Compare demo performance by audience.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          audiences: groupBy(data, (row) => row.audience),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 14: PLACEMENT PERFORMANCE
// ======================================================

server.registerTool(
  "get_placement_performance",
  {
    description: "Compare demo performance by Facebook and Instagram placement.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          placements: groupBy(data, (row) => row.placement),
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 15: BUDGET PACING
// ======================================================

server.registerTool(
  "get_budget_pacing",
  {
    description: "Estimate demo spend against a supplied daily budget.",
    inputSchema: {
      dailyBudget: z.number().positive(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      accountId: z.string().optional(),
    },
  },
  async ({ dailyBudget, startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const error = validateDateRange(range.startDate, range.endDate);

    if (error) {
      return {
        content: [{ type: "text", text: error }],
        isError: true,
      };
    }

    const data = filterRecords({ ...range, accountId });
    const totals = summarize(data);
    const dayCount = Math.max(
      1,
      daysBetween(range.startDate, range.endDate).length,
    );

    const expected = dailyBudget * dayCount;
    const average = totals.spend / dayCount;

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          dailyBudget,
          expectedSpend: round(expected),
          actualDemoSpend: totals.spend,
          spendPercentOfExpected: expected
            ? round((totals.spend / expected) * 100)
            : null,
          averageDailySpend: round(average),
          projectedPeriodSpend: round(average * dayCount),
          currency: CURRENCY,
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 16: AD FATIGUE ANALYSIS
// ======================================================

server.registerTool(
  "get_ad_fatigue_analysis",
  {
    description: "Review demo frequency and performance signals for possible ad fatigue.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });
    const ads = groupBy(data, (row) => row.adName);

    const analysis = ads.map((ad) => {
      const frequency = ad.reach > 0
        ? round(ad.impressions / ad.reach)
        : null;

      return {
        ad: ad.name,
        frequency,
        ctr: ad.ctrAll,
        costPerMessage: ad.costPerMessage,
        status:
          frequency !== null && frequency >= 3.5
            ? "REVIEW_FREQUENCY_AND_CREATIVE"
            : "NO_CLEAR_DEMO_FATIGUE_SIGNAL",
      };
    });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          analysis,
          dataMode: DATA_MODE,
          note: "Frequency alone does not prove creative fatigue.",
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 17: OPTIMIZATION RECOMMENDATIONS
// ======================================================

server.registerTool(
  "get_optimization_recommendations",
  {
    description: "Generate cautious demo-based optimization observations.",
    inputSchema: reportSchema,
  },
  async ({ startDate, endDate, accountId }) => {
    const range = getDateRange(startDate, endDate, "weekly");
    const data = filterRecords({ ...range, accountId });
    const campaigns = groupBy(data, (row) => row.campaignName);

    const recommendations = campaigns.map((campaign) => ({
      campaign: campaign.name,
      spend: campaign.spend,
      messages: campaign.messages,
      costPerMessage: campaign.costPerMessage,
      observation: campaign.messages > 0
        ? "Compare cost per message with your business target."
        : "Review delivery, audience, creative and destination.",
      action: "REVIEW_ONLY_NO_AUTOMATIC_CHANGE",
    }));

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          period: range,
          recommendations,
          dataMode: DATA_MODE,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 18: CREATE CAMPAIGN DRAFT
// ======================================================

server.registerTool(
  "create_campaign_draft",
  {
    description: "Create a local campaign draft. Does not publish to Meta.",
    inputSchema: {
      name: z.string().min(3),
      objective: z.enum([
        "OUTCOME_AWARENESS",
        "OUTCOME_TRAFFIC",
        "OUTCOME_ENGAGEMENT",
        "OUTCOME_LEADS",
        "OUTCOME_SALES",
        "OUTCOME_APP_PROMOTION",
      ]),
      dailyBudget: z.number().positive(),
      notes: z.string().optional(),
    },
  },
  async ({ name, objective, dailyBudget, notes }) => {
    const draft: CampaignDraft = {
      id: `draft_${String(draftCounter++).padStart(4, "0")}`,
      name,
      objective,
      dailyBudget,
      currency: CURRENCY,
      status: "DRAFT",
      createdAt: new Date().toISOString(),
      notes: notes ?? "",
    };

    campaignDrafts.push(draft);
    logAction("CREATE_CAMPAIGN_DRAFT", { draftId: draft.id, name });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          message: "Local draft created. Nothing was published to Meta.",
          draft,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 19: VALIDATE CAMPAIGN DRAFT
// ======================================================

server.registerTool(
  "validate_campaign_draft",
  {
    description: "Validate a local campaign draft.",
    inputSchema: {
      draftId: z.string(),
    },
  },
  async ({ draftId }) => {
    const draft = campaignDrafts.find((item) => item.id === draftId);

    if (!draft) {
      return {
        content: [{ type: "text", text: `Draft not found: ${draftId}` }],
        isError: true,
      };
    }

    const issues: string[] = [];

    if (draft.name.trim().length < 3) {
      issues.push("Campaign name is too short.");
    }

    if (draft.dailyBudget <= 0) {
      issues.push("Daily budget must be greater than zero.");
    }

    if (issues.length === 0) {
      draft.status = "VALIDATED";
    }

    logAction("VALIDATE_CAMPAIGN_DRAFT", {
      draftId,
      valid: issues.length === 0,
    });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          draftId,
          valid: issues.length === 0,
          issues,
          status: draft.status,
          note: "Local validation only. Not validated by Meta.",
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 20: APPROVE CAMPAIGN DRAFT
// ======================================================

server.registerTool(
  "approve_campaign_draft",
  {
    description: "Approve a validated local draft. Does not publish to Meta.",
    inputSchema: {
      draftId: z.string(),
    },
  },
  async ({ draftId }) => {
    const draft = campaignDrafts.find((item) => item.id === draftId);

    if (!draft) {
      return {
        content: [{ type: "text", text: `Draft not found: ${draftId}` }],
        isError: true,
      };
    }

    if (draft.status !== "VALIDATED") {
      return {
        content: [{
          type: "text",
          text: "Draft must be validated before approval.",
        }],
        isError: true,
      };
    }

    draft.status = "APPROVED";
    logAction("APPROVE_CAMPAIGN_DRAFT", { draftId });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          message: "Draft approved locally. It has NOT been published to Meta.",
          draft,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 21: REJECT CAMPAIGN DRAFT
// ======================================================

server.registerTool(
  "reject_campaign_draft",
  {
    description: "Reject a local campaign draft.",
    inputSchema: {
      draftId: z.string(),
      reason: z.string().optional(),
    },
  },
  async ({ draftId, reason }) => {
    const draft = campaignDrafts.find((item) => item.id === draftId);

    if (!draft) {
      return {
        content: [{ type: "text", text: `Draft not found: ${draftId}` }],
        isError: true,
      };
    }

    draft.status = "REJECTED";
    logAction("REJECT_CAMPAIGN_DRAFT", {
      draftId,
      reason: reason ?? "",
    });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          message: "Local draft rejected.",
          draft,
          reason: reason ?? "",
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 22: LIST CAMPAIGN DRAFTS
// ======================================================

server.registerTool(
  "get_campaign_drafts",
  {
    description: "List local campaign drafts and their statuses.",
    inputSchema: {},
  },
  async () => ({
    content: [{
      type: "text",
      text: JSON.stringify({
        drafts: campaignDrafts,
      }),
    }],
  }),
);

// ======================================================
// TOOL 23: BLOCK LIVE CAMPAIGN ACTIONS
// ======================================================

server.registerTool(
  "request_live_campaign_action",
  {
    description: "Block live changes until Meta API is configured.",
    inputSchema: {
      action: z.enum([
        "PUBLISH",
        "PAUSE",
        "RESUME",
        "EDIT_BUDGET",
        "EDIT_CAMPAIGN",
      ]),
      campaignId: z.string(),
      reason: z.string().optional(),
    },
  },
  async ({ action, campaignId, reason }) => {
    logAction("BLOCKED_LIVE_ACTION", {
      action,
      campaignId,
      reason: reason ?? "",
    });

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          success: false,
          blocked: true,
          action,
          campaignId,
          reason: "Live Meta API is not connected. No change was made.",
          requiredBeforeLiveAction: [
            "Meta Developer app",
            "Approved permissions",
            "Valid access token",
            "Ad account access",
            "Explicit user approval",
          ],
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 24: AUDIT LOG
// ======================================================

server.registerTool(
  "get_audit_log",
  {
    description: "View local draft and blocked-action audit history.",
    inputSchema: {
      limit: z.number().int().positive().optional(),
    },
  },
  async ({ limit }) => {
    const count = Math.min(limit ?? 50, 200);

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          entries: auditLog.slice(-count).reverse(),
          totalEntries: auditLog.length,
        }),
      }],
    };
  },
);

// ======================================================
// TOOL 25: DATA COVERAGE
// ======================================================

server.registerTool(
  "get_data_coverage",
  {
    description: "Show the date range covered by the demo dataset.",
    inputSchema: {},
  },
  async () => {
    const dates = records.map((row) => row.date).sort();

    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          dataMode: DATA_MODE,
          firstDate: dates[0],
          lastDate: dates[dates.length - 1],
          recordCount: records.length,
          accounts: accounts.length,
          campaigns: campaignDefinitions.length,
          note: "Generated sample data. Not imported from Meta.",
        }),
      }],
    };
  },
);
return server;
}
// ======================================================

// ======================================================
// START MCP SERVER
// ======================================================

async function main() {
  const transportMode = process.env.MCP_TRANSPORT || "http";

  if (transportMode === "http") {
    const publicBaseUrl = new URL(process.env.PUBLIC_BASE_URL || "");
    if (publicBaseUrl.protocol !== "https:" || !publicBaseUrl.hostname) {
      throw new Error("PUBLIC_BASE_URL must be configured as an HTTPS origin before starting the HTTP server.");
    }

    const app = createMcpExpressApp({
      host: "0.0.0.0",
      allowedHosts: [publicBaseUrl.hostname],
    });

    // Render terminates TLS and forwards one trusted proxy hop.
    // This lets express-rate-limit safely identify the original client IP.
    app.set("trust proxy", 1);

    mountMcpOAuth(app);
    app.get("/privacy", (_req, res) => res.type("html").send(legalPage("Privacy Policy", privacyPolicy)));
    app.get("/terms", (_req, res) => res.type("html").send(legalPage("Terms of Service", termsOfService)));
    app.get("/data-deletion", (_req, res) => res.type("html").send(legalPage("Data Deletion Instructions", dataDeletion)));

    app.post("/mcp", authenticateMcpBearer, async (req, res) => {
      const server = createLiveMcpServer(authenticatedUserId(res));

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      try {
        await server.connect(transport);

        res.on("close", () => {
          void transport.close();
          void server.close();
        });

        await transport.handleRequest(req, res, req.body);
      } catch (error) {
        console.error("[HTTP MCP Error]", error);

        if (!res.headersSent) {
          res.status(500).json({
            error: "Internal MCP server error",
          });
        }

        void transport.close();
        void server.close();
      }
    });

    app.get("/mcp", (_req, res) => {
      res.status(405).send("Method Not Allowed");
    });

    app.delete("/mcp", (_req, res) => {
      res.status(405).send("Method Not Allowed");
    });

    const port = Number(process.env.PORT || 3000);

    app.listen(port, "0.0.0.0", () => {
      console.error(`${SERVER_NAME} HTTP server running on port ${port}`);
      console.error("MCP endpoint: /mcp");
      console.error("Data mode: LIVE_REPORTING (OAuth protected)");
    });

    return;
  }

  const server = createMcpServer();
  const transport = new StdioServerTransport();

  await server.connect(transport);

  console.error(`${SERVER_NAME} v${VERSION} is running.`);
  console.error(`Data mode: ${DATA_MODE}`);
  console.error("Registered 25 MCP tools.");
}

main().catch((error: unknown) => {
  console.error("[Meta Ads MCP Error]", error);
  process.exitCode = 1;
});
