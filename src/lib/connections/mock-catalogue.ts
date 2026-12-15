/*
 * The mock backend's catalogue, in Composio's own shape (`GET
 * /api/v3.1/toolkits` items), most used first. Covers every auth kind,
 * the longest name and description Composio has, a logo on a foreign host
 * and none at all, and non-Latin names, so the catalogue page meets its
 * worst cases in development. Client-safe data.
 */

interface RawToolkit {
  slug: string;
  name: string;
  auth_schemes: string[];
  composio_managed_auth_schemes: string[];
  no_auth: boolean;
  meta: {
    description: string;
    logo: string | null;
    categories: { id: string; name: string }[];
    tools_count: number;
  };
}

function toolkit(
  slug: string,
  name: string,
  description: string,
  {
    schemes = ["OAUTH2"],
    managed = ["OAUTH2"],
    noAuth = false,
    category = "productivity",
    tools = 20,
    logo = `https://logos.composio.dev/api/${slug}`,
  }: {
    schemes?: string[];
    managed?: string[];
    noAuth?: boolean;
    category?: string;
    tools?: number;
    logo?: string | null;
  } = {},
): RawToolkit {
  return {
    slug,
    name,
    auth_schemes: schemes,
    composio_managed_auth_schemes: managed,
    no_auth: noAuth,
    meta: {
      description,
      logo,
      categories: [{ id: category, name: category }],
      tools_count: tools,
    },
  };
}

/** Auth schemes without a Composio-managed OAuth app. */
const unmanaged = (schemes: string[]) => ({ schemes, managed: [] });

const LONG_DESCRIPTION =
  "Enterprise resource planning for distributed manufacturing teams: purchase orders, bills of materials, multi-warehouse inventory with lot and serial tracking, quality inspections, supplier scorecards, demand forecasting, production scheduling across plants and shifts, landed-cost calculation, intercompany transfers, consolidated financial reporting in several currencies, and an audit trail for every document. Integrates with shipping carriers, e-commerce storefronts, payroll providers and tax engines; exposes webhooks for every state change and a reporting API for business intelligence tools. Role-based access control, single sign-on and per-site data residency are included on every plan, and sandboxes can be cloned from production for testing.";

