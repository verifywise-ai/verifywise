/**
 * The use case owner's notice that an organization use case template added
 * items (risks, frameworks) to their use case: one per action, in place of
 * the per-risk owner notifications.
 */

import {
  NotificationEntityType,
  NotificationType,
} from "../domain.layer/interfaces/i.notification";
import { buildEntityUrl, sendInAppNotification } from "./inAppNotification.service";

export interface NotifyTemplateItemsAddedParams {
  organizationId: number;
  actorUserId: number;
  useCase: { id: number; project_title: string; owner: number | null };
  templateName: string;
  riskCount: number;
  frameworkCount: number;
}

/**
 * In-app only (no email). Skipped when the use case has no user owner (an
 * external owner), when the owner is the acting user, or when nothing was
 * added.
 */
export async function notifyTemplateItemsAdded(
  params: NotifyTemplateItemsAddedParams,
): Promise<void> {
  const { organizationId, actorUserId, useCase, templateName, riskCount, frameworkCount } = params;
  const ownerId = useCase.owner === null ? null : Number(useCase.owner);
  if (!ownerId || ownerId === Number(actorUserId)) return;
  const count = riskCount + frameworkCount;
  if (count === 0) return;

  await sendInAppNotification(
    organizationId,
    {
      user_id: ownerId,
      type: NotificationType.USE_CASE_TEMPLATE_ITEMS_ADDED,
      titleKey: "Items added from a use case template",
      messageKey:
        count === 1
          ? 'The "{template}" template added 1 item to "{useCase}".'
          : 'The "{template}" template added {count} items to "{useCase}".',
      messageVars: {
        template: templateName,
        count: String(count),
        useCase: useCase.project_title,
      },
      entity_type: NotificationEntityType.USE_CASE,
      entity_id: useCase.id,
      entity_name: useCase.project_title,
      action_url: buildEntityUrl(NotificationEntityType.USE_CASE, useCase.id),
      created_by: actorUserId,
      metadata: {
        template_name: templateName,
        risk_count: riskCount,
        framework_count: frameworkCount,
      },
    },
    false,
  );
}
