import type { ArticleContent } from '../contentTypes';
import { welcomeContent } from './getting-started/welcome';
import { installingContent } from './getting-started/installing';
import { dashboardContent } from './getting-started/dashboard';
import { homeContent } from './getting-started/home';
import { quickStartContent } from './getting-started/quick-start';
import { useCasesContent } from './ai-governance/use-cases';
import { intakeFormsContent } from './ai-governance/intake-forms';
import { intakeFormFieldsContent } from './ai-governance/intake-form-fields';
import { intakeCalculatedValuesContent } from './ai-governance/intake-calculated-values';
import { intakeConditionalFieldsContent } from './ai-governance/intake-conditional-fields';
import { intakeReviewerAssignmentContent } from './ai-governance/intake-reviewer-assignment';
import { modelInventoryContent } from './ai-governance/model-inventory';
import { aiAppsContent } from './ai-governance/ai-apps';
import { modelLifecycleContent } from './ai-governance/model-lifecycle';
import { mrmContent } from './ai-governance/mrm';
import { taskManagementContent } from './ai-governance/task-management';
import { incidentManagementContent } from './ai-governance/incident-management';
import { evidenceCollectionContent } from './ai-governance/evidence-collection';
import { watchtowerContent } from './ai-governance/watchtower';
import { aiTrustCenterContent } from './ai-governance/ai-trust-center';
import { entityGraphContent } from './ai-governance/entity-graph';
import { riskAssessmentContent } from './risk-management/risk-assessment';
import { quantitativeRiskAssessmentContent } from './risk-management/quantitative-risk-assessment';
import { riskMitigationContent } from './risk-management/risk-mitigation';
import { vendorManagementContent } from './risk-management/vendor-management';
import { vendorRisksContent } from './risk-management/vendor-risks';
import { vendorRiskListContent } from './risk-management/vendor-risk-list';
import { vendorAssessmentsContent } from './risk-management/vendor-assessments';
import { vendorPortalContent } from './risk-management/vendor-portal';
import { euAiActContent } from './compliance/eu-ai-act';
import { iso42001Content } from './compliance/iso-42001';
import { iso27001Content } from './compliance/iso-27001';
import { nistAiRmfContent } from './compliance/nist-ai-rmf';
import { assessmentsContent } from './compliance/assessments';
import { addingFrameworksContent } from './compliance/adding-frameworks';
import { frameworkImportContent } from './compliance/framework-import';
import { friaContent } from './compliance/fria';
import { ceMarkingContent } from './compliance/ce-marking';
import { postMarketMonitoringContent } from './compliance/post-market-monitoring';
import { datasetsContent } from './ai-governance/datasets';
import { agentDiscoveryContent } from './ai-governance/agent-discovery';
import { projectOverviewContent } from './ai-governance/project-overview';
import { linkedModelsContent } from './ai-governance/linked-models';
import { approvalWorkflowsContent } from './ai-governance/approval-workflows';
import { shareLinksContent } from './ai-governance/share-links';
import { governanceOsContent } from './ai-governance/governance-os';
import { policyManagementContent } from './policies/policy-management';
import { policyVersioningContent } from './policies/policy-versioning';
import { policyApprovalContent } from './policies/policy-approval';
import { policyTemplatesContent } from './policies/policy-templates';
import { trainingTrackingContent } from './training/training-tracking';
import { dashboardAnalyticsContent } from './reporting/dashboard-analytics';
import { generatingReportsContent } from './reporting/generating-reports';
import { osfiE23ReportContent } from './reporting/osfi-e23-report';
import { organizationSettingsContent } from './settings/organization-settings';
import { userManagementContent } from './settings/user-management';
import { roleConfigurationContent } from './settings/role-configuration';
import { userGroupsContent } from './settings/user-groups';
import { notificationsContent } from './settings/notifications';
import { integrationOverviewContent } from './integrations/integration-overview';
import { slackIntegrationContent } from './integrations/slack-integration';
import { apiAccessContent } from './integrations/api-access';
import { automationsContent } from './integrations/automations';
import { extensionsContent } from './integrations/extensions';
import { superAdminContent } from './settings/super-admin';
import { singleSignOnContent } from './settings/single-sign-on';
import { llmEvalsOverviewContent } from './llm-evals/llm-evals-overview';
import { runningExperimentsContent } from './llm-evals/running-experiments';
import { managingDatasetsContent } from './llm-evals/managing-datasets';
import { configuringScorersContent } from './llm-evals/configuring-scorers';
import { biasAuditsContent } from './llm-evals/bias-audits';
import { modelsContent } from './llm-evals/models';
import { llmArenaContent } from './llm-evals/llm-arena';
import { ciCdIntegrationContent } from './llm-evals/ci-cd-integration';
import { playgroundContent as evalsPlaygroundContent } from './llm-evals/playground';
import { leaderboardContent } from './llm-evals/leaderboard';
import { reportsContent } from './llm-evals/reports';
import { configurationContent } from './llm-evals/configuration';
import { evalsSettingsContent } from './llm-evals/settings';
import { scanningContent } from './ai-detection/scanning';
import { riskScoringContent } from './ai-detection/risk-scoring';
import { repositoriesContent } from './ai-detection/repositories';
import { historyContent } from './ai-detection/history';
import { aiDetectionSettingsContent } from './ai-detection/settings';
import { insightsContent } from './shadow-ai/insights';
import { aiToolsContent } from './shadow-ai/ai-tools';
import { userActivityContent } from './shadow-ai/user-activity';
import { copilotUsageContent } from './shadow-ai/copilot-usage';
import { copilotSetupContent } from './shadow-ai/copilot-setup';
import { rulesContent } from './shadow-ai/rules';
import { settingsContent as shadowAiSettingsContent } from './shadow-ai/settings';
import { integrationGuideContent } from './shadow-ai/integration-guide';
import { gettingStartedContent as aiGatewayGettingStartedContent } from './ai-gateway/getting-started';
import { analyticsContent as aiGatewayAnalyticsContent } from './ai-gateway/analytics';
import { endpointsContent as aiGatewayEndpointsContent } from './ai-gateway/endpoints';
import { playgroundContent as aiGatewayPlaygroundContent } from './ai-gateway/playground';
import { guardrailsContent as aiGatewayGuardrailsContent } from './ai-gateway/guardrails';
import { aiGatewaySettingsContent } from './ai-gateway/settings';
import { virtualKeysContent as aiGatewayVirtualKeysContent } from './ai-gateway/virtual-keys';
import { logsContent as aiGatewayLogsContent } from './ai-gateway/logs';
import { lockedLogCopyContent as aiGatewayLockedLogCopyContent } from './ai-gateway/locked-log-copy';
import { siemExportContent as aiGatewaySiemExportContent } from './ai-gateway/siem-export';
// Prompts is hidden behind SHOW_AI_GATEWAY_PROMPTS in the app; its content is
// unregistered here while the feature is hidden (see userGuideConfig.ts).
// import { promptsContent as aiGatewayPromptsContent } from './ai-gateway/prompts';
import { aiGatewayModelsContent } from './ai-gateway/models';
import { mcpOverviewContent } from './ai-gateway/mcp-overview';
import { mcpServersContent } from './ai-gateway/mcp-servers';
import { mcpToolsContent } from './ai-gateway/mcp-tools';
import { mcpAgentKeysContent } from './ai-gateway/mcp-agent-keys';
import { mcpToolRolesContent } from './ai-gateway/mcp-tool-roles';
import { mcpAuditContent } from './ai-gateway/mcp-audit';
import { mcpRunsContent } from './ai-gateway/mcp-runs';
import { mcpApprovalsContent } from './ai-gateway/mcp-approvals';
import { mcpGuardrailsContent } from './ai-gateway/mcp-guardrails';
import { developersOverviewContent } from './developers/overview';
import { agentControlOverviewContent } from './developers/agent-control-overview';
import { connectYourAgentContent } from './developers/connect-your-agent';
import { connectAnyAgentContent } from './developers/connect-any-agent';
import { connectPythonAgentsContent } from './developers/connect-python-agents';
import { governingToolCallsContent } from './developers/governing-tool-calls';
import { agentControlApiContent } from './developers/agent-control-api';
import { platformRestApiContent } from './developers/platform-rest-api';
import { workingWithResourcesContent } from './developers/working-with-resources';
import { bulkImportDatasetsContent } from './developers/bulk-import-datasets';
import { automationsApiContent } from './developers/automations-api';
import { complianceAndReportsContent } from './developers/compliance-and-reports';
import { inboundIntegrationsContent } from './developers/inbound-integrations';
import { mrmMetricIngestionContent } from './developers/mrm-metric-ingestion';
import { aiTrustIndexDashboardContent } from './ai-trust-index/dashboard';
import { aiTrustIndexBrowseContent } from './ai-trust-index/browse';
import { aiTrustIndexTrackedContent } from './ai-trust-index/tracked';
import { aiTrustIndexSettingsContent } from './ai-trust-index/settings';

