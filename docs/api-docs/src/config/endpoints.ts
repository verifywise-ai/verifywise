// Auto-generated from swagger.yaml for version 2.0.0
// DO NOT EDIT MANUALLY — run: cd Servers && npx ts-node scripts/generateEndpointsTs.ts
// This file contains all API endpoint definitions

export interface Parameter {
  name: string;
  in: 'path' | 'query' | 'header';
  type: string;
  required: boolean;
  description: string;
}

export interface Response {
  status: number;
  description: string;
}

export interface Endpoint {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  summary: string;
  description?: string;
  requiresAuth: boolean;
  parameters?: Parameter[];
  requestBody?: Record<string, string>;
  responses: Response[];
  tag: string;
}

// Agent Discovery endpoints
export const agentDiscoveryEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/agent-primitives',
    summary: "Get All Agent Primitives",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'POST',
    path: '/agent-primitives',
    summary: "Create Agent Primitive",
    description: "Adds a manual agent. Owners: send owner_ids, the user ids of the owners, primary first. The legacy owner_id is still accepted. Sent alone, a user id makes that user the only owner, and any other text is stored as is as a free-text owner (owner_ids stays empty). Sent with owner_ids, owner_id must be a user id; it becomes the primary owner and is moved to the front. An agent can have at most 50 owners. Requires role: Admin",
    requiresAuth: true,
    requestBody: {
      "display_name": "string (required)",
      "primitive_type": "string (required)",
      "owner_ids": "array (optional)",
      "owner_id": "string (optional, nullable)",
      "permissions": "array (optional)",
      "permission_categories": "array (optional)",
      "metadata": "object (optional)",
    },
    responses: [
      { status: 201, description: "Created successfully. The agent includes owner_ids." },
      { status: 400, description: "Missing display_name or primitive_type, an invalid owner id, an owner who is not a user of your organization, owner_id that is not a user id when sent with owner_ids, a text owner_id longer than 255 characters, or more than 50 owners" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'GET',
    path: '/agent-primitives/stats',
    summary: "Get Agent Stats",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'GET',
    path: '/agent-primitives/sync/logs',
    summary: "Get Sync Logs",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'GET',
    path: '/agent-primitives/sync/status',
    summary: "Get Sync Status",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'GET',
    path: '/agent-primitives/{id}',
    summary: "Get Agent Primitive By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}',
    summary: "Update Agent Primitive",
    description: "Edits a manual agent. Owners change only when owner_ids or owner_id is sent, so an edit of other fields leaves them as they are. owner_ids replaces the full owner set, primary first. owner_id sent alone (legacy): a user id becomes the primary owner, replacing the previous primary and keeping the other owners; null or an empty string removes only the primary owner, and the next owner becomes primary (or none is left); any other text replaces all owners with that one free-text owner. Sent with owner_ids, owner_id must be a user id; it becomes the primary owner and is moved to the front. An agent can have at most 50 owners. Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "display_name": "string (optional)",
      "primitive_type": "string (optional)",
      "owner_ids": "array (optional)",
      "owner_id": "string (optional, nullable)",
      "metadata": "object (optional)",
    },
    responses: [
      { status: 200, description: "Success. The agent includes owner_ids." },
      { status: 400, description: "No fields to update, an invalid owner id, a newly added owner who is not a user of your organization, owner_id that is not a user id when sent with owner_ids, a text owner_id longer than 255 characters, or more than 50 owners" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Only manually-added agents can be edited" },
      { status: 404, description: "Agent primitive not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'DELETE',
    path: '/agent-primitives/{id}',
    summary: "Delete Agent Primitive By Id",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'POST',
    path: '/agent-primitives/sync',
    summary: "Trigger Sync",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}/review',
    summary: "Review Agent Primitive",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}/link-model',
    summary: "Link Model To Agent",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}/unlink-model',
    summary: "Unlink Model From Agent",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}/link-use-case',
    summary: "Link Use Case To Agent",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'PATCH',
    path: '/agent-primitives/{id}/unlink-use-case',
    summary: "Unlink Use Case From Agent",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
  {
    method: 'GET',
    path: '/agent-primitives/{id}/audit-logs',
    summary: "Get Agent Audit Logs",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Agent Discovery",
  },
];

// AI Advisor endpoints
export const aiAdvisorEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/advisor',
    summary: "Run Advisor",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'POST',
    path: '/advisor/stream',
    summary: "Stream Advisor",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'POST',
    path: '/advisor/chat',
    summary: "Stream Advisor V2",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'GET',
    path: '/advisor/conversations/{domain}',
    summary: "List conversations for a domain",
    description: "Returns all conversations the current user has in the given advisor domain, most recent first. Lightweight summaries only — no message bodies.",
    requiresAuth: true,
    parameters: [
      { name: 'domain', in: 'path', type: 'string', required: true, description: "The domain" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'POST',
    path: '/advisor/conversations/{domain}',
    summary: "Create a new empty conversation",
    description: "Creates a fresh empty conversation in the given domain. Title is derived automatically when the first user message is saved.",
    requiresAuth: true,
    parameters: [
      { name: 'domain', in: 'path', type: 'string', required: true, description: "The domain" },
    ],
    responses: [
      { status: 201, description: "Conversation created" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'GET',
    path: '/advisor/conversations/{domain}/{id}',
    summary: "Get a single conversation",
    description: "Returns the full conversation including its messages array.",
    requiresAuth: true,
    parameters: [
      { name: 'domain', in: 'path', type: 'string', required: true, description: "The domain" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Conversation not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'PUT',
    path: '/advisor/conversations/{domain}/{id}',
    summary: "Update conversation messages",
    description: "Replaces the messages array of an existing conversation. Bumps last_message_at and auto-derives the title on first save.",
    requiresAuth: true,
    parameters: [
      { name: 'domain', in: 'path', type: 'string', required: true, description: "The domain" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "messages": "array (optional)",
    },
    responses: [
      { status: 200, description: "Updated successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Conversation not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'DELETE',
    path: '/advisor/conversations/{domain}/{id}',
    summary: "Delete a conversation",
    requiresAuth: true,
    parameters: [
      { name: 'domain', in: 'path', type: 'string', required: true, description: "The domain" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 204, description: "Deleted" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Conversation not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'GET',
    path: '/advisor/memory',
    summary: "Get Memory Summary",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'DELETE',
    path: '/advisor/memory',
    summary: "Delete My Memory",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'GET',
    path: '/advisor/memory/admin/agent/{agentName}',
    summary: "Admin List Agent Messages",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
  {
    method: 'DELETE',
    path: '/advisor/memory/admin/agent/{agentName}',
    summary: "Admin Clear Agent Memory",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Advisor",
  },
];

// AI Approval Rules endpoints
export const aiApprovalRulesEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/ai-approval-rules/test',
    summary: "Test Rule Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approval Rules",
  },
  {
    method: 'GET',
    path: '/ai-approval-rules',
    summary: "List Rules Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approval Rules",
  },
  {
    method: 'POST',
    path: '/ai-approval-rules',
    summary: "Create Rule Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approval Rules",
  },
  {
    method: 'PUT',
    path: '/ai-approval-rules/{id}',
    summary: "Update Rule Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approval Rules",
  },
  {
    method: 'DELETE',
    path: '/ai-approval-rules/{id}',
    summary: "Delete Rule Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approval Rules",
  },
];

// AI Approvals endpoints
export const aiApprovalsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-approvals/stats',
    summary: "Get Approval Stats Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approvals",
  },
  {
    method: 'GET',
    path: '/ai-approvals',
    summary: "List Approvals Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approvals",
  },
  {
    method: 'GET',
    path: '/ai-approvals/{id}',
    summary: "Get Approval Detail Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approvals",
  },
  {
    method: 'POST',
    path: '/ai-approvals/{id}/approve',
    summary: "Approve Approval Ctrl",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approvals",
  },
  {
    method: 'POST',
    path: '/ai-approvals/{id}/reject',
    summary: "Reject Approval Ctrl",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Approvals",
  },
];

// AI Apps endpoints
export const aiAppsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-apps',
    summary: "Get All Ai Apps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'POST',
    path: '/ai-apps',
    summary: "Create Ai App",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'GET',
    path: '/ai-apps/policy-suggestions',
    summary: "Get Policy Suggestions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'GET',
    path: '/ai-apps/{id}',
    summary: "Get Ai App By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'PATCH',
    path: '/ai-apps/{id}',
    summary: "Update Ai App By Id",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'DELETE',
    path: '/ai-apps/{id}',
    summary: "Delete Ai App By Id",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'POST',
    path: '/ai-apps/{id}/models',
    summary: "Link Models To Ai App",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'POST',
    path: '/ai-apps/{id}/policies',
    summary: "Set Policies For Ai App",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'POST',
    path: '/ai-apps/{id}/data-exposure',
    summary: "Set Data Exposure For Ai App",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'POST',
    path: '/ai-apps/from-shadow-ai/{shadowAiToolId}',
    summary: "Promote From Shadow Ai",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
  {
    method: 'PATCH',
    path: '/ai-apps/{id}/status',
    summary: "Update Ai App Status",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Apps",
  },
];

// AI Audit endpoints
export const aiAuditEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-audit/analytics',
    summary: "Get Analytics",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Audit",
  },
  {
    method: 'GET',
    path: '/ai-audit/export',
    summary: "Export Audit Log",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Audit",
  },
  {
    method: 'GET',
    path: '/ai-audit/log/{actionId}',
    summary: "Get Action Audit Trail",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Audit",
  },
  {
    method: 'GET',
    path: '/ai-audit/log',
    summary: "Get Audit Log",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Audit",
  },
];

// AI Confirmation endpoints
export const aiConfirmationEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/ai-confirmation/approve/{id}',
    summary: "Approve Confirmation",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Confirmation",
  },
  {
    method: 'POST',
    path: '/ai-confirmation/reject/{id}',
    summary: "Reject Confirmation",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Confirmation",
  },
  {
    method: 'GET',
    path: '/ai-confirmation/pending',
    summary: "Get Pending Confirmations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Confirmation",
  },
];

// AI Content endpoints
export const aiContentEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-content/stats',
    summary: "Get Stats",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Content",
  },
  {
    method: 'GET',
    path: '/ai-content/unreviewed',
    summary: "Get Unreviewed",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Content",
  },
  {
    method: 'GET',
    path: '/ai-content/{entityType}/{entityId}',
    summary: "Get Badges",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Content",
  },
  {
    method: 'PATCH',
    path: '/ai-content/{id}/review',
    summary: "Review Content",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Content",
  },
];

