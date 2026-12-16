#!/usr/bin/env node

/**
 * Split docs/api-docs/src/config/endpoints.ts into one file per API reference
 * category for the website (verifywise.ai/api-docs).
 *
 * Run: node scripts/split-api-endpoints.js [--strict]
 *
 * endpoints.ts is generated from Servers/swagger.yaml, one exported array per
 * swagger tag (Servers/scripts/generateEndpointsTs.ts). A category on the
 * website can take several of those arrays: the legacy routes and their /v1
 * counterparts, or small tags that belong with a bigger one.
 *
 * Every generated array must be listed in CATEGORIES below. When the API gains
 * a new swagger tag, add its variable to a category here (or add a category,
 * and the matching entry in the website's content/api-docs/config.ts).
 * Unlisted arrays are reported as "Unknown endpoint variable", listed arrays
 * that endpoints.ts no longer exports as "Stale endpoint variable". The
 * website's sync (scripts/sync-user-guide.sh) refuses to publish the API
 * reference while either is reported, so endpoints are never dropped
 * silently. --strict also exits non-zero, for use in CI.
 */

const fs = require('fs');
const path = require('path');

const SOURCE_FILE = path.join(__dirname, '../docs/api-docs/src/config/endpoints.ts');
const OUTPUT_DIR = path.join(__dirname, '../../website/verifywise/content/api-docs/endpoints');
const STRICT = process.argv.includes('--strict');

// Category id (file name, and the URL /api-docs/<id>) -> generated arrays, in
// the order their endpoints are listed. Grouped as on the website.
const CATEGORIES = {
  // Getting started
  authentication: ['authenticationEndpoints'],
  'llm-keys': ['llmKeyEndpoints', 'v1V1llmKeysEndpoints'],
  mcp: ['mcpEndpoints', 'mcpSigninEndpoints', 'v1V1oauthEndpoints', 'v1V1mcpCallsEndpoints'],

  // Core resources
  users: ['userEndpoints'],
  organizations: ['organizationEndpoints'],
  groups: ['v1V1groupsEndpoints'],
  projects: ['projectEndpoints', 'v1V1projectsEndpoints'],
  'use-cases': [
    'v1UseCaseTemplatesEndpoints',
    'v1V1organizationUseCaseTemplatesEndpoints',
    'v1UseCaseSettingsEndpoints',
    'v1V1useCaseLifecycleEndpoints',
    'v1V1lifecycleSettingsEndpoints',
  ],
  roles: ['roleEndpoints'],
  vendors: ['vendorEndpoints', 'vendorResearchEndpoints'],
  policies: ['policyEndpoints', 'v1PoliciesEndpoints', 'v1V1policyTemplatesEndpoints'],
  tasks: ['taskEndpoints', 'v1V1tasksEndpoints'],
  training: ['trainingEndpoints', 'v1V1trainingEndpoints'],
  'evidence-hub': ['evidenceHubEndpoints', 'evidenceAiEndpoints', 'v1V1frameworkEvidenceSuggestionsEndpoints'],
  files: ['fileEndpoints'],
  notes: ['noteEndpoints'],
  'share-links': ['shareLinkEndpoints'],
  datasets: ['datasetEndpoints'],
  'custom-fields': ['customFieldsEndpoints'],

  // Risk management
  'project-risks': ['projectRiskEndpoints', 'v1RiskImportEndpoints'],
  'vendor-risks': ['vendorRiskEndpoints', 'v1V1vendorRisksEndpoints', 'vendorRiskFindingsEndpoints'],
  'model-risks': ['modelRiskEndpoints', 'v1V1modelRisksEndpoints'],
  'model-risk-management': ['mrmEndpoints'],
  'quantitative-risks': ['quantitativeRiskEndpoints'],
  'risk-links': ['risklinksEndpoints'],
  'risk-benchmarks': ['riskBenchmarkEndpoints'],
  'risk-history': ['riskHistoryEndpoints'],

  // AI governance
  'model-inventory': ['modelInventoryEndpoints', 'v1V1modelInventoriesEndpoints'],
  'ai-apps': ['aiAppsEndpoints', 'v1V1aiAppsEndpoints', 'v1V1aiAppLifecycleEndpoints'],
  'ai-detection': ['aiDetectionEndpoints', 'v1V1aiDetectionEndpoints', 'v1V1aiDetectionRepositoriesEndpoints'],
  'ai-gateway': ['aiGatewayEndpoints', 'observabilityEndpoints'],
  'ai-trust-centre': ['aiTrustCentreEndpoints'],
  'ai-trust-index': ['aiTrustIndexEndpoints'],
  'ai-incidents': ['aiIncidentEndpoints'],
  'ai-advisor': ['aiAdvisorEndpoints'],
  'ai-approvals': [
    'aiApprovalsEndpoints',
    'aiApprovalRulesEndpoints',
    'aiConfirmationEndpoints',
    'aiContentEndpoints',
    'aiAuditEndpoints',
  ],
  'agent-discovery': ['agentDiscoveryEndpoints'],
  'shadow-ai': ['shadowAiEndpoints'],
  'llm-evals': ['llmEvalsEndpoints'],

  // Compliance
  'eu-ai-act': ['euAiActEndpoints', 'euAiActClassificationEndpoints'],
  'iso-27001': ['iso27001Endpoints'],
  'iso-42001': ['iso42001Endpoints'],
  'nist-ai-rmf': ['nistAiRmfEndpoints'],
  compliance: ['complianceEndpoints'],
  readiness: ['readinessEndpoints', 'v1V1readinessEndpoints'],
  frameworks: ['frameworkEndpoints', 'v1ExtensionsEndpoints', 'v1V1importedFrameworkAssessmentsEndpoints'],
  'governance-os': ['governanceOsEndpoints'],
  assessments: ['assessmentEndpoints'],
  'ce-marking': ['ceMarkingEndpoints'],
  fria: ['friaEndpoints'],
  'entity-graph': ['entityGraphEndpoints'],
  'approval-workflows': ['approvalWorkflowEndpoints'],

  // Utilities
  automation: ['automationEndpoints'],
  notifications: ['notificationEndpoints', 'v1V1changeNoticesEndpoints'],
  reporting: [
    'reportingEndpoints',
    'reportingrunsEndpoints',
    'reportingscheduledReportsEndpoints',
    'reportingtemplatesEndpoints',
    'v1V1reportRunsEndpoints',
    'v1V1reportTemplatesEndpoints',
    'v1V1scheduledReportsEndpoints',
  ],
  dashboard: ['dashboardEndpoints', 'v1V1dashboardEndpoints', 'v1V1homeEndpoints', 'deadlinesEndpoints'],
  search: ['searchEndpoints'],
  'post-market-monitoring': ['postMarketMonitoringEndpoints'],
  integrations: ['integrationEndpoints'],
  extensions: [
    'extensionEndpoints',
    'extensionsjiraIncidentsEndpoints',
    'v1V1copilotUsageEndpoints',
  ],
  webhooks: ['webhookEndpoints'],

  // Advanced
  settings: ['settingEndpoints'],
  sso: ['ssoConfigEndpoints'],
  'data-retention': ['dataRetentionEndpoints'],
  subscriptions: ['subscriptionEndpoints'],
  email: ['emailEndpoints'],
  invitations: ['invitationEndpoints'],
  'intake-forms': [
    'intakeFormEndpoints',
    'v1IntakeFormsEndpoints',
    'v1IntakeSubmissionsEndpoints',
    'v1V1intakeFormReviewTimeEndpoints',
  ],
  'super-admin': ['superAdminEndpoints'],
  system: ['systemEndpoints', 'telemetryEndpoints'],
  audit: ['auditEndpoints'],
  'change-history': ['changeHistoryEndpoints', 'v1ChangeHistoryEndpoints'],
  internal: ['internalEndpoints'],
  'demo-data': ['demoDataEndpoints'],
};

