import { QueryTypes } from "sequelize";
import { EMAIL_TEMPLATES } from "../../constants/emailTemplates";
import { sequelize } from "../../database/db";
import { NotificationType } from "../../domain.layer/interfaces/i.notification";
import { isExtensionEnabledForOrganization } from "../../middleware/requireExtensionEnabled.middleware";
import { sendInAppNotification } from "../../services/inAppNotification.service";
import { notificationService } from "../../services/notificationService";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import { translate } from "../../utils/i18n.utils";
import { logStructured } from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { escapeHtml } from "../../utils/sanitization.utils";
import { getUserLanguage } from "../../utils/userPreference.utils";
import { listAdmins, type CopilotAdmin } from "./admins.service";
import { COPILOT_USAGE_KEY, SMALL_TEAM_SIZE } from "./copilotUsage.constants";
import { readSettings } from "./settings.service";

/**
 * Tells the chosen Admins about the findings a check opened: one notification and one email
 * each, however many findings there are. A finding is announced once, when it opens; prompts
 * that join it later are not.
 *
 * A message holds the names of the sensitive use and the team, never an employee, a number of
 * people or anything from a prompt. While employee names are off, teams are named by the rule
 * of hideSmallGroups in stats.service: not a small one, and none at all when the small ones have
 * fewer than 5 people together, because the missing name would then point to them.
 */

const fileName = "findingNotifications.service.ts";
const PAGE = "/shadow-ai/copilot";
/** How many findings the one line in the app names. The email lists them all. */
const MAX_NAMED = 5;

interface NewFinding {
  id: number;
  use: string;
  /** Null when it must not be named. */
  team: string | null;
  owner_id: number | null;
}

/**
 * Takes the findings nobody was told about, in one statement: of two checks only one gets a
 * finding. It is taken before anything is sent, so a crash can lose a message but not repeat it.
 */
const takeNewFindings = (orgId: number): Promise<NewFinding[]> =>
  sequelize.query<NewFinding>(
    `WITH sizes AS (
       SELECT t.group_id, count(*) AS people
         FROM copilot_usage_teams t
         JOIN copilot_usage_people p
           ON p.organization_id = t.organization_id AND p.group_id = t.group_id
        WHERE t.organization_id = :orgId GROUP BY t.group_id),
     small AS (
       SELECT COALESCE(sum(people), 0) AS people FROM sizes WHERE people < :smallTeam),
     taken AS (
       UPDATE copilot_usage_findings SET notified_at = now()
        WHERE organization_id = :orgId AND status = 'open' AND notified_at IS NULL
       RETURNING id, organization_id, purpose_id, purpose_name, group_id, team_name)
     SELECT f.id, f.purpose_name AS use, p.owner_id,
            CASE WHEN c.show_employee_names
                   OR (s.people >= :smallTeam AND (small.people = 0 OR small.people >= :smallTeam))
                 THEN f.team_name END AS team
       FROM taken f
       CROSS JOIN small
       LEFT JOIN sizes s ON s.group_id = f.group_id
       LEFT JOIN copilot_usage_connections c ON c.organization_id = f.organization_id
       LEFT JOIN copilot_usage_purposes p
         ON p.id = f.purpose_id AND p.organization_id = f.organization_id
      ORDER BY lower(f.purpose_name), lower(f.team_name), f.id;`,
    { replacements: { orgId, smallTeam: SMALL_TEAM_SIZE }, type: QueryTypes.SELECT },
  );

function describe(findings: NewFinding[], lang: string): { title: string; message: string } {
  if (findings.length === 1) {
    const [{ use, team }] = findings;
    return {
      title: translate(lang, "New Copilot finding"),
      message:
        team === null
          ? translate(lang, 'Prompts matched the sensitive use "{use}".', { use })
          : translate(lang, 'Prompts in the team "{team}" matched the sensitive use "{use}".', {
              team,
              use,
            }),
    };
  }
  const uses = findings
    .slice(0, MAX_NAMED)
    .map(({ use, team }) => (team === null ? use : `${use} (${team})`))
    .join(", ");
  const more = findings.length - MAX_NAMED;
  return {
    title: translate(lang, "{count} new Copilot findings", { count: findings.length }),
    message:
      more > 0
        ? translate(lang, "Prompts matched these sensitive uses: {uses} and {count} more.", {
            uses,
            count: more,
          })
        : translate(lang, "Prompts matched these sensitive uses: {uses}.", { uses }),
  };
}

const sendEmail = (
  admin: CopilotAdmin,
  findings: NewFinding[],
  title: string,
  lang: string,
): Promise<void> =>
  notificationService.sendEmailWithTemplate(
    admin.email,
    title,
    EMAIL_TEMPLATES.COPILOT_USAGE_FINDING,
    {
      heading: title,
      greeting: translate(lang, "Hello {name},", { name: admin.name }),
      intro_text: translate(
        lang,
        "Copilot prompts matched sensitive uses of your organization. Prompt text is never stored or sent by email.",
      ),
      // Inserted as it is, so every name is escaped here.
      findings_html: findings
        .map(
          ({ use, team }) =>
            `<tr><td class="data-label">${escapeHtml(use)}</td><td class="data-value">${escapeHtml(team ?? "")}</td></tr>`,
        )
        .join(""),
      action_text: translate(lang, "Open Microsoft 365 Copilot"),
      action_url: `${frontendBaseUrl()}${PAGE}`,
    },
  );

/** Ids and the error's name only: a database error quotes its statement. */
const logFailure = (what: string, orgId: number, error: unknown): void =>
  logStructured(
    "error",
    `Copilot usage: ${what} failed for organization ${orgId}: ${(error as Error)?.name ?? "unknown error"}`,
    "notifyNewFindings",
    fileName,
  );

/**
 * Call it when a check ended. Never throws. Emails are only started: a slow mail server must not
 * use up the time a check has.
 */
export async function notifyNewFindings(orgId: number): Promise<void> {
  try {
    await inOrganizationQueryScope(orgId, async () => {
      // Left for the next check, if the extension is turned on again: the link leads nowhere now.
      if (!(await isExtensionEnabledForOrganization(COPILOT_USAGE_KEY, orgId))) return;
      // Read before the findings are taken: if this fails, the next check sends them.
      const { notify_owner: notifyOwner, notify_user_ids: chosen } = await readSettings(orgId);
      const admins = await listAdmins(orgId);
      const taken = await takeNewFindings(orgId);
      for (const admin of admins) {
        const findings =
          chosen === null || chosen.includes(admin.id)
            ? taken
            : taken.filter(({ owner_id: owner }) => notifyOwner && owner === admin.id);
        if (findings.length === 0) continue;
        try {
          const lang = await getUserLanguage(admin.id);
          const { title, message } = describe(findings, lang);
          void sendEmail(admin, findings, title, lang).catch((error) =>
            logFailure("a finding email", orgId, error),
          );
          await sendInAppNotification(orgId, {
            user_id: admin.id,
            type: NotificationType.COPILOT_USAGE_FINDING,
            title,
            message,
            action_url: PAGE,
            metadata: { finding_ids: findings.map(({ id }) => id) },
          });
        } catch (error) {
          logFailure("a finding notification", orgId, error);
        }
      }
    });
  } catch (error) {
    logFailure("the finding notifications", orgId, error);
  }
}