// Map of article IDs to their content
// Format: 'collectionId/articleId': ArticleContent
export const articleContentMap: Record<string, ArticleContent> = {
  // Getting Started
  'getting-started/welcome': welcomeContent,
  'getting-started/installing': installingContent,
  'getting-started/dashboard': dashboardContent,
  'getting-started/home': homeContent,
  'getting-started/quick-start': quickStartContent,
  // AI Governance
  'ai-governance/use-cases': useCasesContent,
  'ai-governance/intake-forms': intakeFormsContent,
  'ai-governance/intake-form-fields': intakeFormFieldsContent,
  'ai-governance/intake-calculated-values': intakeCalculatedValuesContent,
  'ai-governance/intake-conditional-fields': intakeConditionalFieldsContent,
  'ai-governance/intake-reviewer-assignment': intakeReviewerAssignmentContent,
  'ai-governance/model-inventory': modelInventoryContent,
  'ai-governance/ai-apps': aiAppsContent,
  'ai-governance/model-lifecycle': modelLifecycleContent,
  'ai-governance/mrm': mrmContent,
  'ai-governance/task-management': taskManagementContent,
  'ai-governance/incident-management': incidentManagementContent,
  'ai-governance/evidence-collection': evidenceCollectionContent,
  'ai-governance/watchtower': watchtowerContent,
  'ai-governance/ai-trust-center': aiTrustCenterContent,
  'ai-governance/entity-graph': entityGraphContent,
  'ai-governance/datasets': datasetsContent,
  'ai-governance/agent-discovery': agentDiscoveryContent,
  'ai-governance/project-overview': projectOverviewContent,
  'ai-governance/linked-models': linkedModelsContent,
  'ai-governance/approval-workflows': approvalWorkflowsContent,
  'ai-governance/share-links': shareLinksContent,
  'ai-governance/governance-os': governanceOsContent,
  // Risk Management
  'risk-management/risk-assessment': riskAssessmentContent,
  'risk-management/quantitative-risk-assessment': quantitativeRiskAssessmentContent,
  'risk-management/risk-mitigation': riskMitigationContent,
  'risk-management/vendor-management': vendorManagementContent,
  'risk-management/vendor-risks': vendorRisksContent,
  'risk-management/vendor-risk-list': vendorRiskListContent,
  'risk-management/vendor-assessments': vendorAssessmentsContent,
  'risk-management/vendor-portal': vendorPortalContent,
  // Compliance
  'compliance/eu-ai-act': euAiActContent,
  'compliance/iso-42001': iso42001Content,
  'compliance/iso-27001': iso27001Content,
  'compliance/nist-ai-rmf': nistAiRmfContent,
  'compliance/assessments': assessmentsContent,
  'compliance/adding-frameworks': addingFrameworksContent,
  'compliance/framework-import': frameworkImportContent,
  'compliance/fria': friaContent,
  'compliance/ce-marking': ceMarkingContent,
  'compliance/post-market-monitoring': postMarketMonitoringContent,
  // Policies
  'policies/policy-management': policyManagementContent,
  'policies/policy-versioning': policyVersioningContent,
  'policies/policy-approval': policyApprovalContent,
  'policies/policy-templates': policyTemplatesContent,
  // Training
  'training/training-tracking': trainingTrackingContent,
  // Reporting
  'reporting/dashboard-analytics': dashboardAnalyticsContent,
  'reporting/generating-reports': generatingReportsContent,
  'reporting/osfi-e23-report': osfiE23ReportContent,
  // Settings
  'settings/organization-settings': organizationSettingsContent,
  'settings/user-management': userManagementContent,
  'settings/role-configuration': roleConfigurationContent,
  'settings/user-groups': userGroupsContent,
  'settings/notifications': notificationsContent,
  'settings/super-admin': superAdminContent,
  'settings/single-sign-on': singleSignOnContent,
  // Integrations
  'integrations/integration-overview': integrationOverviewContent,
  'integrations/slack-integration': slackIntegrationContent,
  'integrations/api-access': apiAccessContent,
  'integrations/automations': automationsContent,
  'integrations/extensions': extensionsContent,
  // LLM Evals
  'llm-evals/llm-evals-overview': llmEvalsOverviewContent,
  'llm-evals/running-experiments': runningExperimentsContent,
  'llm-evals/managing-datasets': managingDatasetsContent,
  'llm-evals/configuring-scorers': configuringScorersContent,
  'llm-evals/bias-audits': biasAuditsContent,
  'llm-evals/models': modelsContent,
  'llm-evals/llm-arena': llmArenaContent,
  'llm-evals/ci-cd-integration': ciCdIntegrationContent,
  'llm-evals/playground': evalsPlaygroundContent,
  'llm-evals/leaderboard': leaderboardContent,
  'llm-evals/reports': reportsContent,
  'llm-evals/configuration': configurationContent,
  'llm-evals/settings': evalsSettingsContent,
  // AI Detection
  'ai-detection/scanning': scanningContent,
  'ai-detection/risk-scoring': riskScoringContent,
  'ai-detection/repositories': repositoriesContent,
  'ai-detection/history': historyContent,
  'ai-detection/settings': aiDetectionSettingsContent,
  // Shadow AI
  'shadow-ai/insights': insightsContent,
  'shadow-ai/ai-tools': aiToolsContent,
  'shadow-ai/user-activity': userActivityContent,
  'shadow-ai/copilot-usage': copilotUsageContent,
  'shadow-ai/copilot-setup': copilotSetupContent,
  'shadow-ai/rules': rulesContent,
  'shadow-ai/settings': shadowAiSettingsContent,
  'shadow-ai/integration-guide': integrationGuideContent,
  // AI Gateway
  'ai-gateway/getting-started': aiGatewayGettingStartedContent,
  'ai-gateway/analytics': aiGatewayAnalyticsContent,
  'ai-gateway/endpoints': aiGatewayEndpointsContent,
  'ai-gateway/playground': aiGatewayPlaygroundContent,
  'ai-gateway/guardrails': aiGatewayGuardrailsContent,
  'ai-gateway/settings': aiGatewaySettingsContent,
  'ai-gateway/virtual-keys': aiGatewayVirtualKeysContent,
  'ai-gateway/logs': aiGatewayLogsContent,
  'ai-gateway/locked-log-copy': aiGatewayLockedLogCopyContent,
  'ai-gateway/siem-export': aiGatewaySiemExportContent,
  // Prompts feature hidden from the UI.
  // 'ai-gateway/prompts': aiGatewayPromptsContent,
  'ai-gateway/models': aiGatewayModelsContent,
  // Agent Control
  'ai-gateway/mcp-overview': mcpOverviewContent,
  'ai-gateway/mcp-servers': mcpServersContent,
  'ai-gateway/mcp-tools': mcpToolsContent,
  'ai-gateway/mcp-agent-keys': mcpAgentKeysContent,
  'ai-gateway/mcp-tool-roles': mcpToolRolesContent,
  'ai-gateway/mcp-audit': mcpAuditContent,
  'ai-gateway/mcp-runs': mcpRunsContent,
  'ai-gateway/mcp-approvals': mcpApprovalsContent,
  'ai-gateway/mcp-guardrails': mcpGuardrailsContent,
  // Developers
  'developers/overview': developersOverviewContent,
  'developers/agent-control-overview': agentControlOverviewContent,
  'developers/connect-your-agent': connectYourAgentContent,
  'developers/connect-any-agent': connectAnyAgentContent,
  'developers/connect-python-agents': connectPythonAgentsContent,
  'developers/governing-tool-calls': governingToolCallsContent,
  'developers/agent-control-api': agentControlApiContent,
  'developers/platform-rest-api': platformRestApiContent,
  'developers/working-with-resources': workingWithResourcesContent,
  'developers/bulk-import-datasets': bulkImportDatasetsContent,
  'developers/automations-api': automationsApiContent,
  'developers/compliance-and-reports': complianceAndReportsContent,
  'developers/inbound-integrations': inboundIntegrationsContent,
  'developers/mrm-metric-ingestion': mrmMetricIngestionContent,
  // AI Trust Index
  'ai-trust-index/dashboard': aiTrustIndexDashboardContent,
  'ai-trust-index/browse': aiTrustIndexBrowseContent,
  'ai-trust-index/tracked': aiTrustIndexTrackedContent,
  'ai-trust-index/settings': aiTrustIndexSettingsContent,
};

// Helper to get article content
export const getArticleContent = (
  collectionId: string,
  articleId: string
): ArticleContent | undefined => {
  const key = `${collectionId}/${articleId}`;
  return articleContentMap[key];
};
