import { http, HttpResponse } from "msw/http";
import type {
  SkillDetail,
  SkillInsiderVersion,
  SkillListItem,
  SkillVersion,
} from "../../../../../domain/interfaces/i.agentSkill";
import { UserDateFormat } from "../../../../../domain/enums/userDateFormat.enum";
import { displayFormattedDate } from "../../../../tools/isoDateToString";
import type { SessionClaims } from "../../../../../application/redux/auth/authSlice";

export const SESSION: SessionClaims = {
  id: 1,
  roleName: "Custom",
  organizationId: 1,
  tenantId: null,
  isSuperAdmin: false,
};

/** A date as the screens show it: the day depends on the time zone of the machine. */
export const shownDate = (iso: string) => displayFormattedDate(iso, UserDateFormat.DD_MM_YYYY_DASH);

const ADA = { id: 1, name: "Ada Byron" };

export const listItem = (changes: Partial<SkillListItem> = {}): SkillListItem => ({
  id: 1,
  name: "Invoice check",
  owner: ADA,
  status: "approved",
  description: "Checks an invoice",
  current_version: { id: 11, version: 2 },
  open_version: null,
  agent_count: 3,
  retired_at: null,
  updated_at: "2026-11-05T12:00:00.000Z",
  ...changes,
});

export const draftVersion = (changes: Partial<SkillInsiderVersion> = {}): SkillInsiderVersion => ({
  id: 21,
  version: 1,
  status: "draft",
  description: "Checks an invoice",
  content: "# Invoice check\nCompare the totals.",
  source_url: null,
  tools: ["Read"],
  decided_by: null,
  decided_at: null,
  revision: 4,
  decision_note: null,
  created_by: ADA,
  created_at: "2026-11-05T12:00:00.000Z",
  updated_by: ADA,
  updated_at: "2026-11-05T12:00:00.000Z",
  submitted_by: null,
  submitted_at: null,
  ...changes,
});

/** An approved version as those see it who may not see drafts. */
export const publicVersion = (changes: Partial<SkillVersion> = {}): SkillVersion => ({
  id: 11,
  version: 1,
  status: "approved",
  description: "Checks an invoice",
  content: "# Invoice check\nCompare the totals.",
  source_url: null,
  tools: ["Read"],
  decided_by: { id: 2, name: "Bo Lind" },
  decided_at: "2026-11-06T12:00:00.000Z",
  ...changes,
});

export const skillDetail = (changes: Partial<SkillDetail> = {}): SkillDetail => ({
  id: 1,
  name: "Invoice check",
  owner: ADA,
  created_by: ADA,
  created_at: "2026-11-05T12:00:00.000Z",
  updated_at: "2026-11-05T12:00:00.000Z",
  current_version_id: null,
  retired_at: null,
  retired_by: null,
  versions: [draftVersion()],
  agents: [],
  allowed: ["edit", "rename"],
  ...changes,
});

/** An answer in the server's envelope. */
export const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ message: "OK", data }, { status });
export const refused = (status: number, data: unknown) =>
  HttpResponse.json({ message: "Refused", data }, { status });

/** The requests every signed-in screen makes, answered with empty data. */
export const baseHandlers = (permissions: string[] = []) => [
  http.get("*/api/extensions", () => ok([])),
  http.get("*/api/roles/my-permissions", () => ok(permissions)),
  http.get("*/api/users/me/preferences", () => ok({ date_format: "DD-MM-YYYY" })),
  http.get("*/api/users", () =>
    ok([
      { id: 1, name: "Ada", surname: "Byron", email: "ada@example.com" },
      { id: 2, name: "Bo", surname: "Lind", email: "bo@example.com" },
    ]),
  ),
  http.get("*/api/agent-primitives", () => ok([{ id: 5, display_name: "Finance bot" }])),
];