// Each variable may belong to one category only.
const owner = new Map();
for (const [category, vars] of Object.entries(CATEGORIES)) {
  for (const varName of vars) {
    if (owner.has(varName)) {
      console.error(`✗ ${varName} is listed under both ${owner.get(varName)} and ${category}`);
      process.exit(1);
    }
    owner.set(varName, category);
  }
}

// Read the generated arrays. Each one closes with "];" at the start of a line.
const content = fs.readFileSync(SOURCE_FILE, 'utf-8');
const arrays = new Map();
const endpointArrayRegex = /export const (\w+Endpoints): Endpoint\[\] = \[\n([\s\S]*?)\n\];/g;
let match;
while ((match = endpointArrayRegex.exec(content)) !== null) {
  arrays.set(match[1], match[2].replace(/,\s*$/, ''));
}

const unknown = [...arrays.keys()].filter((varName) => !owner.has(varName));
const stale = [...owner.keys()].filter((varName) => !arrays.has(varName));
unknown.forEach((varName) => console.log(`⚠ Unknown endpoint variable: ${varName}`));
stale.forEach((varName) => console.log(`⚠ Stale endpoint variable: ${varName} (not in endpoints.ts)`));

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

let written = 0;
let endpointCount = 0;
for (const [category, vars] of Object.entries(CATEGORIES)) {
  const bodies = vars.filter((varName) => arrays.has(varName)).map((varName) => arrays.get(varName));
  endpointCount += bodies.reduce((n, body) => n + (body.match(/^ {4}method: /gm) || []).length, 0);
  const outputContent = `import type { Endpoint } from '../types';

export const endpoints: Endpoint[] = [
${bodies.join(',\n')}
];
`;
  fs.writeFileSync(path.join(OUTPUT_DIR, `${category}.ts`), outputContent);
  written++;
}

const ids = Object.keys(CATEGORIES);
const ident = (id) => id.replace(/-/g, '');
const indexContent = `// Auto-generated by scripts/split-api-endpoints.js in the VerifyWise app repo
${ids.map((id) => `export { endpoints as ${ident(id)}Endpoints } from './${id}';`).join('\n')}

// Re-export for convenience
import type { Endpoint } from '../types';
${ids.map((id) => `import { endpoints as ${ident(id)} } from './${id}';`).join('\n')}

export const allEndpoints: Record<string, Endpoint[]> = {
${ids.map((id) => `  '${id}': ${ident(id)},`).join('\n')}
};

export const getEndpoints = (categoryId: string): Endpoint[] => {
  return allEndpoints[categoryId] || [];
};
`;
fs.writeFileSync(path.join(OUTPUT_DIR, 'index.ts'), indexContent);

console.log(`Split ${arrays.size} generated groups into ${written} categories (${endpointCount} endpoints).`);
if (unknown.length || stale.length) {
  console.log(`${unknown.length} unknown and ${stale.length} stale endpoint variables: update CATEGORIES in scripts/split-api-endpoints.js.`);
  if (STRICT) process.exit(1);
}