export const MOCK_CATALOGUE: RawToolkit[] = [
  toolkit(
    "gmail",
    "Gmail",
    "Gmail is Google’s email service, featuring spam protection, search functions, and seamless integration with other G Suite apps for productivity",
    { schemes: ["OAUTH2", "S2S_OAUTH2"], category: "email", tools: 61 },
  ),
  toolkit(
    "googledocs",
    "Google Docs",
    "Google Docs is a cloud-based word processor with real-time collaboration, version history, and integration with other Google Workspace apps",
    { category: "document & file management", tools: 34 },
  ),
  toolkit(
    "googlecalendar",
    "Google Calendar",
    "Google Calendar is a time management tool providing scheduling features, event reminders, and integration with email and other apps for streamlined organization",
    { category: "scheduling", tools: 28 },
  ),
  toolkit(
    "googlesheets",
    "Google Sheets",
    "Google Sheets is a cloud-based spreadsheet tool enabling real-time collaboration, data analysis, and integration with other Google Workspace apps",
    { tools: 40 },
  ),
  toolkit(
    "github",
    "GitHub",
    "GitHub is a code hosting platform for version control and collaboration, offering Git-based repository management, issue tracking, and continuous integration features",
    { category: "developer tools", tools: 800 },
  ),
  toolkit(
    "slack",
    "Slack",
    "Slack is a channel-based messaging platform. With Slack, people can work together more effectively, connect all their software tools and services, and find the information they need to do their best work",
    { category: "communication", tools: 150 },
  ),
  toolkit(
    "notion",
    "Notion",
    "Notion centralizes notes, docs, wikis, and tasks in a unified workspace, letting teams build custom workflows for collaboration and knowledge management",
  ),
  toolkit(
    "hackernews",
    "Hacker News",
    "Hacker News is a social news website focusing on computer science and entrepreneurship",
    {
      schemes: ["NO_AUTH"],
      managed: [],
      noAuth: true,
      category: "news",
      tools: 6,
    },
  ),
  toolkit(
    "linear",
    "Linear",
    "Linear is a streamlined issue tracking and project planning tool for modern teams, featuring fast workflows, keyboard shortcuts, and GitHub integrations",
    { category: "project management" },
  ),
  toolkit(
    "airtable",
    "Airtable",
    "Airtable merges spreadsheet functionality with database power, enabling teams to organize projects, track tasks, and collaborate through customizable views",
    { schemes: ["OAUTH2", "API_KEY"] },
  ),
  toolkit(
    "apollo",
    "Apollo",
    "Apollo is a sales intelligence and engagement platform with a database of contacts and companies, prospecting sequences and enrichment",
    { ...unmanaged(["API_KEY"]), category: "sales" },
  ),
  toolkit(
    "canvas",
    "Canvas",
    "Canvas is a learning management system that supports online courses, assignments, grading, and collaboration for schools and universities",
    { ...unmanaged(["API_KEY"]), category: "education" },
  ),
  toolkit(
    "twilio",
    "Twilio",
    "Twilio is a cloud communications platform offering programmable SMS, voice and video APIs",
    { ...unmanaged(["BASIC"]), category: "communication" },
  ),
  toolkit(
    "_21risk_mcp",
    "21RISK MCP",
    "21RISK is a risk management platform for audits, inspections and compliance checklists, exposed through an MCP server",
    { ...unmanaged(["DCR_OAUTH"]), category: "compliance" },
  ),
  toolkit(
    "bearer_notes",
    "Bearer Notes",
    "A note-taking service that authenticates with a personal access token",
    { ...unmanaged(["BEARER_TOKEN"]) },
  ),
  toolkit(
    "weathermap",
    "OpenWeatherMap",
    "Current weather, forecasts and historical weather data for any location",
    {
      schemes: ["NO_AUTH"],
      managed: [],
      noAuth: true,
      category: "data",
      tools: 4,
    },
  ),
  toolkit(
    "commerce_layer",
    "Commerce Layer",
    "Commerce Layer is a headless commerce platform for global brands",
    { ...unmanaged(["S2S_OAUTH2"]), category: "e-commerce" },
  ),
  toolkit(
    "salesforce_custom",
    "Salesforce (own app)",
    "Customer relationship management that needs an OAuth app registered by the operator",
    { ...unmanaged(["OAUTH2"]), category: "crm" },
  ),
  toolkit(
    "erp_suite",
    "Northwind Distributed Manufacturing Resource Planning Suite",
    LONG_DESCRIPTION,
    { ...unmanaged(["API_KEY", "OAUTH2"]), category: "erp", tools: 312 },
  ),
  toolkit(
    "balancos_mcp",
    "Balanços.AI MCP",
    "Análise de balanços e demonstrações financeiras de empresas brasileiras",
    { ...unmanaged(["DCR_OAUTH"]), category: "finance" },
  ),
  toolkit(
    "chatwork",
    "チャットワーク",
    "ビジネスチャットツール。タスク管理、ファイル共有、ビデオ通話をひとつに。",
    { ...unmanaged(["API_KEY"]), category: "communication" },
  ),
  toolkit(
    "foreign_logo",
    "Foreign Logo",
    "A toolkit whose logo lives on a third-party host, which the app never loads",
    { ...unmanaged(["API_KEY"]), logo: "https://cdn.example.com/logo.png" },
  ),
  toolkit("no_logo", "No Logo", "A toolkit without a logo at all", {
    ...unmanaged(["API_KEY"]),
    logo: null,
  }),
  toolkit(
    "outlook",
    "Outlook",
    "Outlook is Microsoft’s email and calendaring platform integrating contacts, tasks, and scheduling",
    { category: "email" },
  ),
  toolkit(
    "hubspot",
    "HubSpot",
    "HubSpot is an inbound marketing, sales, and customer service platform with CRM, email automation and analytics",
    { category: "crm" },
  ),
  toolkit(
    "jira",
    "Jira",
    "Jira is a tool for bug tracking, issue tracking, and agile project management",
    { category: "project management" },
  ),
  toolkit(
    "figma",
    "Figma",
    "Figma is a collaborative interface design tool for teams",
    { category: "design" },
  ),
  toolkit(
    "stripe",
    "Stripe",
    "Stripe offers online payment infrastructure, fraud prevention, and APIs enabling businesses to accept and manage payments globally",
    { ...unmanaged(["API_KEY"]), category: "payments" },
  ),
  toolkit(
    "googledrive",
    "Google Drive",
    "Google Drive is a cloud storage solution for uploading, sharing, and collaborating on files",
    { category: "document & file management" },
  ),
  toolkit(
    "trello",
    "Trello",
    "A web-based, kanban-style, list-making application for organizing projects",
    { category: "project management" },
  ),
];