// AI Detection endpoints
export const aiDetectionEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-detection/scans',
    summary: "Get Scans Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/scans',
    summary: "Start Scan Controller",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/active',
    summary: "Get Active Scan Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}',
    summary: "Get Scan Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'DELETE',
    path: '/ai-detection/scans/{scanId}',
    summary: "Delete Scan Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/status',
    summary: "Get Scan Status Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/findings',
    summary: "Get Scan Findings Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/security-findings',
    summary: "Get Security Findings Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/security-summary',
    summary: "Get Security Summary Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/scans/{scanId}/cancel',
    summary: "Cancel Scan Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'PATCH',
    path: '/ai-detection/scans/{scanId}/findings/{findingId}/governance',
    summary: "Update Governance Status Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
      { name: 'findingId', in: 'path', type: 'integer', required: true, description: "The findingId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/governance-summary',
    summary: "Get Governance Summary Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/stats',
    summary: "Get A I Detection Stats Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/export/ai-bom',
    summary: "Export A I B O M Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/dependency-graph',
    summary: "Get Dependency Graph Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/compliance',
    summary: "Get Compliance Mapping Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/scans/{scanId}/risk-score',
    summary: "Get Risk Score Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/scans/{scanId}/risk-score/recalculate',
    summary: "Recalculate Risk Score Controller",
    requiresAuth: true,
    parameters: [
      { name: 'scanId', in: 'path', type: 'integer', required: true, description: "The scanId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/risk-scoring/config',
    summary: "Get Risk Scoring Config Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'PATCH',
    path: '/ai-detection/risk-scoring/config',
    summary: "Update Risk Scoring Config Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/suppressions',
    summary: "List Suppressions Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/suppressions',
    summary: "Create Suppression Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'DELETE',
    path: '/ai-detection/suppressions/{id}',
    summary: "Delete Suppression Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/repositories',
    summary: "List Repositories",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/repositories',
    summary: "Create Repository",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/repositories/{id}',
    summary: "Get Repository",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'PATCH',
    path: '/ai-detection/repositories/{id}',
    summary: "Update Repository",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'DELETE',
    path: '/ai-detection/repositories/{id}',
    summary: "Delete Repository",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/repositories/{id}/scan',
    summary: "Trigger Repository Scan",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'POST',
    path: '/ai-detection/repositories/{id}/webhook-secret',
    summary: "Generate Webhook Secret Controller",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
  {
    method: 'GET',
    path: '/ai-detection/repositories/{id}/scans',
    summary: "Get Repository Scans",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Detection",
  },
];

// AI Gateway endpoints
export const aiGatewayEndpoints: Endpoint[] = [
  {
    method: 'PUT',
    path: '/ai-gateway/guardrails/settings',
    summary: "Update Guardrail Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Gateway",
  },
];

// Incidents endpoints
export const aiIncidentEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-incident-managements',
    summary: "Get All Incidents",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
  {
    method: 'POST',
    path: '/ai-incident-managements',
    summary: "Create New Incident",
    description: "Needs incident.create. Required: ai_project, type, severity, occurred_date, date_detected, reporter (or reporter_id) and description (5 to 32,767 characters). status defaults to Open and approval_status to Pending when omitted. type, severity, status and approval_status must be one of their listed values; ai_project, reporter and model_system_version are at most 255 characters; dates are YYYY-MM-DD (or an ISO date-time), not later than today in UTC+14 (the furthest-ahead time zone, so today anywhere is accepted), and date_detected is on or after occurred_date. categories_of_harm is optional: a list (or a comma-separated string) of Health, Safety, Rights, Property, Environment. The reporter is required: a reporter_id (a user of your organization; the server writes their full name into reporter) or a non-empty reporter text. Dates are stored and returned as YYYY-MM-DD. approved_by, approved_by_id and approval_date are set by the server and ignored in the request. A caller without incident.approve always gets approval_status Pending with no approval_notes. A caller with incident.approve may send Approved or Rejected; the server then records the caller's name as approved_by, their id as approved_by_id and today (UTC) as approval_date.",
    requiresAuth: true,
    requestBody: {
      "ai_project": "string (required)",
      "type": "Malfunction | Unexpected behavior | Model drift | Misuse | Data corruption | Security breach | Performance degradation (required)",
      "severity": "Minor | Serious | Very serious (required)",
      "status": "Open | Investigating | Mitigated | Closed | Suspended | Emergency action (optional)",
      "approval_status": "Pending | Approved | Rejected | Not required (optional)",
      "occurred_date": "string (required)",
      "date_detected": "string (required)",
      "reporter": "string (optional)",
      "reporter_id": "integer (optional)",
      "model_system_version": "string (optional)",
      "description": "string (required)",
      "categories_of_harm": "array (optional)",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Validation failed: errors lists each field ({ field, message, code })" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role does not hold incident.create" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
  {
    method: 'GET',
    path: '/ai-incident-managements/{id}',
    summary: "Get Incident By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid incident ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Incident not found (missing or in another organization)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
  {
    method: 'PATCH',
    path: '/ai-incident-managements/{id}',
    summary: "Update Incident By Id",
    description: "Needs incident.edit or incident.approve, then per field: changing approval_status or approval_notes needs incident.approve, changing any other field (archived included) needs incident.edit. A field sent with its stored value is not a change. An archived incident takes only { \"archived\": false } (restore); any other change answers 409 (\"Restore this incident before editing it.\") and nothing is written. approved_by, approved_by_id and approval_date are set by the server and ignored in the request: when approval_status changes to Approved or Rejected, approved_by is the caller's name, approved_by_id their id and approval_date today (UTC, YYYY-MM-DD); when it changes to Pending or Not required, all three are cleared. A changed reporter_id must be a user of your organization (400 INVALID_REFERENCE otherwise) and sets reporter to their full name; a changed reporter text without reporter_id clears reporter_id. Changed fields follow the create rules (enums, lengths, dates; harm categories an update adds must be listed values, stored ones outside the list may stay); a required field cannot be set to null or an empty string, and the dates the incident ends up with must keep date_detected on or after occurred_date. Fields left out are not changed.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Validation failed" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role holds neither incident.edit nor incident.approve, or the request changes a field that needs the key it lacks (\"Your role does not allow editing this incident's details.\" / \"Your role does not allow approving or rejecting incidents.\"). Nothing is written." },
      { status: 404, description: "Incident not found" },
      { status: 409, description: "The incident changed since expected_updated_at, or the incident is archived and the request changes more than archived (code INCIDENT_ARCHIVED)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
  {
    method: 'DELETE',
    path: '/ai-incident-managements/{id}',
    summary: "Delete Incident By Id",
    description: "Permanently deletes the incident. A deletion entry is recorded in its change history, and the incident_deleted automation is sent after the delete commits.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role does not hold incident.delete" },
      { status: 404, description: "Incident not found in the organization. Nothing is deleted and no automation is sent." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
  {
    method: 'PATCH',
    path: '/ai-incident-managements/{id}/archive',
    summary: "Archive Incident By Id",
    description: "Archives the incident through the incident update path: the row is locked, the change is recorded in change history (\"Archived\") and the incident_updated automation is sent after commit. Archiving an archived incident changes nothing. The request body is ignored. To restore, send { \"archived\": false } to PATCH /ai-incident-managements/{id}.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "The incident after the change" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role does not hold incident.edit" },
      { status: 404, description: "Incident not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Incidents",
  },
];

// AI Trust Centre endpoints
export const aiTrustCentreEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/aiTrustCentre/overview',
    summary: "Get A I Trust Centre Overview",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'PUT',
    path: '/aiTrustCentre/overview',
    summary: "Update A I Trust Overview",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'GET',
    path: '/aiTrustCentre/resources',
    summary: "Get A I Trust Centre Resources",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'POST',
    path: '/aiTrustCentre/resources',
    summary: "Create A I Trust Resource",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'GET',
    path: '/aiTrustCentre/subprocessors',
    summary: "Get A I Trust Centre Subprocessors",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'POST',
    path: '/aiTrustCentre/subprocessors',
    summary: "Create A I Trust Subprocessor",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'GET',
    path: '/aiTrustCentre/{hash}',
    summary: "Get A I Trust Centre Public Page",
    requiresAuth: false,
    parameters: [
      { name: 'hash', in: 'path', type: 'string', required: true, description: "The hash" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'GET',
    path: '/aiTrustCentre/{hash}/logo',
    summary: "Get Company Logo",
    requiresAuth: false,
    parameters: [
      { name: 'hash', in: 'path', type: 'string', required: true, description: "The hash" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'GET',
    path: '/aiTrustCentre/{hash}/resources/{id}',
    summary: "Get A I Trust Centre Public Resource",
    requiresAuth: false,
    parameters: [
      { name: 'hash', in: 'path', type: 'string', required: true, description: "The hash" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'POST',
    path: '/aiTrustCentre/logo',
    summary: "Upload company logo",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'DELETE',
    path: '/aiTrustCentre/logo',
    summary: "Delete Company Logo",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'PUT',
    path: '/aiTrustCentre/resources/{id}',
    summary: "Update A I Trust Resource",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'DELETE',
    path: '/aiTrustCentre/resources/{id}',
    summary: "Delete A I Trust Resource",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'PUT',
    path: '/aiTrustCentre/subprocessors/{id}',
    summary: "Update A I Trust Subprocessor",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
  {
    method: 'DELETE',
    path: '/aiTrustCentre/subprocessors/{id}',
    summary: "Delete A I Trust Subprocessor",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "AI Trust Centre",
  },
];

// Ai Trust Index endpoints
export const aiTrustIndexEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ai-trust-index/apps',
    summary: "Get Apps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'GET',
    path: '/ai-trust-index/apps/{slug}',
    summary: "Get App",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'GET',
    path: '/ai-trust-index/tracked',
    summary: "Get Tracked",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'POST',
    path: '/ai-trust-index/tracked',
    summary: "Track App",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Access denied (needs vendor.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'POST',
    path: '/ai-trust-index/tracked/bulk',
    summary: "Track Apps Bulk",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Access denied (needs vendor.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'DELETE',
    path: '/ai-trust-index/tracked/{slug}',
    summary: "Untrack App",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Access denied (needs vendor.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'GET',
    path: '/ai-trust-index/settings',
    summary: "Get Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
  {
    method: 'PUT',
    path: '/ai-trust-index/settings',
    summary: "Update Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Ai Trust Index",
  },
];

// Approval Workflows endpoints
export const approvalWorkflowEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/approval-workflows',
    summary: "Get All Approval Workflows",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'POST',
    path: '/approval-workflows',
    summary: "Create Approval Workflow",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Step approvers must be members of this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'GET',
    path: '/approval-workflows/{id}',
    summary: "Get Approval Workflow By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'PUT',
    path: '/approval-workflows/{id}',
    summary: "Update Approval Workflow",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Step approvers must be members of this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'DELETE',
    path: '/approval-workflows/{id}',
    summary: "Delete Approval Workflow",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'POST',
    path: '/approval-requests',
    summary: "Create Approval Request",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Validation error, or an entity_type that cannot be requested here (policy, ai_action); entity_id is not a positive integer, the workflow entity type does not match entity_type, or the record has its own approval workflow and another one was named" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "No edit right on the record, or the record is not in the organization" },
      { status: 404, description: "Workflow not found or deleted" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'GET',
    path: '/approval-requests/my-requests',
    summary: "Get My Approval Requests",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'GET',
    path: '/approval-requests/pending-approvals',
    summary: "Get Pending Approvals",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'GET',
    path: '/approval-requests/all',
    summary: "Get All Approval Requests",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'GET',
    path: '/approval-requests/{id}',
    summary: "Get Approval Request By Id",
    description: "Readable by the requester, a step approver or escalation user, and by roles with approvalRequest.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Request not found, or the caller may not read it" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'POST',
    path: '/approval-requests/{id}/approve',
    summary: "Approve Request",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 409, description: "The request copies an AI action, which is approved on its own card" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'POST',
    path: '/approval-requests/{id}/reject',
    summary: "Reject Request",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 409, description: "The AI action has already run" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
  {
    method: 'POST',
    path: '/approval-requests/{id}/withdraw',
    summary: "Withdraw approval request",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Approval Workflows",
  },
];

// Assessments endpoints
export const assessmentEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/questions',
    summary: "Get All Questions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/questions/{id}',
    summary: "Get Question By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/questions/bysubtopic/{id}',
    summary: "Get Questions By Subtopic Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/questions/bytopic/{id}',
    summary: "Get Questions By Topic Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/assessments',
    summary: "Get All Assessments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'POST',
    path: '/assessments',
    summary: "Create Assessment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/assessments/getAnswers/{id}',
    summary: "Get Answers",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/assessments/{id}',
    summary: "Get Assessment By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'PUT',
    path: '/assessments/{id}',
    summary: "Update Assessment By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'DELETE',
    path: '/assessments/{id}',
    summary: "Delete Assessment By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
  {
    method: 'GET',
    path: '/assessments/project/byid/{id}',
    summary: "Get Assessment By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Assessments",
  },
];

// Audit endpoints
export const auditEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/audit-ledger',
    summary: "Get Audit Ledger",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    parameters: [
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Page size (default 50, max 200)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Number of rows to skip" },
      { name: 'entity_type', in: 'query', type: 'string', required: false, description: "Filter by entity type" },
      { name: 'entry_type', in: 'query', type: 'string', required: false, description: "Filter by ledger entry type" },
      { name: 'user_name', in: 'query', type: 'string', required: false, description: "Filter entries by user first or last name across the whole ledger" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Audit",
  },
  {
    method: 'GET',
    path: '/audit-ledger/verify',
    summary: "Verify Audit Ledger",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Audit",
  },
  {
    method: 'GET',
    path: '/audit-ledger/export',
    summary: "Export Audit Ledger as CSV",
    description: "Streams the organization audit ledger as a CSV attachment (UTF-8 with BOM, oldest entry first, batches of 1000). Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'entity_type', in: 'query', type: 'string', required: false, description: "Only entries for this entity type" },
      { name: 'entry_type', in: 'query', type: 'string', required: false, description: "Only entries of this kind" },
      { name: 'user_name', in: 'query', type: 'string', required: false, description: "Only entries of users whose first or last name contains this text" },
    ],
    responses: [
      { status: 200, description: "CSV file attachment (audit-ledger-YYYY-MM-DD.csv)" },
      { status: 400, description: "Invalid entry_type" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Audit",
  },
];

// Authentication endpoints
export const authenticationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/tokens',
    summary: "Get Api Tokens",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Authentication",
  },
  {
    method: 'POST',
    path: '/tokens',
    summary: "Create Api Token",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Authentication",
  },
  {
    method: 'POST',
    path: '/tokens/{id}/revoke',
    summary: "Revoke Api Token",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Authentication",
  },
  {
    method: 'DELETE',
    path: '/tokens/{id}',
    summary: "Delete Api Token",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Authentication",
  },
];

// Automations endpoints
export const automationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/automations',
    summary: "Get All Automations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'POST',
    path: '/automations',
    summary: "Create Automation",
    description: "A Send Teams message action (`send_teams_message`) takes `webhook_url`, a Teams Workflows webhook URL (https on logic.azure.com, api.powerplatform.com or logic.azure.us). It is stored encrypted and never returned. On update, an empty `webhook_url` keeps the saved one.",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Invalid body, an action the trigger does not offer, or a Teams action with a missing or unusable webhook URL (field error on `actions`); Organization-level report automations require the Admin role" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'GET',
    path: '/automations/triggers',
    summary: "Get All Automation Triggers",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'GET',
    path: '/automations/actions/by-triggerId/{triggerId}',
    summary: "Get All Automation Actions By Trigger Id",
    requiresAuth: true,
    parameters: [
      { name: 'triggerId', in: 'path', type: 'integer', required: true, description: "The triggerId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'GET',
    path: '/automations/{id}/history',
    summary: "Get Automation History",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'GET',
    path: '/automations/{id}/stats',
    summary: "Get Automation Stats",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'GET',
    path: '/automations/{id}',
    summary: "Get Automation By Id",
    description: "A Send Teams message action comes back with `webhook_url` empty, `webhook_url_set` and `webhook_url_hint` (the URL host only).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'PUT',
    path: '/automations/{id}',
    summary: "Update Automation",
    description: "A Send Teams message action (`send_teams_message`) takes `webhook_url`, a Teams Workflows webhook URL (https on logic.azure.com, api.powerplatform.com or logic.azure.us). It is stored encrypted and never returned. On update, an empty `webhook_url` keeps the saved one. `params` left out or null keeps the saved trigger settings; an object replaces them.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid body, an action the trigger does not offer, or a Teams action with a missing or unusable webhook URL (field error on `actions`); Organization-level report automations require the Admin role, and the automation must have been created by an Admin" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
  {
    method: 'DELETE',
    path: '/automations/{id}',
    summary: "Delete Automation By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Automations",
  },
];

// CE Marking endpoints
export const ceMarkingEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ce-marking/{projectId}',
    summary: "Get C E Marking",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "CE Marking",
  },
  {
    method: 'PUT',
    path: '/ce-marking/{projectId}',
    summary: "Update C E Marking",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    requestBody: {
      "linkedIncidents": "array (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "linkedIncidents is not a list of positive integer ids (\"Linked incidents must be a list of incident ids.\"), or names an incident that does not exist in the organization (\"Some linked incidents do not exist in your organization.\"). Nothing is written." },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Use case or CE marking record not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "CE Marking",
  },
];

// Change History endpoints
export const changeHistoryEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/vendor-change-history/{id}',
    summary: "Get Vendor Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/model-inventory-change-history/{id}',
    summary: "Get Model Inventory Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/vendor-risk-change-history/{id}',
    summary: "Get Vendor Risk Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/policy-change-history/{id}',
    summary: "Get Policy Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/incident-change-history/{incidentId}',
    summary: "Get Incident History",
    requiresAuth: true,
    parameters: [
      { name: 'incidentId', in: 'path', type: 'integer', required: true, description: "The incidentId" },
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "The limit" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "The offset" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid incident ID, or limit not an integer from 1 to 100, or offset not a whole number of 0 or more" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/use-case-change-history/{useCaseId}',
    summary: "Get Use Case History",
    requiresAuth: true,
    parameters: [
      { name: 'useCaseId', in: 'path', type: 'integer', required: true, description: "The useCaseId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/risk-change-history/{projectRiskId}',
    summary: "Get Project Risk Change History By Risk Id",
    requiresAuth: true,
    parameters: [
      { name: 'projectRiskId', in: 'path', type: 'integer', required: true, description: "The projectRiskId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/file-change-history/{id}',
    summary: "Get File Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/task-change-history/{id}',
    summary: "Get Task Change History By Id",
    description: "Returns an empty history for a task the caller cannot see (not its creator, an assignee or an Admin). After a task is permanently deleted, only an Admin still gets its history.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/training-change-history/{id}',
    summary: "Get Training Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/model-risk-change-history/{id}',
    summary: "Get Model Risk Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
  {
    method: 'GET',
    path: '/dataset-change-history/{id}',
    summary: "Get Dataset Change History By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Change History",
  },
];

// Compliance endpoints
export const complianceEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/compliance/score',
    summary: "Get Compliance Score",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Compliance",
  },
  {
    method: 'GET',
    path: '/compliance/score/{organizationId}',
    summary: "Get Compliance Score By Organization",
    requiresAuth: true,
    parameters: [
      { name: 'organizationId', in: 'path', type: 'integer', required: true, description: "The organizationId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Compliance",
  },
  {
    method: 'GET',
    path: '/compliance/details/{organizationId}',
    summary: "Get Compliance Details",
    requiresAuth: true,
    parameters: [
      { name: 'organizationId', in: 'path', type: 'integer', required: true, description: "The organizationId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Compliance",
  },
];

// Custom Fields endpoints
export const customFieldsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/custom-fields/definitions/by-id/{id}',
    summary: "Get Custom Field Definition By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'GET',
    path: '/custom-fields/definitions/by-id/{id}/usage',
    summary: "Get Custom Field Usage",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Answer counts. total is the number of saved answers; by_option maps each option to its count: the option id for scored select, the option text for select and multiselect (a multiselect record counts once per option it holds); empty for other types." },
      { status: 404, description: "Definition not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'GET',
    path: '/custom-fields/definitions/{entityType}',
    summary: "List Custom Field Definitions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'POST',
    path: '/custom-fields/definitions',
    summary: "Create Custom Field Definition",
    description: "Requires role: Admin. field_type is one of text, number, date, boolean, select, multiselect, user, scored_select. For scored_select, options is an array of { id, label, score }; omit id for new options (the server assigns it).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'PATCH',
    path: '/custom-fields/definitions/{id}',
    summary: "Update Custom Field Definition",
    description: "Requires role: Admin",
    requiresAuth: true,
    requestBody: {
      "label": "string (optional)",
      "required": "boolean (optional)",
      "options": "array (optional)",
      "option_moves": "object (optional)",
      "option_removals": "array (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 409, description: "Removed options are still in use. data has code options_in_use, in_use [{ id, label, count }] and entity_type; retry with option_moves and/or option_removals." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'DELETE',
    path: '/custom-fields/definitions/{id}',
    summary: "Delete Custom Field Definition",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'GET',
    path: '/custom-fields/values/{entityType}/{entityId}/missing-required',
    summary: "Get Missing Required Custom Fields",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'GET',
    path: '/custom-fields/values/{entityType}/{entityId}',
    summary: "Get Custom Field Values For Entity",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'PUT',
    path: '/custom-fields/values',
    summary: "Set Custom Field Value",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden - the user lacks edit permission on the record the custom field belongs to (for a task: the people who may change its status, that is its creator, an assignee, an admin, or anyone with task.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
  {
    method: 'DELETE',
    path: '/custom-fields/values/{definitionId}/{entityId}',
    summary: "Delete Custom Field Value",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden - the user lacks edit permission on the record the custom field belongs to (for a task: the people who may change its status, that is its creator, an assignee, an admin, or anyone with task.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Custom Fields",
  },
];

// Dashboard endpoints
export const dashboardEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/dashboard',
    summary: "Get Dashboard Data",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Dashboard",
  },
];

// Data Retention endpoints
export const dataRetentionEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/data-retention',
    summary: "List data retention settings",
    description: "Returns how long each kind of record is kept for the organization (audit records, AI gateway logs, Agent Control logs, model risk management metrics, evidence files, Shadow AI data, server logs), the latest cleanup per type, and the point the audit ledger has been pruned through. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Admin access required" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Data Retention",
  },
  {
    method: 'GET',
    path: '/data-retention/audit-records/preview',
    summary: "Preview audit record cleanup",
    description: "Returns how many audit records would be deleted now if the given retention period (months: 12, 24, 36, 60, 84 or 120) were applied. Read-only. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid retention period" },
      { status: 403, description: "Admin access required" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Data Retention",
  },
  {
    method: 'PUT',
    path: '/data-retention/audit-records',
    summary: "Set audit record retention",
    description: "Sets how long audit records are kept. Body: { months: 12 | 24 | 36 | 60 | 84 | 120 | null }, where null keeps records indefinitely. The change is recorded in the audit ledger. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid retention period" },
      { status: 403, description: "Admin access required" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Data Retention",
  },
];

// Datasets endpoints
export const datasetEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/datasets',
    summary: "Get All Datasets",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'POST',
    path: '/datasets',
    summary: "Create New Dataset",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'GET',
    path: '/datasets/{id}',
    summary: "Get Dataset By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'PATCH',
    path: '/datasets/{id}',
    summary: "Update Dataset By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'DELETE',
    path: '/datasets/{id}',
    summary: "Delete Dataset By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'GET',
    path: '/datasets/by-model/{modelId}',
    summary: "Get Datasets By Model Id",
    requiresAuth: true,
    parameters: [
      { name: 'modelId', in: 'path', type: 'integer', required: true, description: "The modelId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'GET',
    path: '/datasets/by-project/{projectId}',
    summary: "Get Datasets By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
  {
    method: 'GET',
    path: '/datasets/{id}/history',
    summary: "Get Dataset History",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Datasets",
  },
];

// Deadlines endpoints
export const deadlinesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/deadlines/summary',
    summary: "Get Deadlines Summary",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Deadlines",
  },
];

// Demo Data endpoints
export const demoDataEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/autoDrivers',
    summary: "Post Auto Driver",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Demo Data",
  },
  {
    method: 'DELETE',
    path: '/autoDrivers',
    summary: "Delete Auto Driver",
    description: "Requires role: Admin. Removes what the demo data created; real Shadow AI data stays.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Demo Data",
  },
];

// Mail endpoints
export const emailEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/mail/invite',
    summary: "Invite a user",
    description: "Requires the invitation.super permission (Admin by default). The invite always goes to the caller's organization; an organizationId in the body is ignored, and a SuperAdmin without an organization uses /super-admin/organizations/{id}/invite. Only an Admin may grant a built-in role; other inviting roles may grant only the organization's custom roles with no permission they lack.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Invitation email sent" },
      { status: 206, description: "Invitation saved but the email failed; the response carries the link" },
      { status: 400, description: "Unknown or invalid role" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - missing permission, no organization, or the role grants more access than the caller has" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mail",
  },
  {
    method: 'POST',
    path: '/mail/reset-password',
    summary: "Email",
    requiresAuth: false,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mail",
  },
];

// Entity Graph endpoints
export const entityGraphEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/entity-graph/annotations',
    summary: "Get Annotations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'POST',
    path: '/entity-graph/annotations',
    summary: "Save Annotation",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'GET',
    path: '/entity-graph/annotations/{entityType}/{entityId}',
    summary: "Get Annotation By Entity",
    requiresAuth: true,
    parameters: [
      { name: 'entityType', in: 'path', type: 'string', required: true, description: "The entityType" },
      { name: 'entityId', in: 'path', type: 'integer', required: true, description: "The entityId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'DELETE',
    path: '/entity-graph/annotations/{id}',
    summary: "Delete Annotation",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'DELETE',
    path: '/entity-graph/annotations/entity/{entityType}/{entityId}',
    summary: "Delete Annotation By Entity",
    requiresAuth: true,
    parameters: [
      { name: 'entityType', in: 'path', type: 'string', required: true, description: "The entityType" },
      { name: 'entityId', in: 'path', type: 'integer', required: true, description: "The entityId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'GET',
    path: '/entity-graph/views',
    summary: "Get Views",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'POST',
    path: '/entity-graph/views',
    summary: "Create View",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'GET',
    path: '/entity-graph/views/{id}',
    summary: "Get View By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'PUT',
    path: '/entity-graph/views/{id}',
    summary: "Update View",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'DELETE',
    path: '/entity-graph/views/{id}',
    summary: "Delete View",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'GET',
    path: '/entity-graph/gap-rules/defaults',
    summary: "Get Default Gap Rules",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'GET',
    path: '/entity-graph/gap-rules',
    summary: "Get Gap Rules",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'POST',
    path: '/entity-graph/gap-rules',
    summary: "Save Gap Rules",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
  {
    method: 'DELETE',
    path: '/entity-graph/gap-rules',
    summary: "Reset Gap Rules",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Entity Graph",
  },
];

// EU AI Act endpoints
export const euAiActEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/eu-ai-act/controlCategories',
    summary: "Get All Control Categories",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/controls/byControlCategoryId/{id}',
    summary: "Get Controls By Control Category Id",
    description: "On EU AI Act (organization) (framework 29), a row whose work was copied from a use case on upgrade carries copied_from_project_id (that use case) and copied_from_use_case (\"<title> (<UC id>)\"). The label is null unless the caller can see that use case: Admins see every one, other roles one they own, are a member of or reach through a group. Saving the row clears both.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/topics',
    summary: "Get All Topics",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/assessments/byProjectId/{id}',
    summary: "Get Assessments By Project Id",
    description: "On EU AI Act (organization) (framework 29), a row whose work was copied from a use case on upgrade carries copied_from_project_id (that use case) and copied_from_use_case (\"<title> (<UC id>)\"). The label is null unless the caller can see that use case: Admins see every one, other roles one they own, are a member of or reach through a group. Saving the row clears both.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'DELETE',
    path: '/eu-ai-act/assessments/byProjectId/{id}',
    summary: "Delete Assessments By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/compliances/byProjectId/{id}',
    summary: "Get Compliances By Project Id",
    description: "On EU AI Act (organization) (framework 29), a row whose work was copied from a use case on upgrade carries copied_from_project_id (that use case) and copied_from_use_case (\"<title> (<UC id>)\"). The label is null unless the caller can see that use case: Admins see every one, other roles one they own, are a member of or reach through a group. Saving the row clears both.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'DELETE',
    path: '/eu-ai-act/compliances/byProjectId/{id}',
    summary: "Delete Compliances By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/compliances/progress/{id}',
    summary: "Get Project Compliance Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/assessments/progress/{id}',
    summary: "Get Project Assessment Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/all/compliances/progress',
    summary: "Get All Projects Compliance Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/all/assessments/progress',
    summary: "Get All Projects Assessment Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/topicById',
    summary: "Get Topic By Id",
    description: "On EU AI Act (organization) (framework 29), a row whose work was copied from a use case on upgrade carries copied_from_project_id (that use case) and copied_from_use_case (\"<title> (<UC id>)\"). The label is null unless the caller can see that use case: Admins see every one, other roles one they own, are a member of or reach through a group. Saving the row clears both.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'GET',
    path: '/eu-ai-act/controlById',
    summary: "Get Control By Id",
    description: "On EU AI Act (organization) (framework 29), a row whose work was copied from a use case on upgrade carries copied_from_project_id (that use case) and copied_from_use_case (\"<title> (<UC id>)\"). The label is null unless the caller can see that use case: Admins see every one, other roles one they own, are a member of or reach through a group. Saving the row clears both.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'PATCH',
    path: '/eu-ai-act/saveControls/{id}',
    summary: "Save Controls",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
  {
    method: 'PATCH',
    path: '/eu-ai-act/saveAnswer/{id}',
    summary: "Update Question By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "EU AI Act",
  },
];

// Eu Ai Act Classification endpoints
export const euAiActClassificationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/eu-ai-act-classification/questionnaire',
    summary: "Get Questionnaire",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Eu Ai Act Classification",
  },
  {
    method: 'POST',
    path: '/eu-ai-act-classification/score',
    summary: "Score Answers",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Eu Ai Act Classification",
  },
];

// Evidence AI endpoints
export const evidenceAiEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/evidence-ai/analyze/{fileId}',
    summary: "Analyze File",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
  {
    method: 'GET',
    path: '/evidence-ai/analysis/{fileId}',
    summary: "Get Analysis",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
  {
    method: 'GET',
    path: '/evidence-ai/quality-scores',
    summary: "Get Quality Scores",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
  {
    method: 'GET',
    path: '/evidence-ai/gaps',
    summary: "Get Gaps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
  {
    method: 'GET',
    path: '/evidence-ai/suggestions/{fileId}',
    summary: "Get Suggestions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
  {
    method: 'POST',
    path: '/evidence-ai/suggestions/{fileId}/apply',
    summary: "Apply Suggestions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence AI",
  },
];

// Evidence endpoints
export const evidenceHubEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/evidenceHub/freshness-sweep',
    summary: "Run Freshness Sweep",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
  {
    method: 'GET',
    path: '/evidenceHub',
    summary: "Get All Evidences",
    requiresAuth: true,
    parameters: [
      { name: 'includeArchived', in: 'query', type: 'boolean', required: false, description: "Include archived (soft-archived expired) records. Default false." },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
  {
    method: 'POST',
    path: '/evidenceHub',
    summary: "Create New Evidence",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
  {
    method: 'GET',
    path: '/evidenceHub/{id}',
    summary: "Get Evidence By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
  {
    method: 'PATCH',
    path: '/evidenceHub/{id}',
    summary: "Update Evidence By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
  {
    method: 'DELETE',
    path: '/evidenceHub/{id}',
    summary: "Delete Evidence By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Evidence",
  },
];

// Extensions endpoints
export const extensionEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/extensions',
    summary: "List extensions",
    description: "Lists every built-in extension in the catalog with its config field definitions, whether it is enabled for the caller's organization, and its configuration with secret fields removed. Available to any authenticated user.",
    requiresAuth: true,
    parameters: [
      { name: 'category', in: 'query', type: 'string', required: false, description: "Filter by category: communication, ml_ops, data_management, version_control, monitoring, security or analytics" },
    ],
    responses: [
      { status: 200, description: "List of extensions" },
      { status: 401, description: "Not authenticated" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/{key}',
    summary: "Get extension",
    description: "Returns one extension: catalog metadata, config field definitions, per-organization enabled state and redacted configuration. Available to any authenticated user.",
    requiresAuth: true,
    parameters: [
      { name: 'key', in: 'path', type: 'string', required: true, description: "Extension key: slack, mlflow, azure-ai-foundry, model-lifecycle, risk-import, jira-assets or dataset-bulk-upload" },
    ],
    responses: [
      { status: 200, description: "Extension detail" },
      { status: 400, description: "Invalid extension key format" },
      { status: 401, description: "Not authenticated" },
      { status: 404, description: "Extension not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/{key}/enable',
    summary: "Enable extension",
    description: "Enables the extension for the caller's organization. Optional body { configuration } is merged onto any stored configuration and validated against the extension's config fields: a field left out keeps its stored value, null clears it, an empty string clears a non-secret field and keeps a secret one. Secret fields are encrypted at rest. Admin only. Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'key', in: 'path', type: 'string', required: true, description: "Extension key: slack, mlflow, azure-ai-foundry, model-lifecycle, risk-import, jira-assets or dataset-bulk-upload" },
    ],
    requestBody: {
      "configuration": "object (optional)",
    },
    responses: [
      { status: 200, description: "Extension enabled" },
      { status: 400, description: "Invalid key or configuration" },
      { status: 401, description: "Not authenticated" },
      { status: 403, description: "Admin role required" },
      { status: 404, description: "Extension not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/{key}/disable',
    summary: "Disable extension",
    description: "Disables the extension for the caller's organization. Configuration and data are kept, so enabling it again restores the previous setup. Admin only. Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'key', in: 'path', type: 'string', required: true, description: "Extension key: slack, mlflow, azure-ai-foundry, model-lifecycle, risk-import, jira-assets or dataset-bulk-upload" },
    ],
    responses: [
      { status: 200, description: "Extension disabled" },
      { status: 400, description: "Invalid extension key format" },
      { status: 401, description: "Not authenticated" },
      { status: 403, description: "Admin role required" },
      { status: 404, description: "Extension not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PATCH',
    path: '/extensions/{key}/configuration',
    summary: "Update extension configuration",
    description: "Updates the stored configuration. Body { configuration } holds only the fields to change: a field left out keeps its stored value, null clears it (a required field cannot be cleared), and an empty string clears a non-secret field but keeps a secret one. A stored secret is never kept for a changed address (400 asking for the secret again). Admin only. Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'key', in: 'path', type: 'string', required: true, description: "Extension key: slack, mlflow, azure-ai-foundry, model-lifecycle, risk-import, jira-assets or dataset-bulk-upload" },
    ],
    requestBody: {
      "configuration": "object (required)",
    },
    responses: [
      { status: 200, description: "Configuration updated" },
      { status: 400, description: "Invalid key or configuration" },
      { status: 401, description: "Not authenticated" },
      { status: 403, description: "Admin role required" },
      { status: 404, description: "Extension not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/{key}/test-connection',
    summary: "Test extension connection",
    description: "Checks that the extension can reach its remote service. The submitted { configuration } is overlaid on the stored configuration. Supported for mlflow, azure-ai-foundry and jira-assets; other keys return 200 with success false. Returns { success, message, testedAt }. Admin only. Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'key', in: 'path', type: 'string', required: true, description: "Extension key: slack, mlflow, azure-ai-foundry, model-lifecycle, risk-import, jira-assets or dataset-bulk-upload" },
    ],
    requestBody: {
      "configuration": "object (optional)",
    },
    responses: [
      { status: 200, description: "Connection test result" },
      { status: 400, description: "Invalid extension key format" },
      { status: 401, description: "Not authenticated" },
      { status: 403, description: "Admin role required" },
      { status: 404, description: "Extension not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/{key}/runs',
    summary: "Get Runs Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/{key}/runs',
    summary: "Post Run Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/{key}/runs/status',
    summary: "Get Run Status Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PATCH',
    path: '/extensions/{key}/schedule',
    summary: "Patch Schedule Ctrl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/dataset-bulk-upload/upload',
    summary: "Upload Dataset File",
    description: "Uploads one CSV, XLS or XLSX file (multipart field file, max 30 MB) with an optional metadata JSON string and creates a dataset record; the bulk upload screen calls it once per file. Requires the dataset-bulk-upload extension to be enabled for the organization (403 otherwise). Requires role: Admin or Editor",
    requiresAuth: true,
    requestBody: {
      "file": "string (required)",
      "metadata": "string (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "No file or invalid metadata JSON" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 413, description: "File too large" },
      { status: 415, description: "Unsupported file type" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/risk-import/template',
    summary: "Download Excel Template",
    description: "Requires the risk-import extension to be enabled for the organization (403 otherwise). Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/risk-import/import',
    summary: "Bulk Import Risks",
    description: "Requires the risk-import extension to be enabled for the organization (403 otherwise). Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/slack/oauth/workspaces',
    summary: "Get All Slack Webhooks",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/slack/oauth/workspaces',
    summary: "Create New Slack Webhook",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "code is missing, not a string, blank or over 512 characters; Slack did not accept it; Slack rejected the redirect URI (FRONTEND_URL does not match the address VerifyWise is opened at); or Slack returned no user token (the user scopes were not granted)" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/slack/oauth/workspaces/{id}',
    summary: "Get Slack Webhook By Id",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PATCH',
    path: '/extensions/slack/oauth/workspaces/{id}',
    summary: "Update Slack Webhook By Id",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/slack/oauth/workspaces/{id}',
    summary: "Delete Slack Webhook By Id",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/slack/oauth/workspaces/{id}/send',
    summary: "Send Slack Message",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/mlflow/models',
    summary: "List Models",
    description: "Requires the mlflow extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/mlflow/sync',
    summary: "Sync From Mlflow",
    description: "Requires the mlflow extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/mlflow/models/{modelId}',
    summary: "Get Model By Id",
    description: "Requires the mlflow extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'modelId', in: 'path', type: 'string', required: true, description: "The modelId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/azure-ai-foundry/models',
    summary: "List Deployments",
    description: "Requires the azure-ai-foundry extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/azure-ai-foundry/sync',
    summary: "Sync From Azure",
    description: "Requires the azure-ai-foundry extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/azure-ai-foundry/models/{deploymentId}',
    summary: "Get Deployment By Id",
    description: "Requires the azure-ai-foundry extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'deploymentId', in: 'path', type: 'string', required: true, description: "The deploymentId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/azure-ai-foundry/discover',
    summary: "Discover Ai Agents",
    description: "Requires the azure-ai-foundry extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/config',
    summary: "Get Config",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/jira-assets/config',
    summary: "Post Config",
    description: "Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Validation error (missing connection field, or sync_interval_hours outside 1-168)" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PATCH',
    path: '/extensions/jira-assets/config/sync',
    summary: "Patch Sync Settings",
    description: "Updates only the automatic-sync settings; connection fields are left untouched. Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    requestBody: {
      "sync_enabled": "boolean (optional)",
      "sync_interval_hours": "integer (optional)",
    },
    responses: [
      { status: 200, description: "Updated sync settings ({ sync_enabled, sync_interval_hours })" },
      { status: 400, description: "Validation error (no field given, non-boolean sync_enabled, or sync_interval_hours outside 1-168)" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "No Jira connection saved yet" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PATCH',
    path: '/extensions/jira-assets/config/selection',
    summary: "Patch Selection",
    description: "Updates only the selected schema and/or object type; a field left out is kept, null clears it. Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    requestBody: {
      "selected_schema_id": "string (optional, nullable)",
      "selected_object_type_id": "string (optional, nullable)",
    },
    responses: [
      { status: 200, description: "Updated selection ({ selected_schema_id, selected_object_type_id })" },
      { status: 400, description: "Validation error (no field given, or an id that is not a Jira id)" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "No Jira connection saved yet" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/vw-attributes',
    summary: "Get Vw Attributes",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/schemas',
    summary: "Get Schemas",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/schemas/{schemaId}/object-types',
    summary: "Get Object Types",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'schemaId', in: 'path', type: 'string', required: true, description: "The schemaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/object-types/{objectTypeId}/attributes',
    summary: "Get Attributes",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'objectTypeId', in: 'path', type: 'string', required: true, description: "The objectTypeId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/object-types/{objectTypeId}/objects',
    summary: "Get Objects",
    description: "One page (up to 1000 objects) for the import picker, as { objects, hasMore, nextStartAt }; pass nextStartAt as startAt to load more. Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'objectTypeId', in: 'path', type: 'string', required: true, description: "The objectTypeId" },
      { name: 'startAt', in: 'query', type: 'integer', required: false, description: "Offset of the first object (default 0)" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "Jira Assets is not configured" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "Jira or network failure (reason in error)" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/jira-assets/import',
    summary: "Post Import",
    description: "Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "object_ids is empty or names more than 100 objects" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "Jira Assets is not configured" },
      { status: 409, description: "A sync or import is already running, or this import was interrupted part-way ({ message, code: import_interrupted, imported, skipped })" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "Jira or network failure (reason in error)" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/jira-assets/sync',
    summary: "Post Sync",
    description: "Starts a manual sync in the background. Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    responses: [
      { status: 202, description: "Sync job queued ({ jobId, previousRunId }); the worker claims the run at pickup. Poll GET /extensions/jira-assets/sync/status until nothing is queued or running and latest_run is newer than previousRunId" },
      { status: 400, description: "No object type selected" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "Jira Assets is not configured" },
      { status: 409, description: "A run is live, or a sync job for this organization is already waiting" },
      { status: 500, description: "Internal server error" },
      { status: 503, description: "Background jobs are unavailable (the queue did not answer within 5 seconds)" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/sync/status',
    summary: "Get Sync Status Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Last-sync fields, running, latest_run (with is_live), and queued (a sync job waiting in the queue; null if the queue did not answer)" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/sync/history',
    summary: "Get Sync History Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/use-cases',
    summary: "List Use Cases Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/jira-assets/use-cases/remove-missing',
    summary: "Remove Missing Ctrl",
    description: "Deletes the listed use cases (projects and their data) that are still flagged as missing in Jira. Syncs never delete. Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    requestBody: {
      "use_case_ids": "array (required)",
    },
    responses: [
      { status: 200, description: "Removed the listed use cases still flagged as missing in Jira ({ removed, links_removed, unlinked, skipped, skipped_items }). removed counts use cases (projects) deleted and links_removed the links that went with them; unlinked counts links whose project is not in this organization (only the link was deleted); skipped_items lists [{ id, reason }] with reason no_longer_missing, not_found, changed, has_live_links or other_links_not_selected (a use case is removed only when all its missing links are in the request)" },
      { status: 400, description: "use_case_ids is not a list of 1 to 1000 use case ids (up to 25,000 when they all belong to one use case), or covers more than 100 use cases" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 409, description: "A Jira Assets sync or import is running, or the removal was interrupted, nothing removed ({ message, code: removal_interrupted })" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/use-cases/{id}',
    summary: "Get Use Case Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/jira-assets/use-cases/{id}',
    summary: "Delete Use Case Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization and the extension.admin permission (Admin); 403 otherwise.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted ({ success, unlinked, links_removed }); the project goes with all its links (links_removed); unlinked is true when only the link was deleted because its project is not in this organization" },
      { status: 400, description: "Invalid use case id" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "No Jira Assets use case with that project id" },
      { status: 409, description: "A Jira Assets sync, import or removal is running, or the deletion was interrupted, nothing removed ({ message, code: removal_interrupted })" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/jira-assets/projects/{projectId}/custom-frameworks-progress',
    summary: "Get Custom Frameworks Progress Ctrl",
    description: "Requires the jira-assets extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/model-lifecycle/config',
    summary: "List Config",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/model-lifecycle/phases',
    summary: "Create Phase Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/phases/reorder',
    summary: "Reorder Phases Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/phases/{id}',
    summary: "Update Phase Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/model-lifecycle/phases/{id}',
    summary: "Delete Phase Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/model-lifecycle/phases/{phaseId}/items',
    summary: "Create Item Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'phaseId', in: 'path', type: 'integer', required: true, description: "The phaseId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/phases/{phaseId}/items/reorder',
    summary: "Reorder Items Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'phaseId', in: 'path', type: 'integer', required: true, description: "The phaseId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/items/{id}',
    summary: "Update Item Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/model-lifecycle/items/{id}',
    summary: "Delete Item Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle',
    summary: "Get Lifecycle Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/progress',
    summary: "Get Progress Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}',
    summary: "Upsert Value Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/files',
    summary: "Attach File Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 201, description: "File linked to the item" },
      { status: 400, description: "fileId (body) or a path id is not a positive integer up to 2147483647" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "File not found in this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/files/{fileId}',
    summary: "Detach File Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
      { name: 'fileId', in: 'path', type: 'integer', required: true, description: "The fileId" },
    ],
    responses: [
      { status: 200, description: "Link removed. The file itself is kept and stays in the File Manager." },
      { status: 400, description: "id, itemId or fileId is not a positive integer up to 2147483647" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "The lifecycle item has no link to this file" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/people',
    summary: "Add Person Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/people/{userId}',
    summary: "Remove Person Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "The userId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'POST',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/approvals',
    summary: "Add Approver Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'PUT',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/approvals/{userId}',
    summary: "Update Approval Status Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "The userId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/model-lifecycle/models/{id}/lifecycle/items/{itemId}/approvals/{userId}',
    summary: "Remove Approver Ctrl",
    description: "Requires the model-lifecycle extension to be enabled for the organization (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "The userId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'GET',
    path: '/extensions/slack/oauth/unlinked',
    summary: "Get Unlinked Slack Connections",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise). Lists the caller's own Slack connections that belong to no organization (created before connections belonged to an organization). They send nothing; they can only be removed.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "The caller's own connections with no organization: id, team_name, channel, created_at. No token or webhook URL." },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
  {
    method: 'DELETE',
    path: '/extensions/slack/oauth/unlinked/{id}',
    summary: "Delete Unlinked Slack Connection",
    description: "Requires the slack extension to be enabled for the organization (403 otherwise). Removes one of the caller's own Slack connections that belong to no organization. Another user's connection and an organization's connection answer 404.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The connection id" },
    ],
    responses: [
      { status: 204, description: "Deleted" },
      { status: 400, description: "Invalid id" },
      { status: 403, description: "Extension not enabled for this organization, or role not allowed" },
      { status: 404, description: "No connection with this id that belongs to no organization and to the caller" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions",
  },
];

// Extensions/Jira Incidents endpoints
export const extensionsjiraIncidentsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/extensions/jira-incidents/links',
    summary: "Get Jira links for incidents",
    description: "Jira issue links for the given incident ids (incident_ids=1,2, at most 500). Open to any member; returns an empty list when the extension is disabled.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/config',
    summary: "Get Jira incidents settings",
    description: "Connection, mappings and readiness. Never returns the API token. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'PUT',
    path: '/extensions/jira-incidents/config',
    summary: "Save Jira incidents settings",
    description: "Partial update of the connection, mappings and import defaults; checks the credentials with Jira. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/jira/projects',
    summary: "List Jira projects",
    description: "Projects the saved service account can browse. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/jira/issue-types',
    summary: "List Jira issue types",
    description: "Issue types of a Jira project (project=<id>). Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/jira/statuses',
    summary: "List Jira statuses",
    description: "Statuses for a project and issue type, with the default status mappings both ways. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/jira/priorities',
    summary: "List Jira priorities",
    description: "Jira priorities with the default priority-to-severity mapping. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/jira/labels',
    summary: "Search Jira labels",
    description: "Labels matching query, for the import filter. Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
  {
    method: 'GET',
    path: '/extensions/jira-incidents/events',
    summary: "List Jira incidents sync activity",
    description: "Most recent sync events, newest first (limit 1-200, default 50). Admin only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Extensions/Jira Incidents",
  },
];

// Files endpoints
export const fileEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/files',
    summary: "Get User Files Meta Data",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/files',
    summary: "Post File Content",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/by-projid/{id}',
    summary: "Get File Meta By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/entity/{framework_type}/{entity_type}/{entity_id}',
    summary: "Get Entity Files",
    requiresAuth: true,
    parameters: [
      { name: 'framework_type', in: 'path', type: 'string', required: true, description: "The framework_type" },
      { name: 'entity_type', in: 'path', type: 'string', required: true, description: "The entity_type" },
      { name: 'entity_id', in: 'path', type: 'integer', required: true, description: "The entity_id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/files/attach',
    summary: "Attach File To Entity",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "File not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/files/attach-bulk',
    summary: "Attach Files To Entity",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/files/detach',
    summary: "Detach File From Entity",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'PATCH',
    path: '/files/bulk-tags',
    summary: "Bulk Update File Tags",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/{id}',
    summary: "Get File Content By Id",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'PATCH',
    path: '/files/{id}',
    summary: "Update Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/files/{id}',
    summary: "Delete Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager',
    summary: "List Files",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/file-manager',
    summary: "Upload File",
    description: "Requires role: Admin or Reviewer or Editor",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Invalid file or approval workflow ID, or the workflow was deleted" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/search',
    summary: "Search Files",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/with-metadata',
    summary: "List Files With Metadata",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/org-settings',
    summary: "Get File Org Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'PUT',
    path: '/file-manager/org-settings',
    summary: "Update File Org Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/{id}',
    summary: "Download File",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/file-manager/{id}',
    summary: "Remove File",
    description: "Requires role: Admin or Reviewer or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/{id}/metadata',
    summary: "Get File Metadata",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'PATCH',
    path: '/file-manager/{id}/metadata',
    summary: "Update Metadata",
    description: "Requires role: Admin or Reviewer or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 409, description: "review_status is controlled by the approval workflow of the file or by a request for it" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/{id}/versions',
    summary: "Get File Version History",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/file-manager/{id}/preview',
    summary: "Preview File",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders',
    summary: "Get All Folders",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/virtual-folders',
    summary: "Create Folder",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders/tree',
    summary: "Get Folder Tree",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders/uncategorized',
    summary: "Get Uncategorized Files",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders/{id}',
    summary: "Get Folder By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'PATCH',
    path: '/virtual-folders/{id}',
    summary: "Update Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/virtual-folders/{id}',
    summary: "Delete Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders/{id}/path',
    summary: "Get Folder Path",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/virtual-folders/{id}/files',
    summary: "Get Files In Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/virtual-folders/{id}/files',
    summary: "Assign Files To Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/virtual-folders/{id}/files/{fileId}',
    summary: "Remove File From Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'fileId', in: 'path', type: 'integer', required: true, description: "The fileId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/tree',
    summary: "Get Folder Tree",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/uncategorized',
    summary: "Get Uncategorized Files",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/{id}/path',
    summary: "Get Folder Path",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'GET',
    path: '/files/{id}/files',
    summary: "Get Files In Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'POST',
    path: '/files/{id}/files',
    summary: "Assign Files To Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
  {
    method: 'DELETE',
    path: '/files/{id}/files/{fileId}',
    summary: "Remove File From Folder",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'fileId', in: 'path', type: 'integer', required: true, description: "The fileId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Files",
  },
];

// Frameworks endpoints
export const frameworkEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/frameworks',
    summary: "Get All Frameworks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'GET',
    path: '/frameworks/{id}',
    summary: "Get Framework By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'POST',
    path: '/frameworks/toProject',
    summary: "Add Framework To Project",
    description: "Adding EU AI Act (1) to a non-demo use case also adds EU AI Act (organization) (29) to the organizational project, creating that project when the organization has none; organization_framework_added says whether this request did. Framework 29 itself can't be added by hand (400).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Framework added" },
      { status: 400, description: "EU AI Act (organization) is added automatically" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'DELETE',
    path: '/frameworks/fromProject',
    summary: "Delete Framework From Project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 400, description: "EU AI Act (organization) can't be removed while a non-demo use case has EU AI Act" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'GET',
    path: '/frameworks/{frameworkId}/tree/{projectId}',
    summary: "Get framework tree",
    description: "Returns the framework metadata (id, key, framework_type, display_name, entity_types, hierarchy_type, adoption_levels) and the full structure tree with the project's implementation rows. Level 2 rows carry adoption_level (0-5 or null; always null unless adoption_levels is true). Generic endpoint for the bundled frameworks declared in Servers/structures.",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework id (the bundled frameworks use ids 5-28, 30 and 31)" },
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "Project (use case) id, or the organizational project id" },
    ],
    responses: [
      { status: 200, description: "Framework tree" },
      { status: 400, description: "Invalid parameters" },
      { status: 404, description: "Framework not found or not attached to this project" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'GET',
    path: '/frameworks/{frameworkId}/dashboard/{projectFrameworkId}',
    summary: "Get framework dashboard",
    description: "Returns status counts for the framework's implementation rows in the given project.",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework id (the bundled frameworks use ids 5-28, 30 and 31)" },
      { name: 'projectFrameworkId', in: 'path', type: 'integer', required: true, description: "projects_frameworks row id linking the framework to the project" },
    ],
    responses: [
      { status: 200, description: "Status counts" },
      { status: 400, description: "Invalid parameters" },
      { status: 404, description: "Framework not found or not attached to this project" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'GET',
    path: '/frameworks/{frameworkId}/impl/{level}/{id}',
    summary: "Get implementation row",
    description: "Returns the implementation row with its struct fields (title, summary, questions, evidence_examples), the ids of its linked risks (risks) and related_requirements: the requirements of other frameworks it relates to, as { group, items: [{ framework, code, title, strength (direct or partial), rationale }] }, written for the requirement's level 1 group. related_requirements is null for frameworks without mappings (today only OSFI E-23, id 26, has them).",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework id (the bundled frameworks use ids 5-28, 30 and 31)" },
      { name: 'level', in: 'path', type: 'string', required: true, description: "Implementation level: l2 (two-level frameworks) or l3 (leaf level of three-level frameworks)" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Implementation row id" },
    ],
    responses: [
      { status: 200, description: "Implementation row" },
      { status: 400, description: "Invalid parameters" },
      { status: 404, description: "Framework or record not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'PATCH',
    path: '/frameworks/{frameworkId}/impl/{level}/{id}',
    summary: "Update implementation row",
    description: "Multipart form. Fields: status, implementation_description, owner, reviewer, approver, due_date, auditor_feedback, adoption_level, risksMitigated (JSON array), risksDelete (JSON array), delete (JSON array of file ids to detach), user_id; attach evidence as file parts. adoption_level (0-5, empty to clear) is accepted only on level l2 of a framework with adoption levels (Saudi NAII, id 30); anywhere else, or outside 0-5, it is a 400.",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework id (the bundled frameworks use ids 5-28, 30 and 31)" },
      { name: 'level', in: 'path', type: 'string', required: true, description: "Implementation level: l2 (two-level frameworks) or l3 (leaf level of three-level frameworks)" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Implementation row id" },
    ],
    requestBody: {
      "status": "string (optional)",
      "implementation_description": "string (optional)",
      "owner": "string (optional)",
      "reviewer": "string (optional)",
      "approver": "string (optional)",
      "due_date": "string (optional)",
      "auditor_feedback": "string (optional)",
      "adoption_level": "string (optional)",
      "risksMitigated": "string (optional)",
      "risksDelete": "string (optional)",
      "delete": "string (optional)",
      "user_id": "string (optional)",
    },
    responses: [
      { status: 200, description: "Updated implementation row" },
      { status: 400, description: "Invalid parameters or adoption level" },
      { status: 404, description: "Framework or record not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
  {
    method: 'GET',
    path: '/frameworks/{frameworkId}/impl/{level}/{id}/risks',
    summary: "Get implementation row risks",
    description: "Returns the risks linked to one implementation row.",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework id (the bundled frameworks use ids 5-28, 30 and 31)" },
      { name: 'level', in: 'path', type: 'string', required: true, description: "Implementation level: l2 (two-level frameworks) or l3 (leaf level of three-level frameworks)" },
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Implementation row id" },
    ],
    responses: [
      { status: 200, description: "Linked risks" },
      { status: 400, description: "Invalid parameters" },
      { status: 404, description: "Framework not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Frameworks",
  },
];

// FRIA endpoints
export const friaEndpoints: Endpoint[] = [
  {
    method: 'PUT',
    path: '/fria/{friaId}/rights',
    summary: "Update Fria Rights",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{friaId}/risk-items',
    summary: "Get Risk Items",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'POST',
    path: '/fria/{friaId}/risk-items',
    summary: "Add Risk Item",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "The linked risk was not found in this organization, or the caller cannot see it" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'PATCH',
    path: '/fria/{friaId}/risk-items/{itemId}',
    summary: "Update Risk Item",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "The linked risk was not found in this organization, or the caller cannot see it" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'DELETE',
    path: '/fria/{friaId}/risk-items/{itemId}',
    summary: "Delete Risk Item",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'itemId', in: 'path', type: 'integer', required: true, description: "The itemId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{friaId}/models',
    summary: "Get Model Links",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'POST',
    path: '/fria/{friaId}/models/{modelId}',
    summary: "Link Model",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'modelId', in: 'path', type: 'integer', required: true, description: "The modelId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "The model was not found in this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'DELETE',
    path: '/fria/{friaId}/models/{modelId}',
    summary: "Unlink Model",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'modelId', in: 'path', type: 'integer', required: true, description: "The modelId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{friaId}/evidence',
    summary: "Get Fria Evidence",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'POST',
    path: '/fria/{friaId}/evidence',
    summary: "Link Fria Evidence",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'DELETE',
    path: '/fria/{friaId}/evidence/{linkId}',
    summary: "Unlink Fria Evidence",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'linkId', in: 'path', type: 'integer', required: true, description: "The linkId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'POST',
    path: '/fria/{friaId}/submit',
    summary: "Submit Fria",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{friaId}/versions',
    summary: "Get Versions",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{friaId}/versions/{version}',
    summary: "Get Version",
    requiresAuth: true,
    parameters: [
      { name: 'friaId', in: 'path', type: 'integer', required: true, description: "The friaId" },
      { name: 'version', in: 'path', type: 'integer', required: true, description: "The version" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'GET',
    path: '/fria/{projectId}',
    summary: "Get Fria",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
  {
    method: 'PUT',
    path: '/fria/{projectId}',
    summary: "Update Fria",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "FRIA",
  },
];

// Governance OS endpoints
export const governanceOsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/governance-os/mappings',
    summary: "Get All Mappings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/mappings',
    summary: "Create Mapping",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/mappings/between/{sourceId}/{targetId}',
    summary: "Get Mappings Between",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/mappings/control/{controlType}/{controlId}',
    summary: "Get Mappings For Control",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'PUT',
    path: '/governance-os/mappings/{id}',
    summary: "Update Mapping",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'DELETE',
    path: '/governance-os/mappings/{id}',
    summary: "Delete Mapping",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/mappings/bulk',
    summary: "Create Bulk Mappings",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/scenarios',
    summary: "Get All Scenarios",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/scenarios',
    summary: "Create Scenario",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/scenarios/{id}',
    summary: "Get Scenario By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'PUT',
    path: '/governance-os/scenarios/{id}',
    summary: "Update Scenario",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'DELETE',
    path: '/governance-os/scenarios/{id}',
    summary: "Delete Scenario",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/scenarios/{id}/activate',
    summary: "Activate Scenario",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/scenarios/simulate',
    summary: "Simulate Scenario",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/activations',
    summary: "Get Activation History",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/activations/{id}/deactivate',
    summary: "Deactivate Scenario",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/activations/{id}/progress',
    summary: "Get Scenario Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/recommend',
    summary: "Get Recommendations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/coverage/{projectId}',
    summary: "Get Coverage",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'POST',
    path: '/governance-os/coverage/{projectId}/refresh',
    summary: "Refresh Coverage",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/unified-view/{projectId}',
    summary: "Get Unified View",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/eligibility',
    summary: "Get Eligibility",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'GET',
    path: '/governance-os/preferences',
    summary: "Get Preferences",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
  {
    method: 'PUT',
    path: '/governance-os/preferences',
    summary: "Update Preferences",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Governance OS",
  },
];

// Intake Forms endpoints
export const intakeFormEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/intake/forms',
    summary: "Get All Intake Forms",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/forms',
    summary: "Create Intake Form",
    description: "The optional routing block turns on review routing for the form. Form responses carry the saved routing block.",
    requiresAuth: true,
    requestBody: {
      "routing": "object (optional, nullable)",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Invalid routing settings, or a reviewer who cannot review intake submissions" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/forms/{id}',
    summary: "Get Intake Form By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'PATCH',
    path: '/intake/forms/{id}',
    summary: "Update Intake Form",
    description: "Saving a routing block routes the form's pending submissions again. Form responses carry the saved routing block.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "routing": "object (optional, nullable)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid routing settings, or a reviewer who cannot review intake submissions" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'DELETE',
    path: '/intake/forms/{id}',
    summary: "Delete Intake Form",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/forms/{id}/archive',
    summary: "Archive Intake Form",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/forms/{id}/preview',
    summary: "Preview Form",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/routing/eligible-reviewers',
    summary: "Get Eligible Reviewers",
    description: "Users of the organization whose role can edit intake forms, as id, name, surname and email. Used to fill the reviewer pickers in the routing settings.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/forms/suggested-questions',
    summary: "Get L L M Suggested Questions",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/forms/field-guidance',
    summary: "Get Field Guidance",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/oversight',
    summary: "Get Intake Oversight",
    description: "Routing and review figures for the last 4, 8 or 12 weeks (weeks start Monday, UTC): totals by lane, weekly buckets, median hours to decision, redlines, second reviews, per-reviewer decisions, band kept, suggested risks accepted and up to 20 needs-attention rows. An empty period returns zero counts and null medians.",
    requiresAuth: true,
    parameters: [
      { name: 'weeks', in: 'query', type: 'integer', required: false, description: "The weeks" },
      { name: 'formId', in: 'query', type: 'integer', required: false, description: "Limit the figures to one form of the organization" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "weeks is not 4, 8 or 12, or formId is invalid" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden" },
      { status: 404, description: "Form not found in this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/submissions',
    summary: "Get Pending Submissions",
    description: "Each row also carries routing (lane, reason, score, threshold, closeCallMargin, routedAt, and escalation or secondReview when set), routingEnabled and laneReviewerIds (user ids who can decide the stored lane).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/submissions/stats',
    summary: "Get Submission Stats",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/submissions/by-entity/{entityType}/{entityId}',
    summary: "Get Submission By Entity",
    requiresAuth: true,
    parameters: [
      { name: 'entityType', in: 'path', type: 'string', required: true, description: "The entityType" },
      { name: 'entityId', in: 'path', type: 'integer', required: true, description: "The entityId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/submissions/{id}',
    summary: "Get Submission By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/submissions/{id}/preview',
    summary: "Get Submission Preview",
    description: "Also returns routing, routingEnabled, canDecide, decideBlockedReason, laneReviewers (id and name of the users who can decide) and isSeniorReviewer for the caller.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'PATCH',
    path: '/intake/submissions/{id}/risk-override',
    summary: "Override Submission Risk",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid band, or a band below the rule minimum (AI-scored submissions)" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/assessment/retry',
    summary: "Retry Failed Or Stalled Assessment Stages",
    description: "Queues the scoring and/or suggested-risk stages that failed or have been pending for over 10 minutes. Finished stages are never re-run. Pending submissions only.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 202, description: "Queued; body lists the stages" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden" },
      { status: 404, description: "Submission not found" },
      { status: 409, description: "Submission not pending, or nothing to retry" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/suggested-risks/accept-all',
    summary: "Accept All Suggested Risks",
    description: "Moves every suggested risk still in \"suggested\" to \"accepted\". Dismissed ones stay dismissed. The mitigation plan is optional, so none is skipped for lacking one; skipped stays in the response for compatibility. Returns { accepted, skipped }.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden" },
      { status: 404, description: "Submission not found" },
      { status: 409, description: "Submission not pending" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'PATCH',
    path: '/intake/submissions/{id}/suggested-risks/{suggestionId}',
    summary: "Update A Suggested Risk",
    description: "Edits, accepts, dismisses or restores one suggested risk on a pending submission. The mitigation plan is optional.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'suggestionId', in: 'path', type: 'string', required: true, description: "The suggestionId" },
    ],
    requestBody: {
      "state": "suggested | accepted | dismissed (optional)",
      "name": "string (optional)",
      "description": "string (optional)",
      "likelihood": "Rare | Unlikely | Possible | Likely | Almost Certain (optional)",
      "severity": "Negligible | Minor | Moderate | Major | Catastrophic (optional)",
      "mitigationPlan": "string (optional)",
      "implementationStrategy": "string (optional)",
      "deadline": "string (optional, nullable)",
      "modelRiskCategory": "Performance | Bias & Fairness | Security | Data Quality | Compliance (optional)",
      "modelRiskLevel": "Low | Medium | High | Critical (optional)",
    },
    responses: [
      { status: 200, description: "The updated suggestion" },
      { status: 400, description: "Invalid field, or nothing to update" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden" },
      { status: 404, description: "Submission or suggestion not found" },
      { status: 409, description: "Submission not pending" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/forms/{id}/submissions',
    summary: "Get Form Submissions",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/approve',
    summary: "Approve Submission",
    description: "With routing on, only a reviewer of the lane the approval would make true, or an Admin, can approve (403 otherwise). A standard-lane approval by a non-senior reviewer may be picked for a second review. Answers mapped to entity custom fields are written on the new entity in the approval transaction; custom_field:* keys in confirmedEntityData are ignored. The response data is the approved submission; POST /api/v1/intake-submissions/{id}/approve also reports the custom field values it could not write.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Routing is on and the caller may not decide this lane" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/reject',
    summary: "Reject Submission",
    description: "With routing on, only a reviewer of the stored lane, or an Admin, can reject (403 otherwise).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "rejectionReason": "string (optional)",
      "reason": "string (optional)",
      "suggestedFix": "string (optional)",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Routing is on and the caller may not decide this lane" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/escalate',
    summary: "Send Submission To Senior Review",
    description: "Moves a pending standard-lane submission to the senior lane with reason escalated. Re-routing leaves it there. Allowed for an Admin or a reviewer listed on the form. Returns the new routing.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "reason": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid id, or the reason is missing or longer than 1000 characters" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Caller is not an Admin or a reviewer of the form" },
      { status: 404, description: "Submission or form not found" },
      { status: 409, description: "Not pending, routing is off, not in the standard lane, or the submission changed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/second-review',
    summary: "Record Second Review",
    description: "Closes an open second review as agreed or missed. Allowed for a senior reviewer of the form or an Admin, never for the person who approved the submission. Does not change the approval or the entity it created. Returns the new routing.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "outcome": "agreed | missed (required)",
      "note": "string (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid id or outcome, a missed outcome without a note, or a note over 2000 characters" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Caller is not a senior reviewer of the form or an Admin, or approved the submission" },
      { status: 404, description: "Submission not found" },
      { status: 409, description: "The second review is not open, or it changed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/submissions/{id}/second-review/resolve',
    summary: "Resolve Missed Second Review",
    description: "Closes a missed second review once the follow-up is done. Same caller rules as recording a second review. Returns the new routing.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "note": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid id, or the note is missing or longer than 2000 characters" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Caller is not a senior reviewer of the form or an Admin, or approved the submission" },
      { status: 404, description: "Submission not found" },
      { status: 409, description: "The review is not missed, is already resolved, or changed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/public/captcha',
    summary: "Get Captcha",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/by-id/{publicId}/live-checks',
    summary: "Post Public Live Checks",
    description: "Runs AI checks for vague and conflicting answers on a public intake form. Unauthenticated; rate-limited per visitor and per form. Returns aiAvailable false when live checks are off or the form has no usable LLM key.",
    requiresAuth: false,
    parameters: [
      { name: 'publicId', in: 'path', type: 'string', required: true, description: "Public form id (hex)" },
    ],
    requestBody: {
      "data": "object (required)",
      "language": "string (optional)",
    },
    responses: [
      { status: 200, description: "data is { aiAvailable, hints, error? }. A failed model call is still a 200 with hints [] and error \"unavailable\"." },
      { status: 400, description: "data is not an object" },
      { status: 404, description: "Form not found or not active" },
      { status: 413, description: "Request body over 10 MB" },
      { status: 429, description: "Rate limit or form budget reached; see the Retry-After header" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/by-id/{publicId}/prefill',
    summary: "Post Public Prefill",
    description: "Suggests answers for empty questions from an uploaded vendor document (PDF or Word .docx). The file is not stored. Unauthenticated; rate-limited per visitor and per form.",
    requiresAuth: false,
    parameters: [
      { name: 'publicId', in: 'path', type: 'string', required: true, description: "Public form id (hex)" },
    ],
    requestBody: {
      "file": "string (required)",
      "data": "string (optional)",
      "language": "string (optional)",
    },
    responses: [
      { status: 200, description: "data is { fileName, suggestions }" },
      { status: 400, description: "Missing file, invalid data, or an unreadable multipart body (extra fields or files)" },
      { status: 404, description: "Form not found or prefill unavailable" },
      { status: 413, description: "File too large" },
      { status: 415, description: "Not a PDF or .docx file (extension, MIME type and content must match)" },
      { status: 422, description: "File could not be read" },
      { status: 429, description: "Rate limit or form budget reached; see the Retry-After header" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "Model call failed" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/{tenantSlug}/{formSlug}/live-checks',
    summary: "Post Public Live Checks",
    description: "Legacy slug URL for the live checks endpoint. Same behaviour as /intake/public/by-id/{publicId}/live-checks.",
    requiresAuth: false,
    parameters: [
      { name: 'tenantSlug', in: 'path', type: 'string', required: true, description: "The tenantSlug" },
      { name: 'formSlug', in: 'path', type: 'string', required: true, description: "The formSlug" },
    ],
    requestBody: {
      "data": "object (required)",
      "language": "string (optional)",
    },
    responses: [
      { status: 200, description: "data is { aiAvailable, hints, error? }. A failed model call is still a 200 with hints [] and error \"unavailable\"." },
      { status: 400, description: "data is not an object" },
      { status: 404, description: "Form not found or not active" },
      { status: 413, description: "Request body over 10 MB" },
      { status: 429, description: "Rate limit or form budget reached; see the Retry-After header" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/{tenantSlug}/{formSlug}/prefill',
    summary: "Post Public Prefill",
    description: "Legacy slug URL for the prefill endpoint. Same behaviour as /intake/public/by-id/{publicId}/prefill.",
    requiresAuth: false,
    parameters: [
      { name: 'tenantSlug', in: 'path', type: 'string', required: true, description: "The tenantSlug" },
      { name: 'formSlug', in: 'path', type: 'string', required: true, description: "The formSlug" },
    ],
    requestBody: {
      "file": "string (required)",
      "data": "string (optional)",
      "language": "string (optional)",
    },
    responses: [
      { status: 200, description: "data is { fileName, suggestions }" },
      { status: 400, description: "Missing file, invalid data, or an unreadable multipart body (extra fields or files)" },
      { status: 404, description: "Form not found or prefill unavailable" },
      { status: 413, description: "File too large" },
      { status: 415, description: "Not a PDF or .docx file (extension, MIME type and content must match)" },
      { status: 422, description: "File could not be read" },
      { status: 429, description: "Rate limit or form budget reached; see the Retry-After header" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "Model call failed" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/public/by-id/{publicId}',
    summary: "Get Public Form By Public Id",
    requiresAuth: false,
    parameters: [
      { name: 'publicId', in: 'path', type: 'integer', required: true, description: "The publicId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/by-id/{publicId}',
    summary: "Submit Public Form By Public Id",
    requiresAuth: false,
    parameters: [
      { name: 'publicId', in: 'path', type: 'integer', required: true, description: "The publicId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'GET',
    path: '/intake/public/{tenantSlug}/{formSlug}',
    summary: "Get Public Form",
    requiresAuth: false,
    parameters: [
      { name: 'tenantSlug', in: 'path', type: 'string', required: true, description: "The tenantSlug" },
      { name: 'formSlug', in: 'path', type: 'string', required: true, description: "The formSlug" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
  {
    method: 'POST',
    path: '/intake/public/{tenantSlug}/{formSlug}',
    summary: "Submit Public Form",
    requiresAuth: false,
    parameters: [
      { name: 'tenantSlug', in: 'path', type: 'string', required: true, description: "The tenantSlug" },
      { name: 'formSlug', in: 'path', type: 'string', required: true, description: "The formSlug" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Intake Forms",
  },
];

// Integrations endpoints
export const integrationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/slackWebhooks',
    summary: "Get All Slack Webhooks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'POST',
    path: '/slackWebhooks',
    summary: "Create New Slack Webhook",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'GET',
    path: '/slackWebhooks/{id}',
    summary: "Get Slack Webhook By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'PATCH',
    path: '/slackWebhooks/{id}',
    summary: "Update Slack Webhook By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'DELETE',
    path: '/slackWebhooks/{id}',
    summary: "Delete Slack Webhook By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'POST',
    path: '/slackWebhooks/{id}/send',
    summary: "Send Slack Message",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'GET',
    path: '/integrations/github/token',
    summary: "Get Git Hub Token Status Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'POST',
    path: '/integrations/github/token',
    summary: "Save Git Hub Token Controller",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'DELETE',
    path: '/integrations/github/token',
    summary: "Delete Git Hub Token Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
  {
    method: 'POST',
    path: '/integrations/github/token/test',
    summary: "Test Git Hub Token Controller",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Integrations",
  },
];

// Internal endpoints
export const internalEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/internal/ai-gateway/notify',
    summary: "AI Gateway notification callback",
    requiresAuth: false,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Internal",
  },
  {
    method: 'GET',
    path: '/internal/observability-config',
    summary: "Anonymous",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Internal",
  },
];

// Invitations endpoints
export const invitationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/invitations',
    summary: "Get Invitations",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Invitations",
  },
  {
    method: 'DELETE',
    path: '/invitations/{id}',
    summary: "Revoke Invitation",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Invitations",
  },
  {
    method: 'POST',
    path: '/invitations/{id}/resend',
    summary: "Resend Invitation",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Invitations",
  },
];

// ISO 27001 endpoints
export const iso27001Endpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/iso-27001/clauses',
    summary: "Get All Clauses",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/clauses/struct/byProjectId/{id}',
    summary: "Get All Clauses Struct For Project",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexes',
    summary: "Get All Annexes",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexes/struct/byProjectId/{id}',
    summary: "Get All Annexes Struct For Project",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/clauses/byProjectId/{id}',
    summary: "Get Clauses By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'DELETE',
    path: '/iso-27001/clauses/byProjectId/{id}',
    summary: "Delete Management System Clauses",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexes/byProjectId/{id}',
    summary: "Get Annexes By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'DELETE',
    path: '/iso-27001/annexes/byProjectId/{id}',
    summary: "Delete Reference Controls",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/subClauses/byClauseId/{id}',
    summary: "Get Sub Clauses By Clause Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexControls/byAnnexId/{id}',
    summary: "Get Annex Controls By Annex Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/subClause/byId/{id}',
    summary: "Get Sub Clause By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexControl/byId/{id}',
    summary: "Get Annex Control By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/clauses/progress/{id}',
    summary: "Get Project Clauses Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexes/progress/{id}',
    summary: "Get Project Annxes Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/all/clauses/progress',
    summary: "Get All Projects Clauses Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/all/annexes/progress',
    summary: "Get All Projects Annxes Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/clauses/assignments/{id}',
    summary: "Get Project Clauses Assignments",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'GET',
    path: '/iso-27001/annexes/assignments/{id}',
    summary: "Get Project Annexes Assignments",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'PATCH',
    path: '/iso-27001/saveClauses/{id}',
    summary: "Save Clauses",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
  {
    method: 'PATCH',
    path: '/iso-27001/saveAnnexes/{id}',
    summary: "Save Annexes",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 27001",
  },
];

// ISO 42001 endpoints
export const iso42001Endpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/iso-42001/clauses',
    summary: "Get All Clauses",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/clauses/struct/byProjectId/{id}',
    summary: "Get All Clauses Struct For Project",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexes',
    summary: "Get All Annexes",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexes/struct/byProjectId/{id}',
    summary: "Get All Annexes Struct For Project",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/clauses/byProjectId/{id}',
    summary: "Get Clauses By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'DELETE',
    path: '/iso-42001/clauses/byProjectId/{id}',
    summary: "Delete Management System Clauses",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexes/byProjectId/{id}',
    summary: "Get Annexes By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'DELETE',
    path: '/iso-42001/annexes/byProjectId/{id}',
    summary: "Delete Reference Controls",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/subClauses/byClauseId/{id}',
    summary: "Get Sub Clauses By Clause Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexCategories/byAnnexId/{id}',
    summary: "Get Annex Categories By Annex Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/subClause/byId/{id}',
    summary: "Get Sub Clause By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/subclauses/{id}/risks',
    summary: "Get Sub Clause Risks",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexCategories/{id}/risks',
    summary: "Get Annex Category Risks",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexCategory/byId/{id}',
    summary: "Get Annex Category By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/clauses/progress/{id}',
    summary: "Get Project Clauses Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexes/progress/{id}',
    summary: "Get Project Annxes Progress",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/all/clauses/progress',
    summary: "Get All Projects Clauses Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/all/annexes/progress',
    summary: "Get All Projects Annxes Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/clauses/assignments/{id}',
    summary: "Get Project Clauses Assignments",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'GET',
    path: '/iso-42001/annexes/assignments/{id}',
    summary: "Get Project Annexes Assignments",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'PATCH',
    path: '/iso-42001/saveClauses/{id}',
    summary: "Save Clauses",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
  {
    method: 'PATCH',
    path: '/iso-42001/saveAnnexes/{id}',
    summary: "Save Annexes",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "ISO 42001",
  },
];

// LLM Evals endpoints
export const llmEvalsEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/deepeval/playground/chat',
    summary: "Provider",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
  {
    method: 'GET',
    path: '/evaluation-llm-keys',
    summary: "Get All Evaluation LLM Keys",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
  {
    method: 'POST',
    path: '/evaluation-llm-keys',
    summary: "Add Evaluation LLM Key",
    description: "Requires role: Admin",
    requiresAuth: true,
    requestBody: {
      "provider": "openai | anthropic | google | xai | mistral | huggingface (required)",
      "apiKey": "string (required)",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
  {
    method: 'POST',
    path: '/evaluation-llm-keys/verify',
    summary: "Verify Evaluation LLM Key",
    description: "Requires role: Admin",
    requiresAuth: true,
    requestBody: {
      "provider": "openai | anthropic | google | xai | mistral | huggingface | openrouter (required)",
      "apiKey": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
  {
    method: 'DELETE',
    path: '/evaluation-llm-keys/{provider}',
    summary: "Delete Evaluation LLM Key",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'provider', in: 'path', type: 'string', required: true, description: "The provider" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
  {
    method: 'GET',
    path: '/evaluation-llm-keys/internal/decrypted',
    summary: "Eval Keys Retired",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Evals",
  },
];

// LLM Keys endpoints
export const llmKeyEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/llm-keys',
    summary: "Get L L M Keys",
    description: "Callers without the llmKeys.admin permission get custom_headers as null and, for Custom providers, only the origin (scheme and host) of the URL. The API key itself is never returned.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
  {
    method: 'POST',
    path: '/llm-keys',
    summary: "Create L L M Key",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
  {
    method: 'GET',
    path: '/llm-keys/status',
    summary: "Get L L M Key Status",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
  {
    method: 'GET',
    path: '/llm-keys/{name}',
    summary: "Get L L M Key",
    description: "Callers without the llmKeys.admin permission get custom_headers as null and, for Custom providers, only the origin (scheme and host) of the URL. The API key itself is never returned.",
    requiresAuth: true,
    parameters: [
      { name: 'name', in: 'path', type: 'string', required: true, description: "The name" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
  {
    method: 'PATCH',
    path: '/llm-keys/{id}',
    summary: "Update L L M Key",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
  {
    method: 'DELETE',
    path: '/llm-keys/{id}',
    summary: "Delete L L M Key",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "LLM Keys",
  },
];

// Mcp endpoints
export const mcpEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/mcp',
    summary: "Rejected (use POST)",
    description: "Always returns 405. Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 405, description: "Method not allowed: this server has no event stream, use POST" },
    ],
    tag: "Mcp",
  },
  {
    method: 'POST',
    path: '/mcp',
    summary: "MCP JSON-RPC request",
    description: "Stateless MCP endpoint for the super admin tools. Send a JSON-RPC message in the body; the reply is plain JSON, not an SSE stream. Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "JSON-RPC response" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mcp",
  },
  {
    method: 'DELETE',
    path: '/mcp',
    summary: "Rejected (stateless server)",
    description: "Always returns 405. Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 405, description: "Method not allowed: there is no session to end" },
    ],
    tag: "Mcp",
  },
];

// MCP sign-in endpoints
export const mcpSigninEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/.well-known/oauth-protected-resource/api/mcp',
    summary: "Get Protected Resource Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "MCP sign-in",
  },
  {
    method: 'GET',
    path: '/.well-known/oauth-authorization-server/api/v1/oauth',
    summary: "Get Authorization Server Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "MCP sign-in",
  },
  {
    method: 'GET',
    path: '/.well-known/oauth-protected-resource',
    summary: "Get Protected Resource Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "MCP sign-in",
  },
  {
    method: 'GET',
    path: '/.well-known/oauth-authorization-server',
    summary: "Get Authorization Server Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "MCP sign-in",
  },
];

// Model Inventory endpoints
export const modelInventoryEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/modelInventory',
    summary: "Get all model inventories",
    description: "Returns every model inventory record belonging to the caller's organization, ordered by created_at DESC, id ASC. Each record includes its associated project and framework IDs.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "List of model inventories (may be empty)" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'POST',
    path: '/modelInventory',
    summary: "Create a new model inventory",
    description: "Creates a model inventory record, links it to the supplied project and framework IDs, records a change-history entry, fires any \"model_added\" automations, and notifies the approver (if set).",
    requiresAuth: true,
    requestBody: {
      "(schema)": "ModelInventoryCreateRequest",
    },
    responses: [
      { status: 201, description: "Model inventory created" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventory/evaluations',
    summary: "Get All Model Evaluations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventory/{id}/evaluations',
    summary: "Get Model Evaluations",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventory/{id}',
    summary: "Get a model inventory by ID",
    description: "Returns a single model inventory record with its associated project and framework IDs. Returns 204 if the record does not exist.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Model inventory ID" },
    ],
    responses: [
      { status: 200, description: "Model inventory found" },
      { status: 204, description: "No model inventory found for the given ID" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'PATCH',
    path: '/modelInventory/{id}',
    summary: "Update a model inventory by ID",
    description: "Partially updates a model inventory record. All body fields are optional; only provided fields are changed. Project and framework associations can be replaced or cleared. Fires \"model_updated\" automations and notifies a new approver if changed.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Model inventory ID" },
    ],
    requestBody: {
      "(schema)": "ModelInventoryUpdateRequest",
    },
    responses: [
      { status: 200, description: "Model inventory updated" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 404, description: "Model inventory not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'DELETE',
    path: '/modelInventory/{id}',
    summary: "Delete a model inventory by ID",
    description: "Deletes a model inventory record and its project/framework associations. Optionally deletes linked model risks when deleteRisks=true. Records deletion in change history and fires \"model_deleted\" automations.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Model inventory ID" },
      { name: 'deleteRisks', in: 'query', type: 'string', required: false, description: "When \"true\", also deletes associated rows from the model_risks table.\n" },
    ],
    responses: [
      { status: 200, description: "Model inventory deleted" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 403, description: "The model has a saved approver and the caller is neither that approver nor an Admin" },
      { status: 404, description: "Model inventory not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventory/by-projectId/{projectId}',
    summary: "Get model inventories by project ID",
    description: "Returns all model inventories associated with a project (via the model_inventories_projects_frameworks join table where framework_id IS NULL). Non-numeric project IDs return an empty array.",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "Project ID (integer). Non-numeric values return an empty array." },
    ],
    responses: [
      { status: 200, description: "List of model inventories for the project (may be empty)" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventory/by-frameworkId/{frameworkId}',
    summary: "Get model inventories by framework ID",
    description: "Returns all model inventories associated with a framework (via the model_inventories_projects_frameworks join table where framework_id matches).",
    requiresAuth: true,
    parameters: [
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "Framework ID" },
    ],
    responses: [
      { status: 200, description: "List of model inventories for the framework (may be empty)" },
      { status: 401, description: "Missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventoryHistory/timeseries',
    summary: "Get Timeseries",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'GET',
    path: '/modelInventoryHistory/current-counts',
    summary: "Get Current Counts",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
  {
    method: 'POST',
    path: '/modelInventoryHistory/snapshot',
    summary: "Create Snapshot",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Inventory",
  },
];

// Model Risks endpoints
export const modelRiskEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/modelRisks',
    summary: "Get All Model Risks",
    requiresAuth: true,
    parameters: [
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
  {
    method: 'POST',
    path: '/modelRisks',
    summary: "Create New Model Risk",
    requiresAuth: true,
    requestBody: {
      "(schema)": "ModelRiskInput",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
  {
    method: 'GET',
    path: '/modelRisks/{id}',
    summary: "Get Model Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
  {
    method: 'PUT',
    path: '/modelRisks/{id}',
    summary: "Update Model Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "(schema)": "ModelRiskInput",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
  {
    method: 'PATCH',
    path: '/modelRisks/{id}',
    summary: "Update Model Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "(schema)": "ModelRiskInput",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
  {
    method: 'DELETE',
    path: '/modelRisks/{id}',
    summary: "Delete Model Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Model Risks",
  },
];

// Mrm endpoints
export const mrmEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/mrm/tiering',
    summary: "Get Fleet Tiering",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PUT',
    path: '/mrm/models/{modelId}/tier',
    summary: "Assign Model Tier",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/validations',
    summary: "Get Validations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/models/{modelId}/validations',
    summary: "Create Validation",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PATCH',
    path: '/mrm/validations/{id}',
    summary: "Update Validation",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/validations/{id}/signoff',
    summary: "Signoff Validation",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/findings',
    summary: "Get Findings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/validations/{validationId}/findings',
    summary: "Create Finding",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PATCH',
    path: '/mrm/findings/{id}',
    summary: "Update Finding",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/models/{modelId}/roles',
    summary: "Get Model Roles",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PUT',
    path: '/mrm/models/{modelId}/roles',
    summary: "Set Model Roles",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/ingestion-tokens',
    summary: "Get Ingestion Tokens",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/ingestion-tokens',
    summary: "Create Ingestion Token",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/ingestion-tokens/{id}/rotate',
    summary: "Rotate Ingestion Token",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/ingestion-tokens/{id}/revoke',
    summary: "Revoke Ingestion Token",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/thresholds',
    summary: "Get Thresholds",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/models/{modelId}/thresholds',
    summary: "Create Threshold",
    description: "op: gte is a floor (breach below value_num), lte a ceiling (breach above it), gt breaches above value_num and lt below it.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PATCH',
    path: '/mrm/thresholds/{id}',
    summary: "Update Threshold",
    description: "op: gte is a floor (breach below value_num), lte a ceiling (breach above it), gt breaches above value_num and lt below it.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'DELETE',
    path: '/mrm/thresholds/{id}',
    summary: "Delete Threshold",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/metric-keys',
    summary: "Get Metric Keys",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/metric-keys',
    summary: "Create Metric Key",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/models/{modelId}/monitoring',
    summary: "Get Model Monitoring",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/models/{modelId}/monitoring/trend',
    summary: "Get Metric Trend",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/models/{modelId}/monitoring/breaches',
    summary: "Get Breach History",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/models/{modelId}/request-revalidation',
    summary: "Request Revalidation",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/models/{modelId}/revalidation-events',
    summary: "Get Revalidation Events",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/revalidation/sweep',
    summary: "Run Revalidation Sweep For Org",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/attestation/summary',
    summary: "Get Attestation Summary Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/attestation/report',
    summary: "Generate Attestation Report Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'GET',
    path: '/mrm/settings',
    summary: "Get Mrm Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'PUT',
    path: '/mrm/settings',
    summary: "Update Mrm Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
  {
    method: 'POST',
    path: '/mrm/models/{externalModelKey}/metrics',
    summary: "Ingest Metrics",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Mrm",
  },
];

// NIST AI RMF endpoints
export const nistAiRmfEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/nist-ai-rmf/functions',
    summary: "Get All N I S T A I R M Ffunctions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/functions/{id}',
    summary: "Get N I S T A I R M Ffunction By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/categories/{title}',
    summary: "Get All N I S T A I R M F Categories Byfunction Id",
    requiresAuth: true,
    parameters: [
      { name: 'title', in: 'path', type: 'string', required: true, description: "The title" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/subcategories/byId/{id}',
    summary: "Get N I S T A I R M F Subcategory By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/subcategories/{id}/risks',
    summary: "Get N I S T A I R M F Subcategory Risks",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/subcategories/{categoryId}/{title}',
    summary: "Get All N I S T A I R M F Subcategories Bycategory Id Andtitle",
    requiresAuth: true,
    parameters: [
      { name: 'categoryId', in: 'path', type: 'integer', required: true, description: "The categoryId" },
      { name: 'title', in: 'path', type: 'string', required: true, description: "The title" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'PATCH',
    path: '/nist-ai-rmf/subcategories/{id}',
    summary: "Update N I S T A I R M F Subcategory By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'PATCH',
    path: '/nist-ai-rmf/subcategories/{id}/status',
    summary: "Update N I S T A I R M F Subcategory Status",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/progress',
    summary: "Get N I S T A I R M F Progress",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/progress-by-function',
    summary: "Get N I S T A I R M F Progress By Function",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/assignments',
    summary: "Get N I S T A I R M F Assignments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/assignments-by-function',
    summary: "Get N I S T A I R M F Assignments By Function",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/status-breakdown',
    summary: "Get N I S T A I R M F Status Breakdown",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
  {
    method: 'GET',
    path: '/nist-ai-rmf/overview',
    summary: "Get N I S T A I R M F Overview",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "NIST AI RMF",
  },
];

// Notes endpoints
export const noteEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/notes',
    summary: "Get Notes",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notes",
  },
  {
    method: 'POST',
    path: '/notes',
    summary: "Create Note",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notes",
  },
  {
    method: 'PUT',
    path: '/notes/{id}',
    summary: "Update Note",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notes",
  },
  {
    method: 'DELETE',
    path: '/notes/{id}',
    summary: "Delete Note",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notes",
  },
];

// Notifications endpoints
export const notificationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/notifications/stream',
    summary: "Stream Notifications",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'GET',
    path: '/notifications',
    summary: "Get Notifications",
    description: "Legacy list: a plain array, newest first. Use GET /v1/notifications for pages with a total.",
    requiresAuth: true,
    parameters: [
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Number of notifications to return (default 50, max 1000)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Number of rows to skip" },
      { name: 'is_read', in: 'query', type: 'boolean', required: false, description: "Filter by read state" },
      { name: 'type', in: 'query', type: 'string', required: false, description: "Filter by notification type" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'GET',
    path: '/notifications/summary',
    summary: "Get Notification Summary",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'GET',
    path: '/notifications/unread-count',
    summary: "Get Unread Count",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'PATCH',
    path: '/notifications/read-all',
    summary: "Mark All As Read",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'PATCH',
    path: '/notifications/{id}/read',
    summary: "Mark As Read",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'DELETE',
    path: '/notifications/{id}',
    summary: "Delete Notification",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Notifications",
  },
  {
    method: 'GET',
    path: '/v1/notifications',
    summary: "Get one page of notifications",
    description: "One page of the signed-in user's notifications with the total, newest first.",
    requiresAuth: true,
    parameters: [
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Page size (default 50, max 100)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Number of rows to skip" },
      { name: 'is_read', in: 'query', type: 'boolean', required: false, description: "Filter by read state" },
      { name: 'type', in: 'query', type: 'string', required: false, description: "Filter by notification type" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Notifications",
  },
];

// Observability endpoints
export const observabilityEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/observability/metrics',
    summary: "Get Metrics",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Observability",
  },
  {
    method: 'GET',
    path: '/observability/traces',
    summary: "Get Traces",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Observability",
  },
  {
    method: 'GET',
    path: '/observability/traces/{id}',
    summary: "Get Trace Detail",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Observability",
  },
  {
    method: 'GET',
    path: '/observability/costs',
    summary: "Get Costs",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Observability",
  },
  {
    method: 'GET',
    path: '/observability/performance',
    summary: "Get Performance",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Observability",
  },
];

// Organizations endpoints
export const organizationEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/organizations/exists',
    summary: "Get Organizations Exists",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Organizations",
  },
  {
    method: 'GET',
    path: '/organizations/{id}',
    summary: "Get Organization By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Organizations",
  },
  {
    method: 'PATCH',
    path: '/organizations/{id}',
    summary: "Update Organization By Id",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Organizations",
  },
  {
    method: 'POST',
    path: '/organizations',
    summary: "Create Organization",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Organizations",
  },
  {
    method: 'PATCH',
    path: '/organizations/{id}/onboarding-status',
    summary: "Update Onboarding Status",
    description: "Requires role: Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Organizations",
  },
];

// Policies endpoints
export const policyEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/policies/import/docx',
    summary: "Import DOCX and convert to HTML",
    description: "Uploads a .docx file (max 10 MB) and converts it to HTML suitable for the policy content editor. Returns the converted HTML and any conversion warnings.",
    requiresAuth: true,
    requestBody: {
      "file": "string (required)",
    },
    responses: [
      { status: 200, description: "DOCX converted to HTML successfully" },
      { status: 400, description: "Bad request — no file uploaded or invalid file type" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'PATCH',
    path: '/policies/bulk',
    summary: "Unknown",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies',
    summary: "Get all policies",
    description: "Returns all policies for the authenticated user's organization, including assigned reviewer IDs.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "List of policies retrieved successfully" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'POST',
    path: '/policies',
    summary: "Create a new policy",
    description: "Creates a new policy. The author_id and last_updated_by are set from the JWT token automatically.",
    requiresAuth: true,
    requestBody: {
      "(schema)": "PolicyCreateRequest",
    },
    responses: [
      { status: 201, description: "Policy created successfully" },
      { status: 500, description: "No description" },
      { status: 503, description: "Service unavailable — policy creation failed" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/tags',
    summary: "Get available policy tags",
    description: "Returns the static list of allowed policy tags.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "List of available tags" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/{id}/export/pdf',
    summary: "Export policy as PDF",
    description: "Generates and downloads the policy as a PDF file.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "PDF file stream" },
      { status: 400, description: "Invalid policy ID" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/{id}/export/docx',
    summary: "Export policy as DOCX",
    description: "Generates and downloads the policy as a DOCX file.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "DOCX file stream" },
      { status: 400, description: "Invalid policy ID" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/{id}',
    summary: "Get policy by ID",
    description: "Returns a single policy by its ID, including assigned reviewer IDs.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Policy retrieved successfully" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'PUT',
    path: '/policies/{id}',
    summary: "Update a policy",
    description: "Updates an existing policy. Only provided fields are updated. The last_updated_by and last_updated_at are set automatically from the JWT token. If assigned_reviewer_ids is provided, the reviewer list is fully replaced.",
    requiresAuth: true,
    requestBody: {
      "(schema)": "PolicyUpdateRequest",
    },
    responses: [
      { status: 202, description: "Policy updated successfully" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'DELETE',
    path: '/policies/{id}',
    summary: "Delete a policy by ID",
    description: "Permanently deletes a policy and its associated reviewer mappings (via CASCADE).",
    requiresAuth: true,
    responses: [
      { status: 202, description: "Policy deleted successfully" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'POST',
    path: '/policies/{id}/review/request',
    summary: "Request review for a policy",
    description: "**Deprecated.** Sunset: not before v2.7.0. Submit with POST /v1/policies/{id}/submit-for-approval and decide through the approval requests endpoints (/approval-requests), or, when the organization has no policy approval workflow, an Admin approves with POST /v1/policies/{id}/approve.  Sets the policy review status to pending_review and sends in-app notifications to each specified reviewer.",
    requiresAuth: true,
    requestBody: {
      "reviewer_ids": "array (required)",
      "message": "string (optional)",
    },
    responses: [
      { status: 200, description: "Review requested successfully; returns the updated policy" },
      { status: 400, description: "Invalid policy ID or missing reviewer_ids" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'PUT',
    path: '/policies/{id}/review/approve',
    summary: "Approve a policy review",
    description: "**Deprecated.** Sunset: not before v2.7.0. Submit with POST /v1/policies/{id}/submit-for-approval and decide through the approval requests endpoints (/approval-requests), or, when the organization has no policy approval workflow, an Admin approves with POST /v1/policies/{id}/approve.  Sets the policy review status to approved and sends an in-app notification to the policy author.",
    requiresAuth: true,
    requestBody: {
      "comment": "string (optional)",
    },
    responses: [
      { status: 200, description: "Policy review approved; returns the updated policy" },
      { status: 400, description: "Invalid policy ID" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'PUT',
    path: '/policies/{id}/review/reject',
    summary: "Reject a policy review (request changes)",
    description: "**Deprecated.** Sunset: not before v2.7.0. Submit with POST /v1/policies/{id}/submit-for-approval and decide through the approval requests endpoints (/approval-requests), or, when the organization has no policy approval workflow, an Admin approves with POST /v1/policies/{id}/approve.  Sets the policy review status to changes_requested and sends an in-app notification to the policy author. A comment is required.",
    requiresAuth: true,
    requestBody: {
      "comment": "string (required)",
    },
    responses: [
      { status: 200, description: "Policy review rejected; returns the updated policy" },
      { status: 400, description: "Invalid policy ID or missing comment" },
      { status: 404, description: "No description" },
      { status: 500, description: "No description" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/folders/{folderId}/policies',
    summary: "Get Policies In Folder",
    requiresAuth: true,
    parameters: [
      { name: 'folderId', in: 'path', type: 'integer', required: true, description: "The folderId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policies/{id}/folders',
    summary: "Get Policy Folders",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'PATCH',
    path: '/policies/{id}/folders',
    summary: "Update Policy Folders",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policy-linked',
    summary: "Get All Linked Objects",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'GET',
    path: '/policy-linked/{policyId}/linked-objects',
    summary: "Get Linked Objects For Policy",
    requiresAuth: true,
    parameters: [
      { name: 'policyId', in: 'path', type: 'integer', required: true, description: "The policyId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'POST',
    path: '/policy-linked/{policyId}/linked-objects',
    summary: "Create Linked Object For Policy",
    requiresAuth: true,
    parameters: [
      { name: 'policyId', in: 'path', type: 'integer', required: true, description: "The policyId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'DELETE',
    path: '/policy-linked/{policyId}/linked-objects',
    summary: "Delete Linked Object For Policy",
    requiresAuth: true,
    parameters: [
      { name: 'policyId', in: 'path', type: 'integer', required: true, description: "The policyId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'DELETE',
    path: '/policy-linked/risk/{riskId}/unlink-all',
    summary: "Unlink Risk From All Policies",
    requiresAuth: true,
    parameters: [
      { name: 'riskId', in: 'path', type: 'integer', required: true, description: "The riskId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
  {
    method: 'DELETE',
    path: '/policy-linked/evidence/{evidenceId}/unlink-all',
    summary: "Unlink Evidence From All Policies",
    requiresAuth: true,
    parameters: [
      { name: 'evidenceId', in: 'path', type: 'integer', required: true, description: "The evidenceId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Policies",
  },
];

// Post-Market Monitoring endpoints
export const postMarketMonitoringEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/pmm/config/{projectId}',
    summary: "Get Config By Project Id",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/config',
    summary: "Create Config",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'PUT',
    path: '/pmm/config/{configId}',
    summary: "Update Config",
    requiresAuth: true,
    parameters: [
      { name: 'configId', in: 'path', type: 'integer', required: true, description: "The configId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'DELETE',
    path: '/pmm/config/{configId}',
    summary: "Delete Config",
    requiresAuth: true,
    parameters: [
      { name: 'configId', in: 'path', type: 'integer', required: true, description: "The configId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/config/{configId}/questions',
    summary: "Get Questions",
    requiresAuth: true,
    parameters: [
      { name: 'configId', in: 'path', type: 'integer', required: true, description: "The configId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/config/{configId}/questions',
    summary: "Add Question",
    requiresAuth: true,
    parameters: [
      { name: 'configId', in: 'path', type: 'integer', required: true, description: "The configId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/org/questions',
    summary: "Get Questions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'PUT',
    path: '/pmm/questions/{questionId}',
    summary: "Update Question",
    requiresAuth: true,
    parameters: [
      { name: 'questionId', in: 'path', type: 'integer', required: true, description: "The questionId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'DELETE',
    path: '/pmm/questions/{questionId}',
    summary: "Delete Question",
    requiresAuth: true,
    parameters: [
      { name: 'questionId', in: 'path', type: 'integer', required: true, description: "The questionId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/questions/reorder',
    summary: "Reorder Questions",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/active-cycle/{projectId}',
    summary: "Get Active Cycle",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/cycles/{cycleId}',
    summary: "Get Cycle By Id",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/cycles/{cycleId}/responses',
    summary: "Get Responses",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/cycles/{cycleId}/responses',
    summary: "Save Responses",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/cycles/{cycleId}/submit',
    summary: "Submit Cycle",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/cycles/{cycleId}/flag',
    summary: "Flag Concern",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/reports',
    summary: "Get Reports",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'GET',
    path: '/pmm/reports/{reportId}/download',
    summary: "Download Report",
    requiresAuth: true,
    parameters: [
      { name: 'reportId', in: 'path', type: 'integer', required: true, description: "The reportId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/cycles/{cycleId}/reassign',
    summary: "Reassign Stakeholder",
    requiresAuth: true,
    parameters: [
      { name: 'cycleId', in: 'path', type: 'integer', required: true, description: "The cycleId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "User must be a member of this organization" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
  {
    method: 'POST',
    path: '/pmm/projects/{projectId}/start-cycle',
    summary: "Start New Cycle",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Post-Market Monitoring",
  },
];

// Projects endpoints
export const projectEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/projects',
    summary: "Get all projects",
    description: "Returns all projects visible to the authenticated user. Admins and SuperAdmins see all projects in the organization; other roles see only projects they own or are members of.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "List of projects retrieved successfully" },
      { status: 401, description: "Unauthorized — missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'POST',
    path: '/projects',
    summary: "Create a new project (use case)",
    description: "Creates a new project with associated members and frameworks. If an approval_workflow_id is provided, framework creation is deferred until the approval request is approved.",
    requiresAuth: true,
    requestBody: {
      "(schema)": "CreateProjectRequest",
    },
    responses: [
      { status: 201, description: "Project created successfully" },
      { status: 400, description: "Validation error" },
      { status: 403, description: "Business logic error (e.g. framework not allowed)" },
      { status: 500, description: "Internal server error" },
      { status: 503, description: "Service unavailable — project creation returned null" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/calculateProjectRisks/{id}',
    summary: "Calculate project risk distribution",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Risk calculations returned" },
      { status: 204, description: "No risk data available" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/calculateVendorRisks/{id}',
    summary: "Calculate vendor risk distribution",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Vendor risk calculations returned" },
      { status: 204, description: "No vendor risk data available" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/{id}',
    summary: "Get a project by ID",
    description: "Returns a single project with its frameworks, owner name, members, and approval status.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Project found" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'PATCH',
    path: '/projects/{id}',
    summary: "Update a project by ID",
    description: "Partially updates a project and its member list. Only provided fields are updated.",
    requiresAuth: true,
    requestBody: {
      "(schema)": "UpdateProjectRequest",
    },
    responses: [
      { status: 202, description: "Project updated successfully" },
      { status: 400, description: "Validation error" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Business logic error" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'DELETE',
    path: '/projects/{id}',
    summary: "Delete a project by ID",
    description: "Deletes a project and its dependent entities (files, members, framework data, risk links). Its risks stay in the register and are never archived here. An active risk left with no use case link is visible to everyone in the organization; to archive those risks in the same transaction and keep them private, use DELETE /api/v1/projects/{id} with archive_risks_linked_only_here=true.",
    requiresAuth: true,
    responses: [
      { status: 202, description: "Project deleted successfully" },
      { status: 400, description: "The project holds EU AI Act (organization) while a use case has EU AI Act" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/stats/{id}',
    summary: "Get project statistics by ID",
    requiresAuth: true,
    responses: [
      { status: 202, description: "Project stats retrieved" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/complainces/{projid}',
    summary: "Get compliance data for a project",
    requiresAuth: true,
    parameters: [
      { name: 'projid', in: 'path', type: 'integer', required: true, description: "The project ID" },
    ],
    responses: [
      { status: 200, description: "Compliance data returned" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/compliance/progress/{id}',
    summary: "Get compliance progress for a single project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Compliance progress returned" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/assessment/progress/{id}',
    summary: "Get assessment progress for a single project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Assessment progress returned" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/{id}/eu-ai-act-classification',
    summary: "Get Use Case Classification",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'POST',
    path: '/projects/{id}/eu-ai-act-classification',
    summary: "Classify Use Case",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/all/compliance/progress',
    summary: "Get compliance progress across all projects",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Aggregated compliance progress returned" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "No projects found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'GET',
    path: '/projects/all/assessment/progress',
    summary: "Get assessment progress across all projects",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Aggregated assessment progress returned" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "No projects found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
  {
    method: 'PATCH',
    path: '/projects/{id}/status',
    summary: "Update project status",
    requiresAuth: true,
    requestBody: {
      "status": "ProjectStatus (required)",
    },
    responses: [
      { status: 200, description: "Project status updated successfully" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Projects",
  },
];

// Project Risks endpoints
export const projectRiskEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/projectRisks',
    summary: "Get All Risks",
    requiresAuth: true,
    parameters: [
      { name: 'filter', in: 'query', type: 'string', required: false, description: "Filter by soft-delete state." },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'POST',
    path: '/projectRisks',
    summary: "Create Risk",
    requiresAuth: true,
    requestBody: {
      "(schema)": "ProjectRiskInput",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Only the risk's approver or an Admin can change its approval." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'GET',
    path: '/projectRisks/by-projid/{id}',
    summary: "Get Risks By Project",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'string', required: true, description: "The id" },
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'GET',
    path: '/projectRisks/by-frameworkid/{id}',
    summary: "Get Risks By Framework",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'GET',
    path: '/projectRisks/{id}',
    summary: "Get Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'PUT',
    path: '/projectRisks/{id}',
    summary: "Update Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "(schema)": "ProjectRiskInput",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Only the risk's approver or an Admin can change its approval." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'DELETE',
    path: '/projectRisks/{id}',
    summary: "Delete Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'PATCH',
    path: '/projectRisks/bulk',
    summary: "Bulk Update Project Risks",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Project Risks",
  },
  {
    method: 'POST',
    path: '/projectRisks/suggest-ai',
    summary: "Suggest Risks With AI",
    description: "Read-only: the org-configured LLM returns matching entries from the built-in MIT and IBM risk catalogs plus free-form suggested risks for the use case of the project. Nothing is persisted. Rate limited to 10 requests per hour per user.",
    requiresAuth: true,
    requestBody: {
      "projectId": "integer (required)",
      "technologySummary": "string (optional)",
      "llmKeyId": "integer (optional)",
    },
    responses: [
      { status: 200, description: "Suggestions generated" },
      { status: 400, description: "Invalid request, or no LLM keys configured for the organization" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Project not found" },
      { status: 429, description: "Rate limit exceeded (10 requests per hour per user)" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "The configured AI provider rejected or failed the request" },
    ],
    tag: "Project Risks",
  },
];

// Quantitative Risks endpoints
export const quantitativeRiskEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/quantitative-risks/portfolio/org',
    summary: "Get Org Portfolio",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
  {
    method: 'GET',
    path: '/quantitative-risks/portfolio/project/{projectId}',
    summary: "Get Project Portfolio",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The projectId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
  {
    method: 'GET',
    path: '/quantitative-risks/portfolio/trend',
    summary: "Get Portfolio Trend Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
  {
    method: 'POST',
    path: '/quantitative-risks/{riskId}/apply-benchmark/{benchmarkId}',
    summary: "Apply Benchmark",
    requiresAuth: true,
    parameters: [
      { name: 'riskId', in: 'path', type: 'integer', required: true, description: "The riskId" },
      { name: 'benchmarkId', in: 'path', type: 'integer', required: true, description: "The benchmarkId" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
  {
    method: 'GET',
    path: '/quantitative-risks/assessment-mode',
    summary: "Get Risk Assessment Mode",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
  {
    method: 'PUT',
    path: '/quantitative-risks/assessment-mode',
    summary: "Update Risk Assessment Mode",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Quantitative Risks",
  },
];

// Readiness endpoints
export const readinessEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/readiness/calculate',
    summary: "Calculate All",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Access denied (needs framework.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'POST',
    path: '/readiness/calculate/{frameworkType}',
    summary: "Calculate For Framework",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Access denied (needs framework.edit)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/scores',
    summary: "Get Scores",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/scores/{frameworkType}',
    summary: "Get Scores By Framework",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/controls/{frameworkType}',
    summary: "Get Control Scores",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/weakest',
    summary: "Get Weakest",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/recommendations',
    summary: "Get Recommendations",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
  {
    method: 'GET',
    path: '/readiness/history',
    summary: "Get History",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Readiness",
  },
];

// Reporting endpoints
export const reportingEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/reporting/generate-report',
    summary: "Get All Generated Reports",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting",
  },
  {
    method: 'POST',
    path: '/reporting/generate-report',
    summary: "Generate Reports",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting",
  },
  {
    method: 'POST',
    path: '/reporting/v2/generate-report',
    summary: "Generate Reports V2",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting",
  },
  {
    method: 'GET',
    path: '/reporting/sections',
    summary: "List Sections",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting",
  },
  {
    method: 'DELETE',
    path: '/reporting/{id}',
    summary: "Delete Generated Report By Id",
    description: "Admin only. Deletes a generated report file; any other file id answers 404.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 400, description: "id is not a positive integer up to 2147483647" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Role not allowed to delete reports" },
      { status: 404, description: "No generated report with this id in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting",
  },
];

// Reporting/Runs endpoints
export const reportingrunsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/reporting/runs',
    summary: "List Runs",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'GET',
    path: '/reporting/runs/{id}',
    summary: "Get Run",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'DELETE',
    path: '/reporting/runs/{id}',
    summary: "Delete Run",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'GET',
    path: '/reporting/runs/{id}/download',
    summary: "Download Run",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'GET',
    path: '/reporting/runs/{id}/analyses',
    summary: "Get Run Analyses",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'PATCH',
    path: '/reporting/runs/{id}/archive',
    summary: "Archive Run",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
  {
    method: 'PATCH',
    path: '/reporting/runs/{id}/restore',
    summary: "Restore Run",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Runs",
  },
];

// Reporting/Scheduled Reports endpoints
export const reportingscheduledReportsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/reporting/scheduled-reports',
    summary: "List Scheduled Reports",
    description: "Scheduled reports of the caller's organization. Admins see all; other roles see organization-wide schedules and those of projects they own, are a member of or reach through a group.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'POST',
    path: '/reporting/scheduled-reports',
    summary: "Create Scheduled Report",
    description: "Frozen legacy contract: reportParameters is ignored and a quarterly frequency is refused with 400 (use POST /v1/scheduled-reports).  Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Validation error, or a quarterly schedule (only through /v1/scheduled-reports)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'PATCH',
    path: '/reporting/scheduled-reports/{id}',
    summary: "Update Scheduled Report",
    description: "Frozen legacy contract: reportParameters is ignored and a quarterly frequency is refused with 400 (use PATCH /v1/scheduled-reports/{id}).  Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Validation error, or a quarterly schedule (only through /v1/scheduled-reports)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'DELETE',
    path: '/reporting/scheduled-reports/{id}',
    summary: "Delete Scheduled Report",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'POST',
    path: '/reporting/scheduled-reports/{id}/pause',
    summary: "Pause Scheduled Report",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'POST',
    path: '/reporting/scheduled-reports/{id}/resume',
    summary: "Resume Scheduled Report",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
  {
    method: 'POST',
    path: '/reporting/scheduled-reports/{id}/run-now',
    summary: "Run Scheduled Report Now",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Scheduled Reports",
  },
];

// Reporting/Templates endpoints
export const reportingtemplatesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/reporting/templates',
    summary: "List Templates",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
  {
    method: 'POST',
    path: '/reporting/templates',
    summary: "Create Template",
    description: "Frozen legacy contract: parameters_config is ignored (use POST /v1/report-templates).  Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "supported_scopes must be a list of 'project' and 'organization'" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
  {
    method: 'GET',
    path: '/reporting/templates/{id}',
    summary: "Get Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
  {
    method: 'PATCH',
    path: '/reporting/templates/{id}',
    summary: "Update Template",
    description: "Frozen legacy contract: parameters_config is ignored and the stored report kind is kept (use PATCH /v1/report-templates/{id}).  Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "supported_scopes must be a list of 'project' and 'organization'" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
  {
    method: 'DELETE',
    path: '/reporting/templates/{id}',
    summary: "Archive Template",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
  {
    method: 'POST',
    path: '/reporting/templates/{id}/run',
    summary: "Run Template Now",
    description: "Frozen legacy contract: reportParameters is ignored, so running a template whose kind needs report parameters fails with 400 (use POST /v1/report-templates/{id}/run).  Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Reporting/Templates",
  },
];

// Risk Benchmarks endpoints
export const riskBenchmarkEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/risk-benchmarks',
    summary: "Get All Benchmarks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk Benchmarks",
  },
  {
    method: 'GET',
    path: '/risk-benchmarks/filters',
    summary: "Get Benchmark Filters",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk Benchmarks",
  },
  {
    method: 'GET',
    path: '/risk-benchmarks/{id}',
    summary: "Get Benchmark By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk Benchmarks",
  },
];

// Risk History endpoints
export const riskHistoryEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/riskHistory/timeseries',
    summary: "Get Timeseries",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk History",
  },
  {
    method: 'GET',
    path: '/riskHistory/current-counts',
    summary: "Get Current Counts",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk History",
  },
  {
    method: 'POST',
    path: '/riskHistory/snapshot',
    summary: "Create Snapshot",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Risk History",
  },
];

// RiskLinks endpoints
export const risklinksEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/riskLinks/recompute',
    summary: "Recompute All Risk Links",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'POST',
    path: '/riskLinks/suggest-hierarchy',
    summary: "Suggest Risk Hierarchy",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks',
    summary: "Get Risk Graph",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'POST',
    path: '/riskLinks',
    summary: "Create Risk Link",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/dismissals',
    summary: "Get Dismissal Analytics",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/duplicates',
    summary: "Get Duplicate Candidates",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/coverage',
    summary: "Get Control Coverage",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/vendor-exposure',
    summary: "Get Vendor Exposure",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/vendor-duplicates',
    summary: "Get Vendor Duplicate Candidates",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/vendor-coverage',
    summary: "Get Vendor Framework Coverage",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/vendor-risks/{vendorRiskId}',
    summary: "Get Vendor Risk Links",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/vendor-risks/{vendorRiskId}/shared-projects',
    summary: "Get Vendor Risk Shared Projects",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'POST',
    path: '/riskLinks/vendor-risks/recompute',
    summary: "Recompute All Vendor Risk Links",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'POST',
    path: '/riskLinks/vendor-risks/{vendorRiskId}/suggest-hierarchy',
    summary: "Suggest Vendor Risk Hierarchy",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/{riskId}',
    summary: "Get Risk Links",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'GET',
    path: '/riskLinks/{riskId}/shared-projects',
    summary: "Get Shared Projects",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'PATCH',
    path: '/riskLinks/{id}',
    summary: "Update Risk Link Status",
    description: "Requires role: Admin or Editor or Reviewer",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
  {
    method: 'POST',
    path: '/riskLinks/{id}/acknowledge-parent-change',
    summary: "Acknowledge Parent Level Change",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "RiskLinks",
  },
];

// Roles endpoints
export const roleEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/roles',
    summary: "Get All Roles",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'POST',
    path: '/roles',
    summary: "Create Role",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'GET',
    path: '/roles/permissions/catalog',
    summary: "Get Permission Catalog",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'GET',
    path: '/roles/my-permissions',
    summary: "Get My Permissions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'GET',
    path: '/roles/{id}',
    summary: "Get Role By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'PUT',
    path: '/roles/{id}',
    summary: "Update Role By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'DELETE',
    path: '/roles/{id}',
    summary: "Delete Role By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'GET',
    path: '/roles/{id}/permissions',
    summary: "Get Role Permissions By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
  {
    method: 'PUT',
    path: '/roles/{id}/permissions',
    summary: "Replace Role Permissions",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Unknown permission key, or allowed is not a boolean" },
      { status: 403, description: "Turns on a permission the caller does not have" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Roles",
  },
];

// Search endpoints
export const searchEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/search',
    summary: "Search",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Search",
  },
];

// Settings endpoints
export const settingEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/feature-settings',
    summary: "Get Feature Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Settings",
  },
  {
    method: 'PATCH',
    path: '/feature-settings',
    summary: "Update Feature Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Settings",
  },
];

// Shadow AI endpoints
export const shadowAiEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/shadow-ai/api-keys',
    summary: "List Api Keys",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'POST',
    path: '/shadow-ai/api-keys',
    summary: "Create Api Key",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'DELETE',
    path: '/shadow-ai/api-keys/{id}',
    summary: "Revoke Api Key",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'DELETE',
    path: '/shadow-ai/api-keys/{id}/permanent',
    summary: "Delete Api Key",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/insights/summary',
    summary: "Get Insights Summary",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/insights/tools-by-events',
    summary: "Get Tools By Events",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/insights/tools-by-users',
    summary: "Get Tools By Users",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/insights/users-by-department',
    summary: "Get Users By Department",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/insights/trend',
    summary: "Get Trend",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/users',
    summary: "Get Users",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Requires the organization.admin permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/users/{email}/activity',
    summary: "Get User Detail",
    requiresAuth: true,
    parameters: [
      { name: 'email', in: 'path', type: 'string', required: true, description: "The email" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Requires the organization.admin permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/departments',
    summary: "Get Department Activity",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Requires the organization.admin permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/tools',
    summary: "Get Tools",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/tools/{id}',
    summary: "Get Tool By Id",
    description: "top_users is empty unless the caller has the organization.admin permission",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'PATCH',
    path: '/shadow-ai/tools/{id}/status',
    summary: "Update Tool Status",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'POST',
    path: '/shadow-ai/tools/{id}/start-governance',
    summary: "Start Governance",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 409, description: "The tool is already under governance" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/rules',
    summary: "Get Rules",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'POST',
    path: '/shadow-ai/rules',
    summary: "Create Rule",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'PATCH',
    path: '/shadow-ai/rules/{id}',
    summary: "Update Rule",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'DELETE',
    path: '/shadow-ai/rules/{id}',
    summary: "Delete Rule",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/rules/alert-history',
    summary: "Get Alert History",
    description: "trigger_data names no user unless the caller has the organization.admin permission",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/config/syslog',
    summary: "Get Syslog Configs",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'POST',
    path: '/shadow-ai/config/syslog',
    summary: "Create Syslog Config",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'PATCH',
    path: '/shadow-ai/config/syslog/{id}',
    summary: "Update Syslog Config",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'DELETE',
    path: '/shadow-ai/config/syslog/{id}',
    summary: "Delete Syslog Config",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'GET',
    path: '/shadow-ai/settings',
    summary: "Get Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'PATCH',
    path: '/shadow-ai/settings',
    summary: "Update Settings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Shadow AI",
  },
  {
    method: 'POST',
    path: '/v1/shadow-ai/events',
    summary: "Ingest Events",
    requiresAuth: false,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Shadow AI",
  },
  {
    method: 'GET',
    path: '/v1/shadow-ai-syslog/status',
    summary: "Get Syslog Status",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Shadow AI",
  },
  {
    method: 'POST',
    path: '/v1/shadow-ai-syslog/sources/{id}/regenerate-key',
    summary: "Regenerate Syslog Key",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Shadow AI",
  },
];

// Share Links endpoints
export const shareLinkEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/shares/token/{token}',
    summary: "Get Share Link By Token",
    requiresAuth: false,
    parameters: [
      { name: 'token', in: 'path', type: 'string', required: true, description: "The token" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
  {
    method: 'GET',
    path: '/shares/view/{token}',
    summary: "Get Shared Data By Token",
    requiresAuth: false,
    parameters: [
      { name: 'token', in: 'path', type: 'string', required: true, description: "The token" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
  {
    method: 'POST',
    path: '/shares',
    summary: "Create Share Link",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
  {
    method: 'GET',
    path: '/shares/{resourceType}/{resourceId}',
    summary: "Get Share Links For Resource",
    description: "share_token and shareable_url are returned only to the creator of the link or with the organization.admin permission",
    requiresAuth: true,
    parameters: [
      { name: 'resourceType', in: 'path', type: 'string', required: true, description: "The resourceType" },
      { name: 'resourceId', in: 'path', type: 'integer', required: true, description: "The resourceId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
  {
    method: 'PATCH',
    path: '/shares/{id}',
    summary: "Update Share Link",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
  {
    method: 'DELETE',
    path: '/shares/{id}',
    summary: "Delete Share Link",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Share Links",
  },
];

// SSO Config endpoints
export const ssoConfigEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/ssoConfig/feature',
    summary: "Get S S O Feature Status",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'GET',
    path: '/ssoConfig/check-status',
    summary: "Check S S O Status",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'GET',
    path: '/ssoConfig',
    summary: "Get S S O Config",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'PUT',
    path: '/ssoConfig',
    summary: "Save S S O Config",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid configuration, or the client secret must be entered again because the tenant ID, client ID or cloud environment changed" },
      { status: 403, description: "OIDC: a mapped or default role has permissions the caller does not have. AzureAD: setting the tenant ID, client ID or cloud environment needs every Admin permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'PUT',
    path: '/ssoConfig/enable',
    summary: "Enable S S O",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'PUT',
    path: '/ssoConfig/disable',
    summary: "Disable S S O",
    description: "Requires role: Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'GET',
    path: '/ssoConfig/domains',
    summary: "List Sso Domains",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'POST',
    path: '/ssoConfig/domains',
    summary: "Add Sso Domain",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'POST',
    path: '/ssoConfig/domains/{id}/verify',
    summary: "Verify Sso Domain Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'DELETE',
    path: '/ssoConfig/domains/{id}',
    summary: "Delete Sso Domain",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'GET',
    path: '/ssoConfig/login-mode',
    summary: "Get S S O Login Mode",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'POST',
    path: '/ssoConfig/discover',
    summary: "Discover S S O",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
  {
    method: 'POST',
    path: '/ssoConfig/send-options',
    summary: "Send S S O Options",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "SSO Config",
  },
];

// Subscriptions endpoints
export const subscriptionEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/tiers/features/{id}',
    summary: "Get Tiers Features",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Subscriptions",
  },
];

// Super Admin endpoints
export const superAdminEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/super-admin/organizations',
    summary: "List Organizations",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/organizations',
    summary: "Create Org",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/organizations-with-user',
    summary: "Create Org With User",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'PATCH',
    path: '/super-admin/organizations/{id}',
    summary: "Update Org",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'DELETE',
    path: '/super-admin/organizations/{id}',
    summary: "Delete Org",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/users/count',
    summary: "Get User Count",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/users/exists',
    summary: "Email Exists",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/users',
    summary: "List All Users",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/organizations/{id}/users',
    summary: "List Org Users",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/organizations/{id}/users',
    summary: "Create User In Org",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/organizations/{id}/invitations',
    summary: "List Org Invitations",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/organizations/{id}/invite',
    summary: "Invite User To Org",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'DELETE',
    path: '/super-admin/organizations/{id}/users/{userId}',
    summary: "Remove a user from an organization",
    description: "Removes the user's membership of this organization. The account is deleted only when this was the user's last organization; a member of other organizations keeps it. Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Organization ID" },
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "User ID" },
    ],
    responses: [
      { status: 200, description: "Removed; accountDeleted says whether the account was deleted too" },
      { status: 400, description: "Invalid organization or user ID" },
      { status: 404, description: "The user is not a member of this organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'PATCH',
    path: '/super-admin/users/{id}',
    summary: "Update User",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    requestBody: {
      "name": "string (optional)",
      "surname": "string (optional)",
      "email": "string (optional)",
      "roleId": "integer (optional)",
      "organizationId": "integer (optional)",
    },
    responses: [
      { status: 200, description: "The user, with every organization they belong to and their role in each" },
      { status: 400, description: "Unknown role, or no fields to update" },
      { status: 403, description: "A pure super admin, who has no organization role" },
      { status: 404, description: "No such user, or not a member of organizationId" },
      { status: 409, description: "Another user already has this email address" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'DELETE',
    path: '/super-admin/users/{id}',
    summary: "Remove User",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - insufficient role" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/monitoring',
    summary: "Get Monitoring",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'PUT',
    path: '/super-admin/monitoring',
    summary: "Update Monitoring",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/monitoring/token',
    summary: "Generate Monitoring Token",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'GET',
    path: '/super-admin/super-admins',
    summary: "List Super Admins",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'POST',
    path: '/super-admin/super-admins',
    summary: "Grant Super Admin",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'DELETE',
    path: '/super-admin/super-admins/{user_id}',
    summary: "Revoke Super Admin",
    description: "Requires role: Super Admin",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Super Admin",
  },
  {
    method: 'DELETE',
    path: '/v1/super-admin/organizations/{id}/invitations/{invitationId}',
    summary: "Revoke an invitation",
    description: "Revokes a pending invitation in any organization so its link stops working. Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Organization ID" },
      { name: 'invitationId', in: 'path', type: 'integer', required: true, description: "Invitation ID" },
    ],
    responses: [
      { status: 200, description: "Revoked; the invitation link stops working" },
      { status: 400, description: "Invalid ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not a super admin" },
      { status: 404, description: "No pending invitation with that ID in this organization" },
      { status: 409, description: "The invitation was changed by someone else" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Super Admin",
  },
  {
    method: 'POST',
    path: '/v1/super-admin/organizations/{id}/invitations/{invitationId}/resend',
    summary: "Resend an invitation",
    description: "Re-issues a pending invitation's link with a fresh expiry and emails it; the previous link stops working. The new link is always returned, so it can be handed on when email is not set up. Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Organization ID" },
      { name: 'invitationId', in: 'path', type: 'integer', required: true, description: "Invitation ID" },
    ],
    responses: [
      { status: 200, description: "Resent and emailed. Body data: { link, expiresAt, emailSent: true }" },
      { status: 206, description: "Resent, but the email could not be sent (for example, email is not set up). Body data: { link, expiresAt, emailSent: false, error }" },
      { status: 400, description: "Invalid ID, or the invitation's role no longer exists" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not a super admin" },
      { status: 404, description: "No pending invitation with that ID in this organization" },
      { status: 409, description: "The invitation was changed by someone else" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Super Admin",
  },
  {
    method: 'GET',
    path: '/v1/super-admin/activity',
    summary: "List super admin activity",
    description: "Actions super admins took from the console, over MCP or with an API token: organizations created, renamed and deleted, users invited, created, changed, removed and deleted, invitations resent and revoked, password reset links created, monitoring changes, and super admin grants and revocations. Deployment-wide. Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'action', in: 'query', type: 'string', required: false, description: "Only this action, for example user.update or organization.delete." },
      { name: 'actorUserId', in: 'query', type: 'integer', required: false, description: "Only actions by this user." },
      { name: 'page', in: 'query', type: 'integer', required: false, description: "Page number, 1 to 10000." },
      { name: 'pageSize', in: 'query', type: 'integer', required: false, description: "Entries per page, 1 to 100." },
    ],
    responses: [
      { status: 200, description: "One page of entries, newest first, with the total that matches the filters and everyone who has an entry (for the actor filter)" },
      { status: 400, description: "Invalid page, pageSize, actorUserId or action" },
      { status: 401, description: "Not signed in" },
      { status: 403, description: "Not a super admin" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Super Admin",
  },
  {
    method: 'POST',
    path: '/v1/super-admin/users/{id}/reset-link',
    summary: "Create a password reset link for a user",
    description: "Creates a single-use password reset link valid for seven days and emails it to the user when mail is set up. Refused for the caller's own account and for other super admins. Requires role: Super Admin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User id (positive integer)" },
    ],
    responses: [
      { status: 201, description: "Link created. emailed is false when mail is not set up or the send failed; the link still works." },
      { status: 400, description: "Invalid user id, or the caller's own account" },
      { status: 401, description: "Not signed in" },
      { status: 403, description: "The caller is not a super admin, or the user is another super admin" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Super Admin",
  },
];

// System endpoints
export const systemEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/logger/events',
    summary: "Get Events",
    description: "Legacy list: a plain array, newest first, of at most 1000 events per request. Use GET /v1/event-logs for pages with a total and sorting.",
    requiresAuth: true,
    parameters: [
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Number of events to return (default and max 1000)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Number of rows to skip" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/logger/logs',
    summary: "Get Logs",
    description: "Returns the last 500 lines of the caller's organization server log for today. Admin only (requires the logs.admin permission; built-in roles: Admin).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden: caller does not hold the logs.admin permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/version',
    summary: "Get application version",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/health/live',
    summary: "Liveness probe",
    description: "Returns 200 while the process is serving HTTP. Checks no dependencies, so an outage elsewhere never fails liveness.",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/health/ready',
    summary: "Readiness probe",
    description: "Checks PostgreSQL and Redis (2s timeout each). Returns 503 with status \"degraded\" when either fails.",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 503, description: "A data store is unavailable" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/health',
    summary: "Health Check",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "System",
  },
  {
    method: 'GET',
    path: '/v1/event-logs',
    summary: "Get one page of event logs",
    description: "One page of the organization's event logs with the total. The server sorts, so a sort covers every event; without one the newest come first.",
    requiresAuth: true,
    parameters: [
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Page size (default 50, max 200)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Number of rows to skip" },
      { name: 'sort_by', in: 'query', type: 'string', required: false, description: "Column to sort by; user sorts by the user's name" },
      { name: 'sort_dir', in: 'query', type: 'string', required: false, description: "Sort direction" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: System",
  },
];

// Tasks endpoints
export const taskEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/tasks',
    summary: "Get All Tasks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'POST',
    path: '/tasks',
    summary: "Create Task",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'GET',
    path: '/tasks/{id}',
    summary: "Get Task By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'PUT',
    path: '/tasks/{id}',
    summary: "Update Task",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Validation error, for example an unknown status" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Only the task creator or an Admin can set the status to Deleted" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'DELETE',
    path: '/tasks/{id}',
    summary: "Delete Task",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'GET',
    path: '/tasks/{id}/entities',
    summary: "Get Task Entity Links",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'POST',
    path: '/tasks/{id}/entities',
    summary: "Add Task Entity Link",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'PATCH',
    path: '/tasks/bulk',
    summary: "Bulk Update Tasks",
    description: "Requires role: Admin or Editor",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'PUT',
    path: '/tasks/{id}/restore',
    summary: "Restore Task",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'DELETE',
    path: '/tasks/{id}/hard',
    summary: "Hard Delete Task",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
  {
    method: 'DELETE',
    path: '/tasks/{id}/entities/{linkId}',
    summary: "Remove Task Entity Link",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'linkId', in: 'path', type: 'integer', required: true, description: "The linkId" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Tasks",
  },
];

// Telemetry endpoints
export const telemetryEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/telemetry',
    summary: "Type",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Telemetry",
  },
];

// Training endpoints
export const trainingEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/training',
    summary: "Get All Training Registar",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Training",
  },
  {
    method: 'POST',
    path: '/training',
    summary: "Create New Training Registar",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Training",
  },
  {
    method: 'GET',
    path: '/training/training-id/{id}',
    summary: "Get Training Registar By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Training",
  },
  {
    method: 'PATCH',
    path: '/training/{id}',
    summary: "Update Training Registar By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Training",
  },
  {
    method: 'DELETE',
    path: '/training/{id}',
    summary: "Delete Training Registar By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Deleted successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Training",
  },
];

// Users endpoints
export const userEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/users',
    summary: "List all users in organization",
    description: "Returns all users belonging to the authenticated user's organization, ordered by created_at DESC, id ASC. Password hashes are excluded.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Users found" },
      { status: 204, description: "No users found (empty organization)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/preferences',
    summary: "Get current user preferences",
    description: "Returns the authenticated user's persisted preferences (date_format, language, parallel_agents) from user_preferences. If no row exists, returns safe defaults including a transient theme default and parallel_agents false.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Preferences found or defaults returned" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/me/preferences',
    summary: "Get current user preferences",
    description: "Returns the authenticated user's persisted preferences (date_format, language, parallel_agents) from user_preferences. If no row exists, returns safe defaults including a transient theme default and parallel_agents false. Preferred alias of GET /users/preferences.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Preferences found or defaults returned" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'PATCH',
    path: '/users/me/preferences',
    summary: "Update current user preferences",
    description: "Upserts the authenticated user's date_format, language, and/or parallel_agents. At least one field is required. Unknown format strings, languages, and non-boolean parallel_agents values are rejected. Any user_id in the body is ignored; the JWT user is always the target.",
    requiresAuth: true,
    requestBody: {
      "date_format": "DD-MM-YYYY | MM-DD-YYYY | DD/MM/YY | MM/DD/YY (optional)",
      "language": "en | de | fr | es (optional)",
      "parallel_agents": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Preferences saved" },
      { status: 400, description: "Validation error (missing fields or unknown format/language)" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/{id}',
    summary: "Get user by ID",
    description: "Retrieves a single user by their numeric ID. Super-admins can access any user; regular users can only access users within their organization (or their own record).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID" },
    ],
    responses: [
      { status: 200, description: "User found" },
      { status: 403, description: "Access denied (user belongs to different organization)" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'PATCH',
    path: '/users/{id}',
    summary: "Update user by ID",
    description: "Updates user fields (name, surname, email, roleId, last_login). Only provided fields are updated. Organization isolation enforced. Sends Slack notification on role change. Sends email notification when role changes from Editor (3) to Admin (1).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID to update" },
    ],
    requestBody: {
      "name": "string (optional)",
      "surname": "string (optional)",
      "email": "string (optional)",
      "roleId": "integer (optional)",
      "last_login": "string (optional)",
    },
    responses: [
      { status: 202, description: "User updated" },
      { status: 400, description: "Validation error" },
      { status: 403, description: "Access denied or business logic error" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'DELETE',
    path: '/users/{id}',
    summary: "Delete user by ID",
    description: "Requires role: Admin or SuperAdmin",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID to delete" },
    ],
    responses: [
      { status: 202, description: "User deleted" },
      { status: 403, description: "Forbidden: demo user, super-admin, or wrong organization" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/register',
    summary: "Register a new user",
    description: "Creates a new user account. Requires a valid registration JWT (set by registerJWT middleware). Validates email uniqueness, password strength, and required fields. The account takes the invited email, role and organization from the invitation link, which must match the current pending invitation (a resent or re-invited link replaces earlier ones). The invitation is accepted in the same transaction, so a link registers once; a link that was revoked, used or replaced is refused with 403.",
    requiresAuth: false,
    requestBody: {
      "name": "string (required)",
      "surname": "string (required)",
      "email": "string (required)",
      "password": "string (required)",
      "roleId": "integer (required)",
      "organizationId": "integer (required)",
    },
    responses: [
      { status: 201, description: "User created successfully" },
      { status: 400, description: "Validation error (missing fields, weak password, invalid email)" },
      { status: 403, description: "Business logic error" },
      { status: 409, description: "User with this email already exists" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/invitations/accept',
    summary: "Accept an invitation as an existing user",
    description: "For an invited email that already has an account. The invitation link's token goes in the Authorization header (checked as for /users/register); the user's own email and password confirm the account. The account joins the inviting organization with the invited role, the invitation is marked accepted, and the user is logged in to that organization. The account itself is not changed. Rate-limited like /users/login.",
    requiresAuth: false,
    requestBody: {
      "email": "string (required)",
      "password": "string (required)",
      "roleId": "integer (required)",
      "organizationId": "integer (required)",
    },
    responses: [
      { status: 202, description: "Joined and logged in to the organization, with the same body as a single-organization login. For an account behind two-factor authentication the join stands but no session is issued: the body is `{ requiresSignIn: true }` and the user signs in through /users/login." },
      { status: 401, description: "Invalid email or password, or an invalid invitation link" },
      { status: 403, description: "The invitation was revoked, changed, or sent to a different email" },
      { status: 406, description: "The invitation link has expired" },
      { status: 409, description: "Already a member of this organization, or a super admin (who cannot join an organization)" },
      { status: 429, description: "Too many attempts" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login',
    summary: "Authenticate user",
    description: "Validates email/password credentials via bcrypt. A user with one organization (or a super admin with none) gets a JWT access token in the response body and a refresh token in an HTTP-only cookie. A user with several organizations gets no session yet: the response lists the organizations and a short-lived selectionToken for POST /users/login/select-organization. Rate-limited to 5 requests per minute per IP.",
    requiresAuth: false,
    requestBody: {
      "email": "string (required)",
      "password": "string (required)",
    },
    responses: [
      { status: 202, description: "Authentication successful" },
      { status: 400, description: "Email or password missing, empty, or not a string" },
      { status: 401, description: "Invalid email or password" },
      { status: 429, description: "Too many login attempts" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login/select-organization',
    summary: "Choose the organization to log in to",
    description: "Second login step for a user who belongs to several organizations. Exchanges the short-lived selectionToken returned by /users/login for a session in the chosen organization. The organization is fixed for the session. Rate-limited like /users/login.",
    requiresAuth: false,
    requestBody: {
      "selectionToken": "string (required)",
      "organizationId": "integer (required)",
    },
    responses: [
      { status: 202, description: "Logged in; the same body as a single-organization login, and the refresh token cookie" },
      { status: 401, description: "Not a valid selection token" },
      { status: 403, description: "The user is not a member of that organization" },
      { status: 406, description: "The selection token has expired" },
      { status: 429, description: "Too many attempts" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login-microsoft',
    summary: "Login User With Microsoft",
    description: "Redeems a Microsoft Entra ID authorization code for the organization's SSO configuration and starts a session. The authorize request must carry a PKCE S256 code_challenge and a nonce: the code is redeemed with codeVerifier, and the id token's nonce claim must equal nonce. Only available when SSO_ENABLED is true (404 otherwise). Rate-limited like password login.",
    requiresAuth: false,
    requestBody: {
      "code": "string (required)",
      "organizationId": "integer (required)",
      "redirectUri": "string (required)",
      "codeVerifier": "string (required)",
      "nonce": "string (required)",
    },
    responses: [
      { status: 202, description: "Authentication successful" },
      { status: 400, description: "code, organizationId, redirectUri, codeVerifier or nonce missing or invalid" },
      { status: 401, description: "Microsoft rejected the code (for example a wrong code verifier), the id token nonce does not match, or the Graph profile could not be read" },
      { status: 403, description: "The account does not belong to the organization" },
      { status: 404, description: "SSO is not enabled" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/refresh-token',
    summary: "Refresh access token",
    description: "Reads the refresh_token from an HTTP-only cookie and issues a new JWT access token if the refresh token is still valid.",
    requiresAuth: false,
    responses: [
      { status: 200, description: "New access token issued" },
      { status: 400, description: "Refresh token missing from cookie" },
      { status: 401, description: "Invalid refresh token" },
      { status: 406, description: "Refresh token expired" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/logout',
    summary: "Log out current session",
    description: "Revokes the presented refresh token server-side and clears the refresh_token cookie. No bearer token required: only the token presented in the cookie is revoked.",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Logged out; refresh token revoked and cookie cleared" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/reset-password',
    summary: "Reset user password",
    description: "Resets the password for a user identified by email. Protected by resetPasswordMiddleware (validates reset token/permission). Password is hashed via bcrypt before storage.",
    requiresAuth: false,
    requestBody: {
      "email": "string (required)",
      "newPassword": "string (required)",
    },
    responses: [
      { status: 202, description: "Password reset successfully" },
      { status: 400, description: "Validation error (weak password)" },
      { status: 403, description: "Business logic error" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'PATCH',
    path: '/users/chng-pass/{id}',
    summary: "Change password (authenticated)",
    description: "Changes the password for the authenticated user. Requires the current password for verification. Protected by selfOnly middleware (users can only change their own password). Rate-limited.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID (must match authenticated user via selfOnly middleware)" },
    ],
    requestBody: {
      "id": "integer (required)",
      "currentPassword": "string (required)",
      "newPassword": "string (required)",
    },
    responses: [
      { status: 202, description: "Password changed successfully" },
      { status: 400, description: "Validation error (weak password, missing fields)" },
      { status: 403, description: "Business logic error (wrong current password)" },
      { status: 404, description: "User not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/check/exists',
    summary: "Check if any user exists",
    description: "Returns a boolean indicating whether any user record exists in the database. Used during initial setup flow to determine if onboarding is needed.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Check result" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/{id}/profile-photo',
    summary: "Get profile photo",
    description: "Returns the profile photo binary content for the specified user. The response includes the raw file content and its MIME type.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID" },
    ],
    responses: [
      { status: 200, description: "Profile photo returned" },
      { status: 404, description: "No profile photo found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/{id}/profile-photo',
    summary: "Upload profile photo",
    description: "Uploads a profile photo for the specified user. The file is stored in the tenant-scoped files table. If the user already has a profile photo, the old one is deleted and replaced. Uses multer for multipart file handling.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID" },
    ],
    requestBody: {
      "photo": "string (required)",
    },
    responses: [
      { status: 200, description: "Profile photo uploaded" },
      { status: 400, description: "No file provided" },
      { status: 403, description: "Access denied (wrong organization)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'DELETE',
    path: '/users/{id}/profile-photo',
    summary: "Delete profile photo",
    description: "Removes the profile photo from the user record and deletes the associated file from the files table.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "User ID" },
    ],
    responses: [
      { status: 200, description: "Profile photo deleted" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/user-preferences/{userId}',
    summary: "Get Preferences By User",
    requiresAuth: true,
    parameters: [
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "The userId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'PATCH',
    path: '/user-preferences/{userId}',
    summary: "Update User Preferences",
    requiresAuth: true,
    parameters: [
      { name: 'userId', in: 'path', type: 'integer', required: true, description: "The userId" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/user-preferences',
    summary: "Create User Preferences",
    requiresAuth: true,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login-oidc',
    summary: "Login User With Oidc",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login/mfa',
    summary: "Verify Login Mfa",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login/mfa-setup/enroll',
    summary: "Start Mfa Setup",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/login/mfa-setup/verify',
    summary: "Confirm Mfa Setup",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'GET',
    path: '/users/mfa/status',
    summary: "Get Mfa Status Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/mfa/enroll',
    summary: "Enroll Mfa Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "MFA is already enabled" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/mfa/verify',
    summary: "Confirm Mfa Enrollment Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "MFA is already enabled, enrollment was not started, or the code is wrong" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/mfa/disable',
    summary: "Disable Mfa Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
  {
    method: 'POST',
    path: '/users/mfa/recovery-codes',
    summary: "Rotate Recovery Codes Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Users",
  },
];

// v1: Agent skills endpoints
export const v1AgentSkillsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/agent-skills',
    summary: "List agent skills",
    description: "The skills the caller may see, by name, each as { id, name, owner, status, description, current_version, open_version, agent_count, retired_at, updated_at }. status is approved, in_review, draft or retired. open_version is the skill's draft or version in review, and null when there is none or the caller may not see it. Drafts are listed for their owner, their creator, agentDiscovery.admin and agentSkill.audit only. Retired skills are left out unless status is retired or agent is given.",
    requiresAuth: true,
    parameters: [
      { name: 'search', in: 'query', type: 'string', required: false, description: "Text in the name or description" },
      { name: 'status', in: 'query', type: 'string', required: false, description: "Only skills in this state" },
      { name: 'owner', in: 'query', type: 'integer', required: false, description: "User id of the owner" },
      { name: 'agent', in: 'query', type: 'integer', required: false, description: "Id of an agent that uses the skill" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid filter" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills',
    summary: "Create an agent skill",
    description: "Creates a skill, owned by the caller, with version 1 as a draft. tools holds up to 100 names of up to 255 characters; blank ones and repeats are dropped. source_url takes http and https only. Needs agentSkill.write or agentDiscovery.admin. Returns the skill, as GET /v1/agent-skills/{id} does.",
    requiresAuth: true,
    requestBody: {
      "name": "string (required)",
      "description": "string (required)",
      "content": "string (required)",
      "source_url": "string (optional, nullable)",
      "tools": "array (optional)",
    },
    responses: [
      { status: 201, description: "Created" },
      { status: 400, description: "A field error ({ message, errors: [{ field, message }] })" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 409, description: "An approved or retired skill already uses the name" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'GET',
    path: '/v1/agent-skills/{id}',
    summary: "Get an agent skill",
    description: "The skill as { id, name, owner, created_by, created_at, updated_at, current_version_id, retired_at, retired_by, versions, agents, allowed, approve_blocked_reason? }. People are { id, name } or null, agents are { id, display_name }. versions is newest first; each has id, version, status, description, content, source_url, tools, decided_by and decided_at. The skill's owner, its creator, agentDiscovery.admin and agentSkill.audit also get the draft or version in review, and revision, decision_note, created_by, created_at, updated_by, updated_at, submitted_by and submitted_at on each version; everyone else gets the approved versions only. allowed lists what the caller may do now: edit, submit, withdraw, discard, approve, send_back, new_version, rename, change_owner, set_agents, retire, restore, view_history. approve_blocked_reason is second_person when only the second approver setting stops the caller. 404 is the same for a hidden skill and a missing one.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid skill or version ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'PATCH',
    path: '/v1/agent-skills/{id}',
    summary: "Rename an agent skill or change its owner",
    description: "Send name, owner_id or both. The owner or creator may rename until the first approval; after that, and for the owner, agentDiscovery.admin is needed. The new owner must be a member of the organization. A rename raises the revision of a version in review.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    requestBody: {
      "name": "string (optional)",
      "owner_id": "integer (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "A field error, or the owner is not a member" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "The skill is retired, or an approved or retired skill already uses the name" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'GET',
    path: '/v1/agent-skills/{id}/history',
    summary: "Get the change history of an agent skill",
    description: "One page of changes, newest first, as { data, hasMore, total }. For the skill's owner, its creator, agentDiscovery.admin and agentSkill.audit; everyone else gets 404.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "Entries per page, up to 500 (default 100)" },
      { name: 'offset', in: 'query', type: 'integer', required: false, description: "Entries to skip" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid skill or version ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'PUT',
    path: '/v1/agent-skills/{id}/agents',
    summary: "Set the agents that use a skill",
    description: "Replaces the whole list. The skill needs an approved version and must not be retired. A record of what is in use: it changes nothing on the agents. For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    requestBody: {
      "agent_ids": "array (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "An id is not an agent of the organization" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "The skill is retired or has no approved version" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/versions',
    summary: "Start a new version",
    description: "Adds a draft copied from the approved version, which stays current until the draft is approved. For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    responses: [
      { status: 201, description: "Created" },
      { status: 400, description: "Invalid skill or version ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "The skill is retired or already has a version that is not approved" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'PATCH',
    path: '/v1/agent-skills/{id}/versions/{versionId}',
    summary: "Edit a draft",
    description: "Changes the fields that are sent. revision is the one the caller read. A save that changes nothing keeps the revision and the last editor. tools holds up to 100 names of up to 255 characters; blank ones and repeats are dropped. source_url takes http and https only. For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
    ],
    requestBody: {
      "revision": "integer (required)",
      "description": "string (optional)",
      "content": "string (optional)",
      "source_url": "string (optional, nullable)",
      "tools": "array (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "A field error" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not possible in the current state, or the version changed since the revision was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'DELETE',
    path: '/v1/agent-skills/{id}/versions/{versionId}',
    summary: "Discard a draft",
    description: "Deletes the draft, and the skill with it when that was its only version. revision is the one the caller read. Returns { skill_deleted }. For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
      { name: 'revision', in: 'query', type: 'integer', required: true, description: "The revision of the draft the caller read" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid skill or version ID, or a missing or invalid revision" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not a draft, the skill is retired, or the draft changed since the revision was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/versions/{versionId}/submit',
    summary: "Submit a draft for review",
    description: "For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
    ],
    requestBody: {
      "revision": "integer (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "revision is missing" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not possible in the current state, or the version changed since the revision was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/versions/{versionId}/withdraw',
    summary: "Withdraw a version from review",
    description: "The version becomes a draft again. For the skill's owner or creator with agentSkill.write, or agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
    ],
    requestBody: {
      "revision": "integer (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "revision is missing" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not possible in the current state, or the version changed since the revision was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/versions/{versionId}/approve',
    summary: "Approve a version",
    description: "Makes a version in review the current one. Needs agentDiscovery.admin. With the skill_second_approver_required setting on, whoever created, last edited, last renamed or submitted the version gets 403.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
    ],
    requestBody: {
      "revision": "integer (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "revision is missing" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller, or a second person has to approve" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not possible in the current state, or the version changed since the revision was read, or another approved or retired skill uses the name" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/versions/{versionId}/send-back',
    summary: "Send a version back",
    description: "Returns a version in review to its author as a draft, with a note. Needs agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
      { name: 'versionId', in: 'path', type: 'integer', required: true, description: "The version id" },
    ],
    requestBody: {
      "revision": "integer (required)",
      "note": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "revision or note is missing" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "Not possible in the current state, or the version changed since the revision was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/retire',
    summary: "Retire an agent skill",
    description: "Hides an approved skill from the default list and blocks every change until it is restored. Its versions and agents are kept, and a version in review becomes a draft. Needs agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid skill or version ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "The skill is retired or has no approved version" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
  {
    method: 'POST',
    path: '/v1/agent-skills/{id}/restore',
    summary: "Restore a retired agent skill",
    description: "Needs agentDiscovery.admin.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The skill id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid skill or version ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Not allowed for the caller" },
      { status: 404, description: "Skill or version not found, or not visible to the caller" },
      { status: 409, description: "The skill is not retired" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Agent skills",
  },
];

// v1: Change History endpoints
export const v1ChangeHistoryEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/evidence-hub-change-history/{id}',
    summary: "Get Evidence Hub Change History By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Change History",
  },
  {
    method: 'GET',
    path: '/v1/model-lifecycle-change-history/{id}',
    summary: "Get Model Lifecycle Change History By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Change History",
  },
  {
    method: 'GET',
    path: '/v1/control-eu-change-history/{id}',
    summary: "Get Control E U Change History By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Change History",
  },
  {
    method: 'GET',
    path: '/v1/subcontrol-eu-change-history/{id}',
    summary: "Get Subcontrol E U Change History By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Change History",
  },
  {
    method: 'GET',
    path: '/v1/annex-category-change-history/{id}',
    summary: "Get Annex Category Change History By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Change History",
  },
];

// v1: Extensions endpoints
export const v1ExtensionsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/framework-import/template',
    summary: "Download Excel Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Extensions",
  },
  {
    method: 'POST',
    path: '/v1/framework-import/import',
    summary: "Bulk Import Frameworks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Extensions",
  },
  {
    method: 'GET',
    path: '/v1/framework-import/imported',
    summary: "List Imported Frameworks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Extensions",
  },
  {
    method: 'PATCH',
    path: '/v1/framework-import/imported/{id}',
    summary: "Update Imported Framework",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Extensions",
  },
  {
    method: 'DELETE',
    path: '/v1/framework-import/imported/{id}',
    summary: "Delete Imported Framework",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Extensions",
  },
];

// v1: Intake Forms endpoints
export const v1IntakeFormsEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/by-id/{publicId}',
    summary: "Post Public Tier Suggestion",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/by-id/{publicId}/explain',
    summary: "Post Public Tier Explanation",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/by-id/{publicId}/submit',
    summary: "Submit Public Form By Public Id",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/{tenantSlug}/{formSlug}',
    summary: "Post Public Tier Suggestion",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/{tenantSlug}/{formSlug}/explain',
    summary: "Post Public Tier Explanation",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'POST',
    path: '/v1/intake-tier-suggestion/public/{tenantSlug}/{formSlug}/submit',
    summary: "Submit Public Form",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
  {
    method: 'GET',
    path: '/v1/intake-tier-suggestion/submissions/{id}',
    summary: "Get Submission Tier Suggestion Response",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake Forms",
  },
];

// v1: Intake submissions endpoints
export const v1IntakeSubmissionsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/intake-submissions/{id}/preview',
    summary: "Get Submission Preview V1",
    description: "The legacy GET /api/intake/submissions/{id}/preview response plus customFields, for a pending submission: in question order, the entity custom field values approval would write from answers mapped to custom fields, as { label, displayValue, skipped? }. For a value that would not be written, displayValue is the answer as submitted and skipped is the translated reason. customFields is null when the custom field definitions could not be read, and absent once the submission is decided. rejectionDraftUsesAi says whether the form has an LLM key that can draft a rejection.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid submission ID" },
      { status: 404, description: "Submission or form not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake submissions",
  },
  {
    method: 'POST',
    path: '/v1/intake-submissions/{id}/approve',
    summary: "Approve Submission V1",
    description: "Same request, checks and effects as the legacy POST /api/intake/submissions/{id}/approve. Answers mapped to entity custom fields are written on the new entity in the approval transaction; custom_field:* keys in confirmedEntityData are ignored. The response data is the approved submission plus customFieldSkips: [{ label, reason }], the values not written and the translated reason (an empty array when none were skipped).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid submission ID, a submission that is not pending, or invalid entity data" },
      { status: 403, description: "Forbidden - the caller lacks intakeForm.edit, or routing is on and the caller may not decide this lane" },
      { status: 404, description: "Submission or form not found" },
      { status: 409, description: "Conflict - the submission changed while it was being approved, or an AI app with this name already exists" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake submissions",
  },
  {
    method: 'POST',
    path: '/v1/intake-submissions/{id}/rejection-proposal',
    summary: "Get Rejection Proposal",
    description: "Drafts a rejection reason and a suggested fix for a pending submission and stores nothing. The form's AI model is called only when useAi is true and the form has an LLM key; it then receives the answers, the risk results and the titles and summaries of up to 50 approved or published policies. Otherwise the draft comes from the risk score and EU AI Act classification. The response data is { reason, suggestedFix, source }, where source is ai or fallback.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "useAi": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid submission ID, or a submission that is not pending" },
      { status: 403, description: "Forbidden - routing is on and the caller may not decide this lane" },
      { status: 404, description: "Submission not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Intake submissions",
  },
];

// v1: Policies endpoints
export const v1PoliciesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/policies/{id}/approval',
    summary: "Get Policy Approval State",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'POST',
    path: '/v1/policies/{id}/submit-for-approval',
    summary: "Submit Policy For Approval",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'POST',
    path: '/v1/policies/{id}/approve',
    summary: "Approve Policy Directly",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'GET',
    path: '/v1/policies/folder-counts',
    summary: "Get Policy Folder Counts",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'GET',
    path: '/v1/policies/clause-counts',
    summary: "Get policy clause counts",
    description: "Clause counts per policy for the policy list, as { [policyId]: { total, linked } }. linked counts the clauses whose linked item still exists in the organization. A policy with no clauses is absent. Open to any member of the organization.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'GET',
    path: '/v1/policies/clause-link-options',
    summary: "Get policy clause link options",
    description: "What a clause can be linked to, as [{ type, available, options: [{ id, name }] }] in this order: ai_gateway_guardrail, agent_control_key, shadow_ai_rule, approval_workflow, training. Each group lists the organization's items by name, at most 500. available is false when the type's table cannot be read in this deployment (the AI Gateway tables are created by the gateway service). Needs policy.edit.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing policy.edit" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'GET',
    path: '/v1/policies/{id}/clauses',
    summary: "Get policy clauses",
    description: "The policy's clauses in order, each with its live status read from the linked item, as { clauses, total, linked }. status is { state, linked, reason, target: { type, id, name, action?, guardrail_type? } | null, last_30_days: { masked, blocked } | null }. state is one of guardrail_blocks, guardrail_masks, guardrail_on, guardrail_off, agent_key_enforce, agent_key_monitor, agent_key_off, shadow_rule_on, shadow_rule_off, approval_workflow, training or written_only (no link, or the linked item was not found). reason is null for a linked clause; for a written-only one it is not_linked, missing (the item is gone) or unavailable (its table could not be read; the link is kept). link_type and link_id are always the stored link. last_30_days is set for a guardrail only: its masked and blocked log rows in the last 30 days. Open to any member of the organization.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The policy id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid policy ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Policy not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'POST',
    path: '/v1/policies/{id}/clauses',
    summary: "Add a policy clause",
    description: "Adds a clause at the end of the list. Body { text, link_type?, link_id? }: text is trimmed, 1 to 1000 characters; link_type is one of ai_gateway_guardrail, agent_control_key, shadow_ai_rule, approval_workflow, training, and link_id the id of an item of that type in the organization; both or neither. At most 200 clauses per policy. Recorded in the policy change history. Refused with 409 while the policy has a pending approval request. Needs policy.edit. Returns the clause with its status.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The policy id" },
    ],
    requestBody: {
      "text": "string (required)",
      "link_type": "ai_gateway_guardrail | agent_control_key | shadow_ai_rule | approval_workflow | training (optional, nullable)",
      "link_id": "integer (optional, nullable)",
    },
    responses: [
      { status: 201, description: "Created" },
      { status: 400, description: "Invalid policy ID, or a field error on text, link_type or link_id ({ message, errors: [{ field, message }] })" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing policy.edit" },
      { status: 404, description: "Policy not found in the organization" },
      { status: 409, description: "The policy has a pending approval request" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'PUT',
    path: '/v1/policies/{id}/clauses/{clauseId}',
    summary: "Update a policy clause",
    description: "Replaces the clause's text and link. Same body and rules as adding a clause; send link_type and link_id as null to remove the link. Text and link changes are recorded in the policy change history. Refused with 409 while the policy has a pending approval request. Needs policy.edit.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The policy id" },
      { name: 'clauseId', in: 'path', type: 'integer', required: true, description: "The clause id" },
    ],
    requestBody: {
      "text": "string (required)",
      "link_type": "string (optional, nullable)",
      "link_id": "integer (optional, nullable)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid policy or clause ID, or a field error on text, link_type or link_id" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing policy.edit" },
      { status: 404, description: "Policy or clause not found in the organization" },
      { status: 409, description: "The policy has a pending approval request" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
  {
    method: 'DELETE',
    path: '/v1/policies/{id}/clauses/{clauseId}',
    summary: "Delete a policy clause",
    description: "Deletes the clause and records it in the policy change history. Refused with 409 while the policy has a pending approval request. Needs policy.edit.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The policy id" },
      { name: 'clauseId', in: 'path', type: 'integer', required: true, description: "The clause id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid policy or clause ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing policy.edit" },
      { status: 404, description: "Policy or clause not found in the organization" },
      { status: 409, description: "The policy has a pending approval request" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Policies",
  },
];

// v1: Risk import endpoints
export const v1RiskImportEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/risk-import/import',
    summary: "Bulk Import Risks Strict",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Risk import",
  },
];

// v1: Use Case Settings endpoints
export const v1UseCaseSettingsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/use-case-org-settings',
    summary: "Get Use Case Org Settings Handler",
    description: "The organization's use case settings: default_geography and default_framework_ids for a new use case, suggest_evidence_on_add (adding a framework to a use case starts an evidence suggestions run, which uses the organization's LLM key; false by default), and evidence_match_max_model_calls (read only: the most model calls one run makes, 300). A missing row reads as no defaults and false. Every member may read them.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Use Case Settings",
  },
  {
    method: 'PUT',
    path: '/v1/use-case-org-settings',
    summary: "Update Use Case Org Settings Handler",
    description: "Requires role: Admin (organization.admin). Partial update: only fields present change. default_geography (1 to 6, or null), default_framework_ids (use case-level framework ids), suggest_evidence_on_add (boolean). Answers 400 for an empty body or an invalid value. The response has the same shape as GET.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Use Case Settings",
  },
];

// v1: Use Case Templates endpoints
export const v1UseCaseTemplatesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/use-case-templates',
    summary: "List the built-in use case templates",
    description: "Read-only library of templates that prefill the \"Create use case\" form. A template suggests a description, goal, target industry, EU AI Act risk classification with its reason, high-risk roles, recommended frameworks (only frameworks a use case can take) and likely risks from the built-in MIT and IBM risk catalogs. Nothing is created: the client fills the form and the user saves the use case. The list is the same for every organization. Text is English; the client translates it. Requires the useCase.edit permission, as creating a use case does.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "The templates, with framework names and risk titles resolved" },
      { status: 401, description: "Missing or invalid token" },
      { status: 403, description: "The role lacks the useCase.edit permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Use Case Templates",
  },
  {
    method: 'GET',
    path: '/v1/use-case-templates/organization',
    summary: "List Org Use Case Templates Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Use Case Templates",
  },
];

// v1: V1/Ai App Lifecycle endpoints
export const v1V1aiAppLifecycleEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/ai-app-lifecycle/summary',
    summary: "Get Ai App Lifecycle Summary Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'GET',
    path: '/v1/ai-app-lifecycle/{id}',
    summary: "Get Ai App Lifecycle Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'GET',
    path: '/v1/ai-app-lifecycle/{id}/history',
    summary: "Get Ai App History Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/ai-app-lifecycle/{id}/go-live',
    summary: "Ai App Go Live Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/ai-app-lifecycle/{id}/retire',
    summary: "Ai App Retire Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/ai-app-lifecycle/{id}/confirm',
    summary: "Ai App Confirm Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
  {
    method: 'GET',
    path: '/v1/ai-app-lifecycle/intake-submissions',
    summary: "Get Pending Ai App Submissions Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai App Lifecycle",
  },
];

// v1: V1/Ai Apps endpoints
export const v1V1aiAppsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/ai-apps',
    summary: "Get All Ai Apps V1",
    description: "The legacy GET /api/ai-apps list plus the lifecycle columns, an optional ?lifecycle_stage= filter, ?search= on name or description, and each app's custom_fields: [{ definition_id, field_key, label, field_type, value }].",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/{id}/use-cases',
    summary: "List Ai App Use Cases",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/{id}/use-cases',
    summary: "Link Ai App Use Case",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'DELETE',
    path: '/v1/ai-apps/{id}/use-cases/{projectId}',
    summary: "Unlink Ai App Use Case",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/ids',
    summary: "Get Ai App Ids V1",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/import/template',
    summary: "Download Ai App Import Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/import',
    summary: "Import Ai Apps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/questionnaires',
    summary: "List Ai App Questionnaires",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/questionnaires',
    summary: "Create Ai App Questionnaire",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'PATCH',
    path: '/v1/ai-apps/questionnaires/{id}',
    summary: "Update Ai App Questionnaire",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'DELETE',
    path: '/v1/ai-apps/questionnaires/{id}',
    summary: "Delete Ai App Questionnaire",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/bulk-assess',
    summary: "Bulk Assess Ai Apps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/assessments',
    summary: "List Ai App Assessments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/assessments/worksheet',
    summary: "Download Ai App Assessment Worksheet",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/assessments/answers',
    summary: "Submit Ai App Assessment Answers",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'POST',
    path: '/v1/ai-apps/assessments/cancel',
    summary: "Cancel Ai App Assessments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'PUT',
    path: '/v1/ai-apps/assessments/{assessmentId}/answers',
    summary: "Answer Ai App Assessment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
  {
    method: 'GET',
    path: '/v1/ai-apps/{id}/assessments',
    summary: "List Ai App Assessments For App",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Apps",
  },
];

// v1: V1/Ai Detection endpoints
export const v1V1aiDetectionEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/ai-detection/scans/{scanId}/suggested-risks/actions',
    summary: "List Suggested Risk Actions Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
    ],
    tag: "v1: V1/Ai Detection",
  },
  {
    method: 'PUT',
    path: '/v1/ai-detection/scans/{scanId}/suggested-risks/actions',
    summary: "Record Suggested Risk Action Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection",
  },
  {
    method: 'DELETE',
    path: '/v1/ai-detection/scans/{scanId}/suggested-risks/actions/{actionId}',
    summary: "Delete Suggested Risk Action Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection",
  },
  {
    method: 'GET',
    path: '/v1/ai-detection/scans/{scanId}/findings',
    summary: "Get Scan Findings V1 Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection",
  },
  {
    method: 'PATCH',
    path: '/v1/ai-detection/scans/{scanId}/findings/{findingId}/governance',
    summary: "Update Governance Status V1 Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection",
  },
  {
    method: 'POST',
    path: '/v1/ai-detection/scans/{scanId}/suggested-risks/risks',
    summary: "Add Suggested Risk To Register Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection",
  },
];

// v1: V1/Ai Detection Repositories endpoints
export const v1V1aiDetectionRepositoriesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/ai-detection-repositories/webhook-config',
    summary: "Get Webhook Config Controller",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Ai Detection Repositories",
  },
];

// v1: V1/Ai Gateway/Raw Prompts endpoints
export const v1V1aiGatewayrawPromptsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/ai-gateway/raw-prompts',
    summary: "List the original AI Gateway prompts that are kept",
    description: "Newest first, without their text. Needs the gatewayRawPrompts.read permission, which only a custom role can hold. Every answer has Cache-Control: no-store.",
    requiresAuth: true,
    parameters: [
      { name: 'endpoint_id', in: 'query', type: 'integer', required: false, description: "The endpoint_id" },
      { name: 'outcome', in: 'query', type: 'string', required: false, description: "What the guardrails decided" },
      { name: 'from', in: 'query', type: 'string', required: false, description: "ISO date or date and time" },
      { name: 'to', in: 'query', type: 'string', required: false, description: "ISO date (the whole day) or date and time" },
      { name: 'before_id', in: 'query', type: 'integer', required: false, description: "next_before_id of the page before" },
      { name: 'limit', in: 'query', type: 'integer', required: false, description: "The limit" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_filter" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - the role does not hold gatewayRawPrompts.read" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code ai_gateway_unavailable or ai_gateway_error" },
      { status: 503, description: "error is { message, code } with code permission_check_failed" },
      { status: 504, description: "error is { message, code } with code ai_gateway_timeout" },
    ],
    tag: "v1: V1/Ai Gateway/Raw Prompts",
  },
  {
    method: 'POST',
    path: '/v1/ai-gateway/raw-prompts/{ref}/read',
    summary: "Read one original AI Gateway prompt",
    description: "Every reading is recorded in the audit ledger before the prompt is answered; without that entry there is no prompt. Needs the gatewayRawPrompts.read permission. Every answer has Cache-Control: no-store. Can take up to 60 seconds for a very large prompt.",
    requiresAuth: true,
    parameters: [
      { name: 'ref', in: 'path', type: 'string', required: true, description: "The ref" },
    ],
    requestBody: {
      "logId": "integer (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_reference or invalid_log_id" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - the role does not hold gatewayRawPrompts.read" },
      { status: 404, description: "data is { message, code } with code not_stored or removed_by_retention" },
      { status: 409, description: "data is { message, code } with code audit_ledger_off, store_off or unreadable" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code ai_gateway_unavailable or ai_gateway_error" },
      { status: 503, description: "error is { message, code } with code audit_ledger_unavailable or permission_check_failed" },
      { status: 504, description: "error is { message, code } with code ai_gateway_timeout" },
    ],
    tag: "v1: V1/Ai Gateway/Raw Prompts",
  },
];

// v1: V1/Auth endpoints
export const v1V1authEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/auth/session',
    summary: "Get Auth Session",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Auth",
  },
];

// v1: V1/Change Notices endpoints
export const v1V1changeNoticesEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/change-notices/{id}/view',
    summary: "View Change Notice Handler",
    description: "Counts a visit to a page's change notice and says whether to show it. Stops after the user dismisses it, after 3 visits, or 90 days after the user first saw it; skipped for accounts created after the first time anyone in the organization saw it. A refusal writes nothing. A token with no organization always gets show false.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'string', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid notice id" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Change Notices",
  },
  {
    method: 'PUT',
    path: '/v1/change-notices/{id}/dismissed',
    summary: "Set Change Notice Dismissed Handler",
    description: "Dismisses the signed-in user's change notice, or restores it when dismissed is false (Undo).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'string', required: true, description: "The id" },
    ],
    requestBody: {
      "dismissed": "boolean (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid notice id or body" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Change Notices",
  },
];

// v1: V1/Copilot Usage endpoints
export const v1V1copilotUsageEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/copilot-usage/settings',
    summary: "Get Copilot usage connection, teams and settings",
    description: "The Microsoft 365 connection, the teams covered, the settings (defaults when nothing is saved) and the Admins who can be notified about findings.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'PUT',
    path: '/v1/copilot-usage/settings',
    summary: "Update Copilot usage settings",
    description: "Saves the fields sent and leaves the others as they are. Works before Microsoft 365 is connected. Answers the settings as saved.",
    requiresAuth: true,
    requestBody: {
      "ai_app_id": "integer (optional, nullable)",
      "llm_key_id": "integer (optional, nullable)",
      "daily_limit": "integer (optional)",
      "retention_days": "integer (optional)",
      "show_employee_names": "boolean (optional)",
      "earlier_days": "0 | 7 | 30 (optional)",
      "notify_owner": "boolean (optional)",
      "notify_user_ids": "array (optional, nullable)",
      "confirm_earlier_prompts": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_settings, invalid_ai_app, invalid_llm_key, invalid_daily_limit, invalid_retention_days, invalid_show_employee_names, invalid_earlier_days, earlier_prompts_not_confirmed, invalid_notify_owner or invalid_notify_users" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'PUT',
    path: '/v1/copilot-usage/teams',
    summary: "Replace the teams Copilot usage covers",
    description: "Replaces the whole list, in the order sent; an empty list clears it. Needs an active connection.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_teams, invalid_group_id, duplicate_group, too_many_teams or invalid_team_name" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code not_connected" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/teams/check',
    summary: "Count the people in a Microsoft Entra group",
    description: "Asks Microsoft how many people the group holds, nested groups included. The group does not have to be saved; nothing is stored.",
    requiresAuth: true,
    requestBody: {
      "group_id": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_group_id" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or Microsoft 365 has no such group: data is { message, code } with code group_not_found" },
      { status: 409, description: "data is { message, code } with code not_connected or app_registration_missing" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/prompts/preview',
    summary: "Read recent Copilot prompts of the saved teams",
    description: "For test tenants; off unless the deployment lists the organization in COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS. Reads the chosen period live from Microsoft and answers the newest 200 prompts of up to 50 people. Each prompt has the result of its check when the viewer may open the results. Nothing is stored; each view is recorded in the audit ledger.",
    requiresAuth: true,
    requestBody: {
      "period": "24h | 7d | 30d | all (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_period" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code prompt_preview_off or group_not_found" },
      { status: 409, description: "data is { message, code } with code not_connected, no_teams, audit_ledger_off, permission_missing or app_registration_missing" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code period_too_long or read_too_slow (reading took over 30 seconds, the second one for 24h), microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/connection/notice',
    summary: "Confirm that employees were told about Copilot usage checks",
    description: "Needed before the first sign-in. Answers the connection.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/connection/sign-in',
    summary: "Start the Microsoft administrator sign-in",
    description: "Answers the Microsoft address to send the browser to.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code notice_required" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code app_registration_missing (no Microsoft app registration)" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/connection/sign-in/complete',
    summary: "Complete the Microsoft administrator sign-in",
    description: "Takes the code and state Microsoft returned and answers the address of the admin consent page.",
    requiresAuth: true,
    requestBody: {
      "code": "string (required)",
      "state": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_state, not_admin, nonce_mismatch, no_tenant or exchange_failed" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code disconnect_first or app_registration_missing (no Microsoft app registration)" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/connection/consent/complete',
    summary: "Complete the Microsoft admin consent",
    description: "Stores the tenant of the sign-in and makes a test call. Send error when Microsoft returned one; its text is not kept. Answers the connection, which can be pending (consent_not_ready) or not_connected (consent_declined).",
    requiresAuth: true,
    requestBody: {
      "state": "string (required)",
      "error": "string (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_state" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code tenant_in_use, disconnect_first or app_registration_missing (no Microsoft app registration)" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/connection/check',
    summary: "Check the Microsoft 365 connection again",
    description: "Repeats the test call without a new sign-in. Answers the connection.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code not_connected or app_registration_missing (no Microsoft app registration)" },
      { status: 500, description: "Internal server error" },
      { status: 502, description: "error is { message, code } with code microsoft_unavailable or microsoft_error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'DELETE',
    path: '/v1/copilot-usage/connection',
    summary: "Disconnect Microsoft 365 from Copilot usage",
    description: "Removes the tenant and its teams. Settings, reviewers and the employee notice stay. Harmless when nothing is connected. Answers the connection.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code sync_in_progress" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/app-registration',
    summary: "Get the Microsoft app registration of Copilot usage",
    description: "Answers which app registration applies (the organization's own wins over the deployment's), its client ID, certificate thumbprint and expiry, and the redirect URI. Never the certificate, the private key or the hash key.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'PUT',
    path: '/v1/copilot-usage/app-registration',
    summary: "Save the organization's own Microsoft app registration",
    description: "Saves or replaces the organization's own app registration, checked first: a GUID client ID, a PEM certificate that has not expired and the unencrypted PEM private key that belongs to it. The certificate and the key are stored encrypted and never returned. While Microsoft 365 is connected, only a new certificate and key for the organization's own saved registration with the same client ID are accepted. Answers the registration as GET does.",
    requiresAuth: true,
    requestBody: {
      "clientId": "string (required)",
      "certificate": "string (required)",
      "privateKey": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_app_registration (a field missing, not text or over 20,000 characters), invalid_client_id, invalid_certificate, certificate_expired, invalid_private_key or key_mismatch" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code disconnect_first (Microsoft 365 is connected and the client ID differs or the organization has no saved registration of its own)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'DELETE',
    path: '/v1/copilot-usage/app-registration',
    summary: "Remove the organization's own Microsoft app registration",
    description: "Removes the organization's own app registration; the deployment's, if any, applies again. The hash key stays. Refused while Microsoft 365 is connected. Answers the registration as GET does.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code disconnect_first (Microsoft 365 is connected)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/purposes',
    summary: "Get the Copilot usage purposes",
    description: "The purposes by name, with what the Sensitive uses tab needs to edit them.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/purposes',
    summary: "Add a Copilot usage purpose",
    description: "Only the name is required. The defaults are no description, no examples, the rule needs_approval, no owner, no policy and switched off.",
    requiresAuth: true,
    requestBody: {
      "name": "string (required)",
      "description": "string (optional)",
      "examples": "array (optional)",
      "rule": "prohibited | needs_approval (optional)",
      "owner_id": "integer (optional, nullable)",
      "policy_id": "integer (optional, nullable)",
      "enabled": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_purpose, invalid_owner, owner_required, invalid_policy or too_many_purposes" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 409, description: "data is { message, code } with code duplicate_purpose" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/purposes/starter',
    summary: "Add the starter list of purposes",
    description: "Adds six purposes in the language of the caller, switched off and without an owner. One that was added before, in any language, is skipped, and so is a name that exists already. Answers the purposes added.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code too_many_purposes" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'PUT',
    path: '/v1/copilot-usage/purposes/{id}',
    summary: "Update a Copilot usage purpose",
    description: "Saves the fields sent and leaves the others as they are.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "name": "string (optional)",
      "description": "string (optional)",
      "examples": "array (optional)",
      "rule": "prohibited | needs_approval (optional)",
      "owner_id": "integer (optional, nullable)",
      "policy_id": "integer (optional, nullable)",
      "enabled": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_purpose, invalid_owner, owner_required or invalid_policy" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code purpose_not_found" },
      { status: 409, description: "data is { message, code } with code duplicate_purpose" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'DELETE',
    path: '/v1/copilot-usage/purposes/{id}',
    summary: "Delete a Copilot usage purpose",
    description: "Its approvals are deleted too. Answers the purpose as it was.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code purpose_not_found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/approvals',
    summary: "Add an approval of a Copilot usage purpose",
    description: "Links the use case to the Copilot app of the settings when it is not linked yet.",
    requiresAuth: true,
    requestBody: {
      "purpose_id": "integer (required)",
      "project_id": "integer (required)",
      "group_ids": "array (required, nullable)",
      "starts_on": "string (required)",
      "ends_on": "string (optional, nullable)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_approval, invalid_use_case or too_many_approvals" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled. Data is { message, code } with code not_a_member when the caller was removed from the organization meanwhile" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code purpose_not_found" },
      { status: 409, description: "data is { message, code } with code no_ai_app, use_case_not_approved or purpose_prohibited" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'PUT',
    path: '/v1/copilot-usage/approvals/{id}',
    summary: "Update an approval of a Copilot usage purpose",
    description: "Saves the fields sent and leaves the others as they are. Links the use case to the Copilot app of the settings when it is not linked. Groups the approval already has may stay after their team was removed.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "purpose_id": "integer (optional)",
      "project_id": "integer (optional)",
      "group_ids": "array (optional, nullable)",
      "starts_on": "string (optional)",
      "ends_on": "string (optional, nullable)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "data is { message, code } with code invalid_approval or invalid_use_case" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled. Data is { message, code } with code not_a_member when the caller was removed from the organization meanwhile" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code approval_not_found or purpose_not_found" },
      { status: 409, description: "data is { message, code } with code no_ai_app, use_case_not_approved or purpose_prohibited" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'DELETE',
    path: '/v1/copilot-usage/approvals/{id}',
    summary: "Delete an approval of a Copilot usage purpose",
    description: "The use case stays linked to the Copilot app.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code approval_not_found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/access',
    summary: "Get what the caller may open in Copilot usage",
    description: "Open to every member of an organization with the extension enabled.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/coverage',
    summary: "Get what Copilot usage did and did not check",
    description: "The prompts of the last 30 UTC days, in all and per day, app and team, the people of the current teams by the latest check of each person, read live, and the number of open findings. All of it comes from what the checks stored; Microsoft is not asked. While the status is waiting, every number is 0, the lists by day, app and team are empty and people is null. With employee names off, the numbers of people are rounded to the nearest 5, or left out when one of them is from 1 to 4.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default) (data is { message, code } with code results_not_allowed), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/findings',
    summary: "List the Copilot usage findings",
    description: "Open findings first, then by the latest prompt, at most 1000. All of it comes from what the checks stored; Microsoft is not asked, and prompt text is never stored. With employee names off, team is null for one that is not covered any more or is too small to be named. A finding of 1 to 4 people then has people null, prompts null when below 5, and only the day in first_seen_at and last_seen_at (noon UTC).",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default) (data is { message, code } with code results_not_allowed), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'GET',
    path: '/v1/copilot-usage/findings/{id}',
    summary: "Get the apps and the employees behind a Copilot usage finding",
    description: "Counted from the flagged prompts that are still stored: the retention period and disconnecting Microsoft 365 delete them, so the numbers can be lower than those of the finding. With employee names off, people is null, and so are stored_prompts and apps for a finding of 1 to 4 people. Never holds prompt text.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default) (data is { message, code } with code results_not_allowed), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code finding_not_found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
  {
    method: 'POST',
    path: '/v1/copilot-usage/findings/{id}/dismiss',
    summary: "Dismiss a Copilot usage finding",
    description: "Closes an open finding with a reason. It cannot be opened again. Later prompts that match the same sensitive use can open a new finding.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "reason": "wrong_use | fictional_data | acceptable_use | other (required)",
      "version": "string (required)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "No known reason, or another field was sent: data is { message, code } with code invalid_dismiss_reason" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the organization.admin permission (Admin by default) (data is { message, code } with code results_not_allowed), and the extension enabled" },
      { status: 404, description: "Copilot usage is not available to the organization, or data is { message, code } with code finding_not_found" },
      { status: 409, description: "data is { message, code } with code finding_closed when it is closed already, or finding_changed when version is missing or prompts joined since the list was read" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Copilot Usage",
  },
];

// v1: V1/Dashboard endpoints
export const v1V1dashboardEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/dashboard/preferences',
    summary: "Get Dashboard Preferences Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Dashboard",
  },
  {
    method: 'PUT',
    path: '/v1/dashboard/preferences',
    summary: "Update Dashboard Preferences Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Dashboard",
  },
];

// v1: V1/Framework Evidence Suggestions endpoints
export const v1V1frameworkEvidenceSuggestionsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/framework-evidence-suggestions/projects/{projectId}/frameworks/{frameworkId}/status',
    summary: "Get the evidence suggestion status of a framework on a use case",
    description: "The state of the last suggestion run for the use case and framework, the counts of suggestions the caller sees by status, the number of the use case's files without any AI analysis, and whether the organization has an LLM key. A run is queued when the framework is added to the use case and by POST .../analyze-and-match. Needs read access to the use case.",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The use case id" },
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "The framework id: 1 (EU AI Act) or a bundled use case framework" },
    ],
    responses: [
      { status: 200, description: "The status" },
      { status: 400, description: "An id is not a positive integer" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "No read access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Framework Evidence Suggestions",
  },
  {
    method: 'GET',
    path: '/v1/framework-evidence-suggestions/projects/{projectId}/frameworks/{frameworkId}/suggestions',
    summary: "List evidence suggestions for a framework on a use case",
    description: "Suggestions pairing one of the use case's files with one of the framework's requirements, best match first. Only suggestions whose file the caller may read, whose requirement is still on the use case, and that are not private to another user (a match from a private analysis is shown to its author only). A suggestion awaiting a decision whose file has since been linked to the requirement is left out. Needs read access to the use case.",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The use case id" },
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "The framework id: 1 (EU AI Act) or a bundled use case framework" },
      { name: 'status', in: 'query', type: 'string', required: false, description: "Defaults to suggested" },
      { name: 'entity_type', in: 'query', type: 'string', required: false, description: "With impl_id: only this requirement" },
      { name: 'impl_id', in: 'query', type: 'integer', required: false, description: "With entity_type: only this requirement (the use case's row id)" },
    ],
    responses: [
      { status: 200, description: "The suggestions; empty for a framework that gets none" },
      { status: 400, description: "Invalid status, or only one of entity_type and impl_id" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "No read access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Framework Evidence Suggestions",
  },
  {
    method: 'POST',
    path: '/v1/framework-evidence-suggestions/projects/{projectId}/frameworks/{frameworkId}/analyze-and-match',
    summary: "Analyze the use case's unanalyzed files, then match them to the framework",
    description: "Queues a run that analyzes, as the caller and with public visibility, the use case's files that have no AI analysis at all (at most 25 per run, through the same analysis as POST /api/evidence-ai/analyze/{fileId}; a file with no extractable text is skipped from then on, and one whose analysis failed is retried after 24 hours, with no fallback analysis stored), then matches the files with an analysis the caller can see against the framework's requirements (at most 50 files per run, newest analyses first, skipping a file whose analysis and requirements have not changed since it was last matched; the next run takes the rest). The analysis never links a file to a control. With no unanalyzed files it only matches again. When a run of this use case and framework is already running, nothing new is queued and the status shows that run; if that run only matches, this request is recorded and its run starts, as the caller, when that run finishes. Needs write access to the use case, framework.edit and fileManager.contribute, and an LLM key.",
    requiresAuth: true,
    parameters: [
      { name: 'projectId', in: 'path', type: 'integer', required: true, description: "The use case id" },
      { name: 'frameworkId', in: 'path', type: 'integer', required: true, description: "The framework id: 1 (EU AI Act) or a bundled use case framework" },
    ],
    responses: [
      { status: 202, description: "Queued; the status after queueing" },
      { status: 400, description: "An id is not a positive integer, the framework gets no suggestions, or the organization has no LLM key" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing framework.edit or fileManager.contribute, or no write access to the use case" },
      { status: 404, description: "Use case not found in the organization, or the framework is not on it" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Framework Evidence Suggestions",
  },
  {
    method: 'POST',
    path: '/v1/framework-evidence-suggestions/{id}/accept',
    summary: "Accept an evidence suggestion",
    description: "Links the suggested file to the requirement as evidence (file_entity_links, link_type evidence), the link attaching the file in the requirement's drawer writes, and records who decided and when. The requirement's status is not changed. Needs write access to the use case, framework.edit, and read access to the file. Refused while the use case has a pending approval request.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The suggestion id" },
    ],
    responses: [
      { status: 200, description: "Accepted" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing framework.edit, no write access to the use case or the file, or the use case has a pending approval request" },
      { status: 404, description: "Suggestion not found in the organization" },
      { status: 409, description: "Already accepted or dismissed, or the requirement is no longer on the use case" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Framework Evidence Suggestions",
  },
  {
    method: 'POST',
    path: '/v1/framework-evidence-suggestions/{id}/dismiss',
    summary: "Dismiss an evidence suggestion",
    description: "Records the dismissal and who decided. A dismissed suggestion is not suggested again for the same file and requirement. Needs write access to the use case, framework.edit, and read access to the file.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The suggestion id" },
    ],
    responses: [
      { status: 200, description: "Dismissed" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Missing framework.edit, or no write access to the use case or the file" },
      { status: 404, description: "Suggestion not found in the organization" },
      { status: 409, description: "Already accepted or dismissed" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Framework Evidence Suggestions",
  },
];

// v1: V1/Groups endpoints
export const v1V1groupsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/groups',
    summary: "List Groups",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'POST',
    path: '/v1/groups',
    summary: "Create Group",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'GET',
    path: '/v1/groups/{id}',
    summary: "Get Group By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'PATCH',
    path: '/v1/groups/{id}',
    summary: "Update Group By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'DELETE',
    path: '/v1/groups/{id}',
    summary: "Delete Group By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'GET',
    path: '/v1/groups/{id}/members',
    summary: "List Group Members",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'POST',
    path: '/v1/groups/{id}/members',
    summary: "Add Group Members",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'PUT',
    path: '/v1/groups/{id}/members',
    summary: "Set Group Members",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'DELETE',
    path: '/v1/groups/{id}/members/{userId}',
    summary: "Remove Group Member",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'GET',
    path: '/v1/groups/projects/{projectId}/groups',
    summary: "List Project Groups",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
  {
    method: 'PUT',
    path: '/v1/groups/projects/{projectId}/groups',
    summary: "Set Project Groups",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Groups",
  },
];

// v1: V1/Home endpoints
export const v1V1homeEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/home/queue',
    summary: "Get Home Queue Handler",
    description: "Everything that needs the signed-in user's action in the token's organization, merged and sorted (overdue first, then due soonest, then oldest waiting). A source that failed is reported as `unavailable` with no items, never as an empty list; a source or count the user may not see is absent, as is the prompts count when no AI Gateway is configured. Titles are built on the client from these structured fields.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Home",
  },
];

// v1: V1/Imported Framework Assessments endpoints
export const v1V1importedFrameworkAssessmentsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/imported-framework-assessments/projects/{projectId}',
    summary: "List Project Links",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'POST',
    path: '/v1/imported-framework-assessments/projects/{projectId}',
    summary: "Attach To Project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'DELETE',
    path: '/v1/imported-framework-assessments/projects/{projectId}/{linkId}',
    summary: "Detach From Project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'GET',
    path: '/v1/imported-framework-assessments/links/{linkId}/tree',
    summary: "Get Link Tree",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'GET',
    path: '/v1/imported-framework-assessments/links/{linkId}/dashboard',
    summary: "Get Link Dashboard",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'GET',
    path: '/v1/imported-framework-assessments/links/{linkId}/impl/{level}/{implId}',
    summary: "Get Impl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'PATCH',
    path: '/v1/imported-framework-assessments/links/{linkId}/impl/{level}/{implId}',
    summary: "Update Impl",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'GET',
    path: '/v1/imported-framework-assessments/links/{linkId}/impl/{level}/{implId}/risks',
    summary: "Get Impl Risks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
  {
    method: 'PUT',
    path: '/v1/imported-framework-assessments/links/{linkId}/impl/{level}/{implId}/risks',
    summary: "Replace Impl Risks",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Imported Framework Assessments",
  },
];

// v1: V1/Intake Form Review Time endpoints
export const v1V1intakeFormReviewTimeEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/intake-form-review-time/{formId}',
    summary: "Get Intake Form Review Time",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Intake Form Review Time",
  },
  {
    method: 'PUT',
    path: '/v1/intake-form-review-time/{formId}',
    summary: "Update Intake Form Review Time",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Intake Form Review Time",
  },
];

// v1: V1/Lifecycle Settings endpoints
export const v1V1lifecycleSettingsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/lifecycle-settings',
    summary: "Get Lifecycle Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Lifecycle Settings",
  },
  {
    method: 'PATCH',
    path: '/v1/lifecycle-settings',
    summary: "Update Lifecycle Settings Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Lifecycle Settings",
  },
];

// v1: V1/Llm Keys endpoints
export const v1V1llmKeysEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/llm-keys',
    summary: "Create an LLM key, checked with its provider first",
    description: "Checks the key with its provider before saving: one free request (Anthropic GET /v1/models/{model}, OpenAI GET /v1/models, OpenRouter GET /api/v1/key, Custom GET {url}/models; the other providers GET their models list) sent with the key and its custom headers, 8 second timeout. A refusal is a 400 with data.code workspace_required, invalid_key or model_unavailable. When the provider cannot be reached (network error, timeout, 5xx, 429, or a Custom URL the outbound policy refuses) the answer is a 409 with data.code unreachable, unless the body sets skip_verification: true, which saves the key unchecked. A rejected key is never saved, even with skip_verification. data.reason, when present, names a more specific cause: bad_characters (400, the key has characters no key can have), cannot_list_models (409, a 401/403 saying the key lacks the permission to list models) or model_not_listed (409, a Custom endpoint or one of the other providers whose models list lacks the model; ids equal to model:latest or ending in /model count as listed). With no model the check uses the default model the Advisor uses. Anthropic keys not tied to a workspace need the anthropic-workspace-id custom header.",
    requiresAuth: true,
    requestBody: {
      "name": "Anthropic | OpenAI | OpenRouter | Custom | Gemini | Mistral | xAI | Cohere | Groq | DeepSeek | Together | Fireworks (required)",
      "key": "string (required)",
      "model": "string (required)",
      "url": "string (optional)",
      "custom_headers": "object (optional, nullable)",
      "skip_verification": "boolean (optional)",
    },
    responses: [
      { status: 201, description: "Created; the key is not returned" },
      { status: 400, description: "Invalid body, or the provider rejected the key: data is { message, code } with code workspace_required, invalid_key or model_unavailable" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 409, description: "The provider could not be reached to check the key: data is { message, code: unreachable }. Resend with skip_verification: true to save anyway." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Llm Keys",
  },
  {
    method: 'PATCH',
    path: '/v1/llm-keys/{id}',
    summary: "Update an LLM key, checked with its provider first",
    description: "Checks the key with its provider before saving when the body changes the provider, key, URL, model or headers (unsent fields keep their stored values). A change of provider or endpoint must send the key again (otherwise 400, before any provider call), and drops the stored custom headers unless the body sends custom_headers. A url without a name applies only to a Custom key: one free request (Anthropic GET /v1/models/{model}, OpenAI GET /v1/models, OpenRouter GET /api/v1/key, Custom GET {url}/models; the other providers GET their models list) sent with the key and its custom headers, 8 second timeout. A refusal is a 400 with data.code workspace_required, invalid_key or model_unavailable. When the provider cannot be reached (network error, timeout, 5xx, 429, or a Custom URL the outbound policy refuses) the answer is a 409 with data.code unreachable, unless the body sets skip_verification: true, which saves the key unchecked. A rejected key is never saved, even with skip_verification. data.reason, when present, names a more specific cause: bad_characters (400, the key has characters no key can have), cannot_list_models (409, a 401/403 saying the key lacks the permission to list models) or model_not_listed (409, a Custom endpoint or one of the other providers whose models list lacks the model; ids equal to model:latest or ending in /model count as listed). With no model the check uses the default model the Advisor uses. Anthropic keys not tied to a workspace need the anthropic-workspace-id custom header.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "name": "Anthropic | OpenAI | OpenRouter | Custom | Gemini | Mistral | xAI | Cohere | Groq | DeepSeek | Together | Fireworks (optional)",
      "key": "string (optional)",
      "model": "string (optional)",
      "url": "string (optional)",
      "custom_headers": "object (optional, nullable)",
      "skip_verification": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Updated; the key is not returned" },
      { status: 400, description: "Invalid body, or the provider rejected the key: data is { message, code } with code workspace_required, invalid_key or model_unavailable" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 404, description: "No LLM key with this id in the organization" },
      { status: 409, description: "The provider could not be reached to check the key: data is { message, code: unreachable }. Resend with skip_verification: true to save anyway." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Llm Keys",
  },
  {
    method: 'POST',
    path: '/v1/llm-keys/models',
    summary: "List the chat models a key can use, before it is saved",
    description: "One request to the provider's own models list (Anthropic GET /v1/models, Gemini GET {url}/models, Cohere GET /v1/models?endpoint=chat, Custom GET {url}/models; the other providers GET their models list) sent with the key and its custom headers, 8 second timeout per page, at most 8 MiB read per page, paged lists followed for at most 5 pages and 15 seconds in all. Only chat models are returned: the provider's own capability fields where it has them, and ids naming embeddings, speech, audio, images, moderation, reranking, guard, realtime, video or OCR models, and legacy completion-only base models (babbage, davinci), are left out. Models are sorted with defaultModel first when listed, then by name. defaultModel is the model the form picks first: claude-haiku-4-5-20251001 for Anthropic, gpt-4.1-mini for OpenAI, openai/gpt-4o-mini for OpenRouter, otherwise the provider default the server uses (null for Custom); a key saved without a model still runs on the server default. complete is false when pages were left unread or the 15 seconds ran out. A refused key is a 400 with data.code invalid_key (data.reason bad_characters when the key has characters no key can have); a list that could not be read (network error, timeout, 5xx, 429, a 401/403 for a key that may not list models, a Custom URL the outbound policy refuses, or a body that is not a models list) is a 409 with data.code unreachable. The key is never returned. The body is checked as for POST /v1/llm-keys: a known provider, a url for Custom (ignored for the other providers, which use their fixed URL), custom_headers as string pairs.",
    requiresAuth: true,
    requestBody: {
      "name": "Anthropic | OpenAI | OpenRouter | Custom | Gemini | Mistral | xAI | Cohere | Groq | DeepSeek | Together | Fireworks (required)",
      "key": "string (required)",
      "url": "string (optional)",
      "custom_headers": "object (optional, nullable)",
    },
    responses: [
      { status: 200, description: "The chat models the key can use" },
      { status: 400, description: "Invalid body, or the provider rejected the key: data is { message, code: invalid_key, reason? }" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 409, description: "The models list could not be read: data is { message, code: unreachable }. The form falls back to typing the model." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Llm Keys",
  },
  {
    method: 'GET',
    path: '/v1/llm-keys/{id}/models',
    summary: "List the chat models a saved key can use",
    description: "One request to the provider's own models list (Anthropic GET /v1/models, Gemini GET {url}/models, Cohere GET /v1/models?endpoint=chat, Custom GET {url}/models; the other providers GET their models list) sent with the key and its custom headers, 8 second timeout per page, at most 8 MiB read per page, paged lists followed for at most 5 pages and 15 seconds in all. Only chat models are returned: the provider's own capability fields where it has them, and ids naming embeddings, speech, audio, images, moderation, reranking, guard, realtime, video or OCR models, and legacy completion-only base models (babbage, davinci), are left out. Models are sorted with defaultModel first when listed, then by name. defaultModel is the model the form picks first: claude-haiku-4-5-20251001 for Anthropic, gpt-4.1-mini for OpenAI, openai/gpt-4o-mini for OpenRouter, otherwise the provider default the server uses (null for Custom); a key saved without a model still runs on the server default. complete is false when pages were left unread or the 15 seconds ran out. A refused key is a 400 with data.code invalid_key (data.reason bad_characters when the key has characters no key can have); a list that could not be read (network error, timeout, 5xx, 429, a 401/403 for a key that may not list models, a Custom URL the outbound policy refuses, or a body that is not a models list) is a 409 with data.code unreachable. The key is never returned. Uses the stored key, URL and custom headers of the LLM key with this id in the caller's organization.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "The chat models the key can use" },
      { status: 400, description: "The provider rejected the stored key: data is { message, code: invalid_key, reason? }" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden - requires the llmKeys.admin permission (Admin by default)" },
      { status: 404, description: "No LLM key with this id in the organization" },
      { status: 409, description: "The models list could not be read: data is { message, code: unreachable }. The form falls back to typing the model." },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Llm Keys",
  },
];

// v1: V1/Mcp Calls endpoints
export const v1V1mcpCallsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/mcp-calls',
    summary: "List calls to the MCP server",
    description: "Calls to /api/mcp, one per JSON-RPC request from an authenticated user, newest first. scope=organization (the default) lists the calls made with tokens for the session's organization, for its Admins. scope=deployment lists the calls without an organization (a pure super admin's, and super admins' calls to the deployment tools), for super admins. Tool arguments are stored with secret-looking values redacted and are capped at 4 KB; tool results are not stored.",
    requiresAuth: true,
    parameters: [
      { name: 'scope', in: 'query', type: 'string', required: false, description: "Whose calls: the session's organization (Admins), or the deployment-wide ones (super admins)." },
      { name: 'outcome', in: 'query', type: 'string', required: false, description: "Only calls that ended this way." },
      { name: 'tool', in: 'query', type: 'string', required: false, description: "Only calls to this tool, for example list_risks." },
      { name: 'userId', in: 'query', type: 'integer', required: false, description: "Only calls by this user." },
      { name: 'page', in: 'query', type: 'integer', required: false, description: "Page number, 1 to 10000." },
      { name: 'pageSize', in: 'query', type: 'integer', required: false, description: "Entries per page, 1 to 100." },
    ],
    responses: [
      { status: 200, description: "One page of calls, newest first, with the total that matches the filters and the tool names that have calls (for the tool filter)" },
      { status: 400, description: "Invalid scope, page, pageSize, userId, outcome or tool" },
      { status: 401, description: "Not signed in" },
      { status: 403, description: "Not an Admin of the session's organization (scope=organization), or not a super admin (scope=deployment)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Mcp Calls",
  },
];

// v1: V1/Model Inventories endpoints
export const v1V1modelInventoriesEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/model-inventories',
    summary: "Create New Model Inventory",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Model Inventories",
  },
  {
    method: 'PATCH',
    path: '/v1/model-inventories/{id}',
    summary: "Update Model Inventory By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Model Inventories",
  },
];

// v1: V1/Model Risks endpoints
export const v1V1modelRisksEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/model-risks',
    summary: "Create New Model Risk",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Model Risks",
  },
  {
    method: 'PATCH',
    path: '/v1/model-risks/{id}',
    summary: "Update Model Risk By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Model Risks",
  },
];

// v1: V1/Oauth endpoints
export const v1V1oauthEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/oauth/authorization-requests',
    summary: "Get Authorization Request Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
  {
    method: 'POST',
    path: '/v1/oauth/authorization-requests/decision',
    summary: "Decide Authorization Request Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
  {
    method: 'GET',
    path: '/v1/oauth/connections',
    summary: "List Connections Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
  {
    method: 'DELETE',
    path: '/v1/oauth/connections/{id}',
    summary: "Revoke Connection Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
  {
    method: 'GET',
    path: '/v1/oauth/.well-known/oauth-authorization-server',
    summary: "Get Issuer Relative Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
  {
    method: 'GET',
    path: '/v1/oauth/.well-known/openid-configuration',
    summary: "Get Issuer Relative Metadata",
    requiresAuth: false,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Oauth",
  },
];

// v1: V1/Organization Use Case Templates endpoints
export const v1V1organizationUseCaseTemplatesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/organization-use-case-templates',
    summary: "List Org Use Case Templates Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'POST',
    path: '/v1/organization-use-case-templates',
    summary: "Create Org Use Case Template Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'GET',
    path: '/v1/organization-use-case-templates/{id}',
    summary: "Get Org Use Case Template Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'PUT',
    path: '/v1/organization-use-case-templates/{id}',
    summary: "Update Org Use Case Template Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'DELETE',
    path: '/v1/organization-use-case-templates/{id}',
    summary: "Delete Org Use Case Template Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'GET',
    path: '/v1/organization-use-case-templates/{id}/missing',
    summary: "Get Org Use Case Template Missing Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
  {
    method: 'POST',
    path: '/v1/organization-use-case-templates/{id}/apply',
    summary: "Apply Org Use Case Template Missing Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Organization Use Case Templates",
  },
];

// v1: V1/Policy Templates endpoints
export const v1V1policyTemplatesEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/policy-templates',
    summary: "List Policy Templates",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
  {
    method: 'POST',
    path: '/v1/policy-templates',
    summary: "Create Policy Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
  {
    method: 'GET',
    path: '/v1/policy-templates/{id}',
    summary: "Get Policy Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
  {
    method: 'PATCH',
    path: '/v1/policy-templates/{id}',
    summary: "Update Policy Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
  {
    method: 'DELETE',
    path: '/v1/policy-templates/{id}',
    summary: "Delete Policy Template",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
  {
    method: 'POST',
    path: '/v1/policy-templates/from-policy',
    summary: "Create Policy Template From Policy",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Policy Templates",
  },
];

// v1: V1/Projects endpoints
export const v1V1projectsEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/projects',
    summary: "Create Project",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'PATCH',
    path: '/v1/projects/{id}',
    summary: "Update Project By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'DELETE',
    path: '/v1/projects/{id}',
    summary: "Delete Project By Id V1",
    description: "Deletes a use case and, when archive_risks_linked_only_here is true, archives the active risks linked to it and to no other use case in the same transaction. An archived risk with no use case link is visible only to Admins, its owner and its approver, while an active one is visible to everyone in the organization, so archiving keeps them private. The set of risks is read at the moment of the delete, after the use case row is locked. Any failure rolls back the archive and the delete together. Each archived risk gets a deletion entry in its change history and loses its policy links, and the organization's risk deleted automation runs once for the batch, as with the bulk archive. Same access as DELETE /api/projects/{id} (useCase.edit and write access to the use case); archiving also needs risks.edit. The legacy DELETE /api/projects/{id} never archives.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
      { name: 'archive_risks_linked_only_here', in: 'query', type: 'string', required: true, description: "true archives the active risks linked only to this use case; false keeps them active (they then become visible to everyone in the organization). Required, given once." },
    ],
    responses: [
      { status: 202, description: "Deleted. Body data: { deleted: true, archived_risk_ids: number[] } (empty unless archiving was asked for)" },
      { status: 400, description: "Invalid id, or archive_risks_linked_only_here missing, repeated or not true/false, or the project holds EU AI Act (organization) while a use case has EU AI Act" },
      { status: 403, description: "No useCase.edit permission, no write access to the use case, or archiving asked without risks.edit" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error; nothing was archived or deleted" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/ai-apps',
    summary: "List Use Case Ai Apps",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/create-ai-app',
    summary: "Get Create Ai App Preview",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'POST',
    path: '/v1/projects/{id}/create-ai-app',
    summary: "Create Ai App From Use Case",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/raci',
    summary: "Get Raci Matrix",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'PUT',
    path: '/v1/projects/{id}/raci/users/{userId}',
    summary: "Update Raci User Roles",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/risks-linked-only-here',
    summary: "Get Risks Linked Only To Project",
    description: "The active (not archived) risks linked to this use case and to no other use case, as { count, risks: [{ id, risk_name }] }. Deleting the use case removes its risk links, and an active risk with no use case link is visible to everyone in the organization (an archived one only to Admins, its owner and its approver), so the delete dialog reads this first and offers to archive them through DELETE /api/v1/projects/{id}. Same access as that delete: useCase.edit and write access to the use case (an Admin, its owner, a member or a member of one of its groups).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "No useCase.edit permission, or no write access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/approval-workflow',
    summary: "Get a use case's approval workflow",
    description: "The approval workflow attached to the use case (its id, title and whether it is still active; an archived workflow keeps its title; a stored workflow that cannot be found in the organization comes back with its id, a null title and workflow_is_active false) and the status of the latest approval request: pending, rejected, or null when there is none open or rejected (approved and withdrawn requests read as null). All workflow fields are null when no workflow is attached. Change the workflow with PATCH /api/v1/projects/{id} and approval_workflow_id. viewer_can_write says whether the caller has write access to the use case, so a client can offer POST /api/v1/projects/{id}/resubmit-approval to those it accepts (it also needs useCase.edit). Anyone who may read the use case may read this.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 403, description: "No read access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'POST',
    path: '/v1/projects/{id}/resubmit-approval',
    summary: "Resubmit a rejected use case for approval",
    description: "Sends a use case whose latest approval request was rejected for approval again, under the approval workflow already attached to it. Opens a new pending request as attaching a workflow does: a planned use case moves to in review and the step 1 approvers are notified. It is never auto-approved, whatever the workflow's auto-approve level: a person rejected the use case, so a person reviews it again. The use case row is locked for the duration, so two resubmits at once open one request; the second answers 409. Requires useCase.edit and write access to the use case; no approval workflow admin is needed, since the workflow does not change. To use another workflow, an approval workflow admin changes it with PATCH /api/v1/projects/{id}.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
    ],
    responses: [
      { status: 201, description: "Approval request opened" },
      { status: 400, description: "The id is not a positive integer, no workflow is attached, or the attached workflow can no longer review a use case (archived, no steps, a step without approvers)" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "No useCase.edit permission, or no write access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 409, description: "The latest approval request is not rejected: it is still pending, or the use case was approved or never sent for approval" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/eu-ai-act-work',
    summary: "Whether a use case's FRIA and CE marking hold work",
    description: "Two flags: fria is true when the use case's FRIA has been edited, submitted or versioned, or has risk items, linked models, evidence or snapshots; ce_marking is true when its CE marking has an audit entry other than its creation, or linked policies, evidence or incidents. The legacy GET /api/fria/{projectId} and GET /api/ce-marking/{projectId} create a blank record when none exists, so a record existing is not work. Read only: it never creates either record. The use case page uses it to keep the FRIA and CE marking tabs on a use case without the EU AI Act only when they hold work. Anyone who may read the use case may read this.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "The id is not a positive integer" },
      { status: 403, description: "No read access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
  {
    method: 'GET',
    path: '/v1/projects/{id}/linked-entity-risks',
    summary: "Get Use Case Linked Entity Risks",
    description: "The active (not archived) risks of the models and vendors linked to this use case, as { count, risks: [{ origin_type, origin_id, origin_name, risk_id, risk_name, risk_level, owner_id, linked_risks }] }. origin_type is model or vendor, and origin_id the model inventory or vendor id. A model counts through its direct use case link (a framework link does not), a vendor through its use case link. risk_level is on the origin's own scale. linked_risks names the risks of this use case that have the row as their confirmed parent, narrowed to the ones the caller can see. Rows are ordered by origin type, origin name and risk name. Open to a user who may read the use case.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The use case id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "No read access to the use case" },
      { status: 404, description: "Use case not found in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Projects",
  },
];

// v1: V1/Readiness endpoints
export const v1V1readinessEndpoints: Endpoint[] = [
  {
    method: 'DELETE',
    path: '/v1/readiness/scores/{id}',
    summary: "Delete a readiness calculation",
    description: "Deletes one framework readiness score with its control scores and history points. The person who ran it may delete it; deleting someone else's public calculation requires readiness.admin. Someone else's private calculation answers 404.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The framework readiness score ID" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Insufficient permissions" },
      { status: 404, description: "Readiness score not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Readiness",
  },
];

// v1: V1/Report Runs endpoints
export const v1V1reportRunsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/report-runs/{id}/download/fix-it-list',
    summary: "Download Run Companion",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Runs",
  },
];

// v1: V1/Report Templates endpoints
export const v1V1reportTemplatesEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/report-templates/{id}/run',
    summary: "Run Template Now",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Templates",
  },
  {
    method: 'GET',
    path: '/v1/report-templates/{id}/last-parameters',
    summary: "Get Last Parameters",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Templates",
  },
  {
    method: 'POST',
    path: '/v1/report-templates',
    summary: "Create Template",
    description: "Creates a custom template in the caller's organization with its first version. Unlike the frozen POST /reporting/templates, it accepts parameters_config.",
    requiresAuth: true,
    requestBody: {
      "name": "string (required)",
      "description": "string (optional, nullable)",
      "category": "string (required)",
      "default_scope": "project | organization (required)",
      "supported_scopes": "array (optional)",
      "recommended_frequency": "string (optional, nullable)",
      "sections_config": "object (optional)",
      "ai_blocks_config": "object (optional)",
      "framework_config": "object (optional)",
      "parameters_config": "object (optional)",
    },
    responses: [
      { status: 201, description: "Created: the template with latestVersion" },
      { status: 400, description: "Validation error (missing name or category, bad default_scope, invalid parameters_config); supported_scopes must be a list of 'project' and 'organization'" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role lacks reportTemplate.edit" },
      { status: 409, description: "A template with this name already exists" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Templates",
  },
  {
    method: 'PATCH',
    path: '/v1/report-templates/{id}',
    summary: "Update Template",
    description: "Updates a custom template's metadata and, when any config field is sent, appends a new version. A config field the body leaves out (missing or null) keeps the previous version's value, so a partial edit never resets the rest; an explicit value, {} included, is stored as sent (an empty framework_config means every framework). A body whose config fields are all null has nothing to write (400), and a parameters_config change without sections_config is refused (400) when the new kind refuses one of the inherited sections. Unlike the frozen PATCH /reporting/templates/{id}, it accepts parameters_config. System templates and other organizations' templates answer 404.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "name": "string (optional)",
      "description": "string (optional, nullable)",
      "category": "string (optional)",
      "default_scope": "project | organization (optional)",
      "supported_scopes": "array (optional)",
      "recommended_frequency": "string (optional, nullable)",
      "sections_config": "object (optional)",
      "ai_blocks_config": "object (optional)",
      "framework_config": "object (optional)",
      "parameters_config": "object (optional)",
    },
    responses: [
      { status: 200, description: "Updated: the template with latestVersion (null when only metadata changed)" },
      { status: 400, description: "No updatable fields supplied, or invalid parameters_config; supported_scopes must be a list of 'project' and 'organization'" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role lacks reportTemplate.edit" },
      { status: 404, description: "Template not found in the organization, or a system template" },
      { status: 409, description: "Duplicate name, or a concurrent edit (retry)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Templates",
  },
  {
    method: 'POST',
    path: '/v1/report-templates/{id}/duplicate',
    summary: "Duplicate Template",
    description: "Copies a system template or one of the organization's own into the caller's organization, named '<name> (copy)', or the next free '<name> (copy N)' (archived templates hold their slug too). The copy carries the metadata and the latest version's whole config. An archived source answers 404. No request body.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 201, description: "Created: the copy with latestVersion" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The role lacks reportTemplate.edit" },
      { status: 404, description: "Template not found or not visible to the organization" },
      { status: 409, description: "No free copy name: the first thousand are taken, or concurrent copies took the chosen name three times" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Report Templates",
  },
];

// v1: V1/Scheduled Reports endpoints
export const v1V1scheduledReportsEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/v1/scheduled-reports',
    summary: "Create Scheduled Report",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Scheduled Reports",
  },
  {
    method: 'GET',
    path: '/v1/scheduled-reports/{id}',
    summary: "Get Scheduled Report",
    description: "One scheduled report of the caller's organization, with its template version's parameters_config. Admins read any schedule; other roles read organization-wide schedules and those of projects they own, are a member of or reach through a group, and get 404 for the rest.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "Scheduled report not found in this organization, or not readable by the caller" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Scheduled Reports",
  },
  {
    method: 'PATCH',
    path: '/v1/scheduled-reports/{id}',
    summary: "Update Scheduled Report",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Scheduled Reports",
  },
];

// v1: V1/Tasks endpoints
export const v1V1tasksEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/tasks/linked/{entityType}/{entityId}',
    summary: "List the tasks linked to an entity",
    description: "The tasks linked to one entity (an incident, a vendor, ...) through task_entity_links that the user can see, with the visibility of GET /tasks. Archived tasks are left out. Not paginated.",
    requiresAuth: true,
    parameters: [
      { name: 'entityType', in: 'path', type: 'EntityType', required: true, description: "The entityType" },
      { name: 'entityId', in: 'path', type: 'integer', required: true, description: "The entityId" },
    ],
    responses: [
      { status: 200, description: "The linked tasks" },
      { status: 400, description: "Invalid entity type or ID" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Tasks",
  },
];

// v1: V1/Training endpoints
export const v1V1trainingEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/training/assignments/mine',
    summary: "List My Training Assignments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'GET',
    path: '/v1/training/assignments/summary',
    summary: "Get Training Assignment Summary",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'GET',
    path: '/v1/training/assignments',
    summary: "List Training Assignments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'POST',
    path: '/v1/training/assignments',
    summary: "Create Training Assignments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'POST',
    path: '/v1/training/assignments/complete-all',
    summary: "Complete All Training Assignments",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'PATCH',
    path: '/v1/training/assignments/{id}',
    summary: "Update Training Assignment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'DELETE',
    path: '/v1/training/assignments/{id}',
    summary: "Delete Training Assignment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'POST',
    path: '/v1/training/assignments/{id}/complete',
    summary: "Complete Training Assignment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
  {
    method: 'POST',
    path: '/v1/training/assignments/{id}/reopen',
    summary: "Reopen Training Assignment",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Training",
  },
];

// v1: V1/Use Case Lifecycle endpoints
export const v1V1useCaseLifecycleEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/use-case-lifecycle/summary',
    summary: "Get Lifecycle Summary Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'GET',
    path: '/v1/use-case-lifecycle/dashboard',
    summary: "Get Lifecycle Dashboard Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/use-case-lifecycle/{id}/go-live',
    summary: "Go Live Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/use-case-lifecycle/{id}/retire',
    summary: "Retire Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'POST',
    path: '/v1/use-case-lifecycle/{id}/confirm',
    summary: "Confirm Still Live Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'PATCH',
    path: '/v1/use-case-lifecycle/{id}/department',
    summary: "Update Department Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
  {
    method: 'GET',
    path: '/v1/use-case-lifecycle/intake-submissions',
    summary: "Get Pending Submissions Handler",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Use Case Lifecycle",
  },
];

// v1: V1/Vendor Risks endpoints
export const v1V1vendorRisksEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/vendor-risks/{id}',
    summary: "Get Vendor Risk By Id Including Deleted",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Vendor Risks",
  },
  {
    method: 'PATCH',
    path: '/v1/vendor-risks/{id}/restore',
    summary: "Restore Vendor Risk By Id",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: V1/Vendor Risks",
  },
];

// Vendors endpoints
export const vendorEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/vendors',
    summary: "Get all vendors",
    description: "Retrieves all vendors for the authenticated user's organization, ordered by creation date descending. Each vendor includes its associated project IDs and the reviewer's full name.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Vendors retrieved successfully" },
      { status: 204, description: "No vendors found" },
      { status: 401, description: "Unauthorized - missing or invalid JWT" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'POST',
    path: '/vendors',
    summary: "Create a vendor",
    description: "Creates a new vendor in the authenticated user's organization. Validates required fields, checks demo restrictions, associates projects via the vendors_projects join table, records creation in change history, fires automation triggers (vendor_added), and sends in-app assignment notifications to assignee and reviewer.",
    requiresAuth: true,
    requestBody: {
      "(schema)": "VendorInput",
    },
    responses: [
      { status: 201, description: "Vendor created successfully" },
      { status: 400, description: "Validation error (missing or invalid required fields)" },
      { status: 401, description: "Unauthorized - missing or invalid JWT" },
      { status: 403, description: "Business logic error (e.g. demo vendor restriction)" },
      { status: 500, description: "Internal server error" },
      { status: 503, description: "Service unavailable - vendor creation returned null" },
    ],
    tag: "Vendors",
  },
  {
    method: 'GET',
    path: '/vendors/project-id/{id}',
    summary: "Get vendors by project ID",
    description: "Retrieves all vendors associated with a specific project. Open to a user who may read the use case. Returns 404 if the project does not exist.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Project ID" },
    ],
    responses: [
      { status: 200, description: "Vendors retrieved successfully" },
      { status: 401, description: "Unauthorized - missing or invalid JWT" },
      { status: 403, description: "The caller may not read this use case" },
      { status: 404, description: "Project not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'GET',
    path: '/vendors/{id}',
    summary: "Get vendor by ID",
    description: "Retrieves a single vendor by its ID, including associated project IDs.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Vendor ID" },
    ],
    responses: [
      { status: 200, description: "Vendor retrieved successfully" },
      { status: 401, description: "Unauthorized - missing or invalid JWT" },
      { status: 404, description: "Vendor not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'PATCH',
    path: '/vendors/{id}',
    summary: "Update a vendor",
    description: "Partially updates an existing vendor. Only provided fields are updated. Review and scorecard fields can be explicitly set to null to clear them. Required fields (vendor_name, vendor_provides, website, vendor_contact_person) are only updated if they have a non-empty value. Records field-level changes in change history, fires automation triggers (vendor_updated), and sends in-app notifications when assignee or reviewer changes.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Vendor ID" },
    ],
    requestBody: {
      "(schema)": "VendorUpdate",
    },
    responses: [
      { status: 202, description: "Vendor updated successfully" },
      { status: 400, description: "Validation error" },
      { status: 401, description: "Unauthorized - missing or invalid JWT, or missing userId/role" },
      { status: 403, description: "Business logic error (e.g. demo vendor restriction)" },
      { status: 404, description: "Vendor not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'DELETE',
    path: '/vendors/{id}',
    summary: "Delete a vendor",
    description: "Deletes a vendor and all associated data in a transaction: 1. Deletes vendor risks (vendor_risks table) 2. Deletes project associations (vendors_projects table) 3. Deletes the vendor record itself Fires automation triggers (vendor_deleted).",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "Vendor ID" },
    ],
    responses: [
      { status: 202, description: "Vendor deleted successfully" },
      { status: 401, description: "Unauthorized - missing or invalid JWT" },
      { status: 404, description: "Vendor not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'GET',
    path: '/vendors/{id}/riskSuggestions',
    summary: "Get Vendor Risk Suggestions",
    description: "Read-only. Derives vendor risks from the vendor's questionnaire answers (data sensitivity, business criticality, past issues, regulatory exposure) and leaves out any the vendor already has a near-identical active risk for. Writes nothing.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid vendor ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "No vendor with this ID in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendors",
  },
  {
    method: 'GET',
    path: '/v1/vendors/{id}/research/latest',
    summary: "Get Latest Vendor Research",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendors",
  },
  {
    method: 'GET',
    path: '/v1/vendors/{id}/research/runs/{runId}/trace',
    summary: "Get Vendor Research Run Trace",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendors",
  },
  {
    method: 'POST',
    path: '/v1/vendors/{id}/research',
    summary: "Start Vendor Research Run",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendors",
  },
  {
    method: 'POST',
    path: '/v1/vendors',
    summary: "Create Vendor V1",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendors",
  },
  {
    method: 'PATCH',
    path: '/v1/vendors/{id}',
    summary: "Update Vendor By Id V1",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendors",
  },
];

// v1: Vendor Research endpoints
export const vendorResearchEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/vendor-research/config',
    summary: "Get Research Config",
    description: "What the page needs to know to offer vendor research. Booleans only, never a key. autoRunAllowed is the deployment switch (VENDOR_RESEARCH_AUTO_RUN); autoRunEnabled is whether a new vendor of the organization is researched as soon as it is added, which needs both autoRunAllowed and the organization setting autoResearchOnCreate.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'GET',
    path: '/v1/vendor-research/decision-stats',
    summary: "Get Decision Stats",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'GET',
    path: '/v1/vendor-research/search-status',
    summary: "Get Research Search Status",
    description: "Which search a research run gets from each LLM key of the organization (anthropic: Claude's own web search; brave: Brave Search with the organization's Brave key, for a key with no search of its own when one is stored; gdelt: the news of the GDELT Project), the search of the default key (the newest; null without a key), whether the organization has a Brave Search key (braveConfigured; never the key), and whether the organization's latest finished runs of the last 30 days that say something about the news (up to 3) all got none. Names keys by id only. Admins only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'GET',
    path: '/v1/vendor-research/settings',
    summary: "Get Research Settings",
    description: "The LLM keys the vendor research uses, the scheduled scan interval and whether a new vendor is researched as soon as it is added. Admins only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'PUT',
    path: '/v1/vendor-research/settings',
    summary: "Save Research Settings",
    description: "Stores the research settings of the organization. researchKeyId and analysisKeyId are required (an LLM key id or null for the default). scanIntervalDays and autoResearchOnCreate are optional: a body that leaves one out keeps the stored value.",
    requiresAuth: true,
    requestBody: {
      "researchKeyId": "integer (required, nullable)",
      "analysisKeyId": "integer (required, nullable)",
      "scanIntervalDays": "7 | 14 | 30 |  (optional, nullable)",
      "autoResearchOnCreate": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "A key id, scanIntervalDays or autoResearchOnCreate is not valid" },
      { status: 403, description: "Forbidden" },
      { status: 404, description: "LLM key not found" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'GET',
    path: '/v1/vendor-research/search-key',
    summary: "Get Research Search Key",
    description: "Whether the organization stored a Brave Search API key for the vendor research, and its last four characters. The key itself is never returned. Admins only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'PUT',
    path: '/v1/vendor-research/search-key',
    summary: "Save Research Search Key",
    description: "Stores the organization's Brave Search API key, encrypted, after one test request to Brave. Spaces around the key are dropped. A key Brave refuses, or text that cannot be a key (10 to 200 printable characters, no spaces), is a 422 with code invalid_key. A check that could not be made is a 422 with code unreachable, unless skipCheck is true, which stores the key anyway. Admins only.",
    requiresAuth: true,
    requestBody: {
      "key": "string (required)",
      "skipCheck": "boolean (optional)",
    },
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "No key in the body" },
      { status: 403, description: "Forbidden" },
      { status: 422, description: "The key was not stored: Brave refused it (invalid_key) or could not be reached to check it (unreachable)" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
  {
    method: 'DELETE',
    path: '/v1/vendor-research/search-key',
    summary: "Delete Research Search Key",
    description: "Removes the organization's Brave Search API key; the vendor research goes back to its other searches. Admins only.",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 403, description: "Forbidden" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Research",
  },
];

// Vendor Risks endpoints
export const vendorRiskEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/vendorRisks/by-projid/{id}',
    summary: "Get All Vendor Risks",
    description: "The vendor risks of the vendors linked to a use case. Open to a user who may read the use case.",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'string', required: true, description: "The id" },
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "The caller may not read this use case" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'GET',
    path: '/vendorRisks/by-vendorid/{id}',
    summary: "Get All Vendor Risks By Vendor Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'GET',
    path: '/vendorRisks/by-frameworkid/{id}',
    summary: "Get Vendor Risks By Framework Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid framework ID or filter" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'GET',
    path: '/vendorRisks/all',
    summary: "Get All Vendor Risks All Projects",
    requiresAuth: true,
    parameters: [
      { name: 'filter', in: 'query', type: 'string', required: false, description: "The filter" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 401, description: "Unauthorized" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'GET',
    path: '/vendorRisks/{id}',
    summary: "Get Vendor Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 200, description: "Success" },
      { status: 400, description: "Invalid vendor risk ID" },
      { status: 401, description: "Unauthorized" },
      { status: 404, description: "No active vendor risk with this ID in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'PATCH',
    path: '/vendorRisks/{id}',
    summary: "Update Vendor Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    requestBody: {
      "(schema)": "VendorRiskInput",
    },
    responses: [
      { status: 202, description: "Accepted" },
      { status: 400, description: "Invalid vendor risk ID, or a validation error (missing or invalid field, unknown framework ID, action owner who is not a member of the organization)" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden: needs the vendor.edit permission" },
      { status: 404, description: "No active vendor risk with this ID in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'DELETE',
    path: '/vendorRisks/{id}',
    summary: "Delete Vendor Risk By Id",
    requiresAuth: true,
    parameters: [
      { name: 'id', in: 'path', type: 'integer', required: true, description: "The id" },
    ],
    responses: [
      { status: 202, description: "Accepted" },
      { status: 400, description: "Invalid vendor risk ID" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden: needs the vendor.edit permission" },
      { status: 404, description: "No active vendor risk with this ID in the organization" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
  {
    method: 'POST',
    path: '/vendorRisks',
    summary: "Create Vendor Risk",
    requiresAuth: true,
    requestBody: {
      "(schema)": "VendorRiskInput",
    },
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 400, description: "Validation error (missing or invalid field, unknown framework ID, action owner who is not a member of the organization)" },
      { status: 401, description: "Unauthorized" },
      { status: 403, description: "Forbidden: needs the vendor.edit permission" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Vendor Risks",
  },
];

// v1: Vendor Risk Findings endpoints
export const vendorRiskFindingsEndpoints: Endpoint[] = [
  {
    method: 'GET',
    path: '/v1/vendor-risk-findings',
    summary: "List Vendor Risk Findings",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Risk Findings",
  },
  {
    method: 'POST',
    path: '/v1/vendor-risk-findings/{id}/accept',
    summary: "Accept Vendor Risk Finding",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Risk Findings",
  },
  {
    method: 'POST',
    path: '/v1/vendor-risk-findings/{id}/dismiss',
    summary: "Dismiss Vendor Risk Finding",
    requiresAuth: true,
    responses: [
      { status: 200, description: "Success" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "v1: Vendor Risk Findings",
  },
];

// Webhooks endpoints
export const webhookEndpoints: Endpoint[] = [
  {
    method: 'POST',
    path: '/webhooks/github',
    summary: "Github Webhook Controller",
    requiresAuth: false,
    responses: [
      { status: 201, description: "Created successfully" },
      { status: 500, description: "Internal server error" },
    ],
    tag: "Webhooks",
  },
];

// Export all endpoints grouped
export const allEndpoints = {
  agentDiscovery: agentDiscoveryEndpoints,
  aiAdvisor: aiAdvisorEndpoints,
  aiApprovalRules: aiApprovalRulesEndpoints,
  aiApprovals: aiApprovalsEndpoints,
  aiApps: aiAppsEndpoints,
  aiAudit: aiAuditEndpoints,
  aiConfirmation: aiConfirmationEndpoints,
  aiContent: aiContentEndpoints,
  aiDetection: aiDetectionEndpoints,
  aiGateway: aiGatewayEndpoints,
  aiIncident: aiIncidentEndpoints,
  aiTrustCentre: aiTrustCentreEndpoints,
  aiTrustIndex: aiTrustIndexEndpoints,
  approvalWorkflow: approvalWorkflowEndpoints,
  assessment: assessmentEndpoints,
  audit: auditEndpoints,
  authentication: authenticationEndpoints,
  automation: automationEndpoints,
  ceMarking: ceMarkingEndpoints,
  changeHistory: changeHistoryEndpoints,
  compliance: complianceEndpoints,
  customFields: customFieldsEndpoints,
  dashboard: dashboardEndpoints,
  dataRetention: dataRetentionEndpoints,
  dataset: datasetEndpoints,
  deadlines: deadlinesEndpoints,
  demoData: demoDataEndpoints,
  email: emailEndpoints,
  entityGraph: entityGraphEndpoints,
  euAiAct: euAiActEndpoints,
  euAiActClassification: euAiActClassificationEndpoints,
  evidenceAi: evidenceAiEndpoints,
  evidenceHub: evidenceHubEndpoints,
  extension: extensionEndpoints,
  extensionsjiraIncidents: extensionsjiraIncidentsEndpoints,
  file: fileEndpoints,
  framework: frameworkEndpoints,
  fria: friaEndpoints,
  governanceOs: governanceOsEndpoints,
  intakeForm: intakeFormEndpoints,
  integration: integrationEndpoints,
  internal: internalEndpoints,
  invitation: invitationEndpoints,
  iso27001: iso27001Endpoints,
  iso42001: iso42001Endpoints,
  llmEvals: llmEvalsEndpoints,
  llmKey: llmKeyEndpoints,
  mcp: mcpEndpoints,
  mcpSignin: mcpSigninEndpoints,
  modelInventory: modelInventoryEndpoints,
  modelRisk: modelRiskEndpoints,
  mrm: mrmEndpoints,
  nistAiRmf: nistAiRmfEndpoints,
  note: noteEndpoints,
  notification: notificationEndpoints,
  observability: observabilityEndpoints,
  organization: organizationEndpoints,
  policy: policyEndpoints,
  postMarketMonitoring: postMarketMonitoringEndpoints,
  project: projectEndpoints,
  projectRisk: projectRiskEndpoints,
  quantitativeRisk: quantitativeRiskEndpoints,
  readiness: readinessEndpoints,
  reporting: reportingEndpoints,
  reportingruns: reportingrunsEndpoints,
  reportingscheduledReports: reportingscheduledReportsEndpoints,
  reportingtemplates: reportingtemplatesEndpoints,
  riskBenchmark: riskBenchmarkEndpoints,
  riskHistory: riskHistoryEndpoints,
  risklinks: risklinksEndpoints,
  role: roleEndpoints,
  search: searchEndpoints,
  setting: settingEndpoints,
  shadowAi: shadowAiEndpoints,
  shareLink: shareLinkEndpoints,
  ssoConfig: ssoConfigEndpoints,
  subscription: subscriptionEndpoints,
  superAdmin: superAdminEndpoints,
  system: systemEndpoints,
  task: taskEndpoints,
  telemetry: telemetryEndpoints,
  training: trainingEndpoints,
  user: userEndpoints,
  v1AgentSkills: v1AgentSkillsEndpoints,
  v1ChangeHistory: v1ChangeHistoryEndpoints,
  v1Extensions: v1ExtensionsEndpoints,
  v1IntakeForms: v1IntakeFormsEndpoints,
  v1IntakeSubmissions: v1IntakeSubmissionsEndpoints,
  v1Policies: v1PoliciesEndpoints,
  v1RiskImport: v1RiskImportEndpoints,
  v1UseCaseSettings: v1UseCaseSettingsEndpoints,
  v1UseCaseTemplates: v1UseCaseTemplatesEndpoints,
  v1V1aiAppLifecycle: v1V1aiAppLifecycleEndpoints,
  v1V1aiApps: v1V1aiAppsEndpoints,
  v1V1aiDetection: v1V1aiDetectionEndpoints,
  v1V1aiDetectionRepositories: v1V1aiDetectionRepositoriesEndpoints,
  v1V1aiGatewayrawPrompts: v1V1aiGatewayrawPromptsEndpoints,
  v1V1auth: v1V1authEndpoints,
  v1V1changeNotices: v1V1changeNoticesEndpoints,
  v1V1copilotUsage: v1V1copilotUsageEndpoints,
  v1V1dashboard: v1V1dashboardEndpoints,
  v1V1frameworkEvidenceSuggestions: v1V1frameworkEvidenceSuggestionsEndpoints,
  v1V1groups: v1V1groupsEndpoints,
  v1V1home: v1V1homeEndpoints,
  v1V1importedFrameworkAssessments: v1V1importedFrameworkAssessmentsEndpoints,
  v1V1intakeFormReviewTime: v1V1intakeFormReviewTimeEndpoints,
  v1V1lifecycleSettings: v1V1lifecycleSettingsEndpoints,
  v1V1llmKeys: v1V1llmKeysEndpoints,
  v1V1mcpCalls: v1V1mcpCallsEndpoints,
  v1V1modelInventories: v1V1modelInventoriesEndpoints,
  v1V1modelRisks: v1V1modelRisksEndpoints,
  v1V1oauth: v1V1oauthEndpoints,
  v1V1organizationUseCaseTemplates: v1V1organizationUseCaseTemplatesEndpoints,
  v1V1policyTemplates: v1V1policyTemplatesEndpoints,
  v1V1projects: v1V1projectsEndpoints,
  v1V1readiness: v1V1readinessEndpoints,
  v1V1reportRuns: v1V1reportRunsEndpoints,
  v1V1reportTemplates: v1V1reportTemplatesEndpoints,
  v1V1scheduledReports: v1V1scheduledReportsEndpoints,
  v1V1tasks: v1V1tasksEndpoints,
  v1V1training: v1V1trainingEndpoints,
  v1V1useCaseLifecycle: v1V1useCaseLifecycleEndpoints,
  v1V1vendorRisks: v1V1vendorRisksEndpoints,
  vendor: vendorEndpoints,
  vendorResearch: vendorResearchEndpoints,
  vendorRisk: vendorRiskEndpoints,
  vendorRiskFindings: vendorRiskFindingsEndpoints,
  webhook: webhookEndpoints,
};
