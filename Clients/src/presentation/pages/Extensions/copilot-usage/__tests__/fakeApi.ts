import { http, HttpResponse } from "msw/http";
import { server } from "../../../../../test/mocks/server";
import type {
  CopilotUsageAppRegistration,
  CopilotUsageConnection,
  CopilotUsageCoverage,
  CopilotUsageOverview,
} from "../../../../../application/repository/copilotUsage.repository";

/**
 * The /api/v1/copilot-usage routes, answered at the HTTP level, so the client's own error
 * handling is under test too. `calls` lists every request in order.
 */

export const TENANT_ID = "11111111-2222-4333-8444-555555555555";
export const GROUP_A = "aaaaaaaa-1111-4111-8111-111111111111";
export const GROUP_B = "bbbbbbbb-2222-4222-8222-222222222222";

export const NOT_CONNECTED: CopilotUsageConnection = {
  status: "not_connected",
  status_reason: null,
  tenant_id: null,
  tenant_admin_email: null,
  connected_at: null,
  notice_confirmed_at: null,
};

export const ACTIVE: CopilotUsageConnection = {
  status: "active",
  status_reason: null,
  tenant_id: TENANT_ID,
  tenant_admin_email: "admin@contoso.example",
  connected_at: "2026-12-10T12:00:00.000Z",
  notice_confirmed_at: "2026-12-09T12:00:00.000Z",
};

export const REDIRECT_URI = "https://app.example.test/extensions/copilot-usage/callback";

export const NO_REGISTRATION: CopilotUsageAppRegistration = {
  source: "none",
  clientId: null,
  certificateThumbprint: null,
  certificateExpiresAt: null,
  redirectUri: REDIRECT_URI,
  canEdit: true,
};

export const OWN_REGISTRATION: CopilotUsageAppRegistration = {
  source: "organization",
  clientId: "99999999-8888-4777-8666-555555555555",
  certificateThumbprint: "ab12cd34",
  certificateExpiresAt: "2027-06-01T00:00:00.000Z",
  redirectUri: REDIRECT_URI,
  canEdit: true,
};

export const DEPLOYMENT_REGISTRATION: CopilotUsageAppRegistration = {
  ...OWN_REGISTRATION,
  source: "deployment",
  canEdit: false,
};

export function overview(changes: Partial<CopilotUsageOverview> = {}): CopilotUsageOverview {
  return {
    connection: NOT_CONNECTED,
    teams: [],
    settings: {
      ai_app: null,
      llm_key: null,
      daily_limit: 5000,
      retention_days: 90,
      show_employee_names: true,
      earlier_days: 0,
      notify_owner: true,
      notify_user_ids: null,
    },
    admins: [],
    prompt_preview: false,
    ...changes,
  };
}

/** A finished check: every prompt checked and everybody read. */
export function coverage(changes: Partial<CopilotUsageCoverage> = {}): CopilotUsageCoverage {
  return {
    status: "ready",
    last_finished_at: "2026-12-12T09:00:00.000Z",
    last_run_code: null,
    last_check_failed: false,
    automatic_checks: true,
    days: 30,
    prompts: { read: 120, checked: 120, not_checked: 0 },
    by_day: [
      { day: "2026-12-11", prompts: 120 },
      { day: "2026-12-12", prompts: 0 },
    ],
    apps: [],
    by_team: [{ name: "Finance", prompts: 120 }],
    people: { covered: 40, read: 30, no_activity: 10, not_readable: 0, failed: 0, waiting: 0 },
    people_hidden: false,
    people_rounded: false,
    teams_not_found: [],
    open_findings: 0,
    earlier_days: 0,
    earlier_left: false,
    earlier_read: false,
    earlier_cut: false,
    ...changes,
  };
}

export interface Call {
  route: string;
  body: unknown;
}

type Answer = (body: any) => Response | object | Promise<Response | object>;

/** A refusal in the server's envelope: the code is in `data` for a 4xx, in `error` for a 502. */
export function refusal(status: number, code: string, message: string) {
  const reason = { message, code };
  return HttpResponse.json(
    status >= 500
      ? { message: "Bad Gateway", error: reason }
      : { message: "Bad Request", data: reason },
    { status },
  );
}

/** Serves `routes` ("POST /connection/check") and records the calls. Anything else is a 500. */
export function fakeCopilotUsageApi(routes: Record<string, Answer>): Call[] {
  const calls: Call[] = [];
  server.use(
    http.all("*/api/v1/copilot-usage/*", async ({ request }) => {
      const path = new URL(request.url).pathname.split("/copilot-usage")[1];
      const route = `${request.method} ${path}`;
      const text = await request.text();
      const body = text ? JSON.parse(text) : undefined;
      calls.push({ route, body });
      const answer = routes[route];
      if (!answer) return HttpResponse.json({ message: "No such route" }, { status: 500 });
      const result = await answer(body);
      return result instanceof Response
        ? result
        : HttpResponse.json({ message: "OK", data: result });
    }),
  );
  return calls;
}

export const routesOf = (calls: Call[]) => calls.map(({ route }) => route);

/** A token useAuth can read: user 1, an Admin of organization 1. */
export const ADMIN_TOKEN = [
  "e30",
  btoa(JSON.stringify({ id: 1, organizationId: 1, roleName: "Admin" })),
  "signature",
].join(".");
