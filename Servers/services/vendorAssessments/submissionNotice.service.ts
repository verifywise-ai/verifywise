/**
 * Tells staff that a vendor submitted a round: an in-app notice and an email to the person
 * who created the assessment and to the vendor's assignee. The round is already submitted
 * when this runs, so a failure here is logged and never fails the vendor's request.
 */
import { EMAIL_TEMPLATES } from "../../constants/emailTemplates";
import {
  NotificationEntityType,
  NotificationType,
} from "../../domain.layer/interfaces/i.notification";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import { logStructuredError } from "../../utils/logger/fileLogger";
import { inOrganizationScope } from "../../utils/rlsScope.utils";
import {
  getPortalAssessmentQuery,
  getSubmissionRecipientsQuery,
} from "../../utils/vendorAssessments/portal.utils";
import { countRoundSuggestionsQuery } from "../../utils/vendorAssessments/suggestions.utils";
import { sendInAppNotification } from "../inAppNotification.service";

export const assessmentPath = (assessmentId: number): string =>
  `/vendors/assessments/${assessmentId}`;

export async function notifyStaffOfSubmission(
  organizationId: number,
  assessmentId: number,
  round: number,
): Promise<void> {
  try {
    const found = await inOrganizationScope(organizationId, async () => ({
      recipients: await getSubmissionRecipientsQuery(organizationId, assessmentId),
      assessment: await getPortalAssessmentQuery(organizationId, assessmentId),
      // The suggestions stored with the submit. Those of the AI analysis come later.
      suggestions: await countRoundSuggestionsQuery(organizationId, assessmentId, round),
    }));
    if (!found.recipients || !found.assessment) return;
    const { vendor_id: vendorId, vendor_name: vendorName, user_ids: userIds } = found.recipients;
    const path = assessmentPath(assessmentId);

    for (const userId of userIds) {
      try {
        await sendInAppNotification(
          organizationId,
          {
            user_id: userId,
            type: NotificationType.VENDOR_ASSESSMENT_SUBMITTED,
            titleKey: "Vendor questionnaire submitted",
            ...(found.suggestions > 0
              ? {
                  messageKey:
                    '"{vendorName}" submitted its questionnaire. It is ready for review. Suggested risks: {count}.',
                  messageVars: { vendorName, count: found.suggestions },
                }
              : {
                  messageKey: '"{vendorName}" submitted its questionnaire. It is ready for review.',
                  messageVars: { vendorName },
                }),
            entity_type: NotificationEntityType.VENDOR,
            entity_id: vendorId,
            entity_name: vendorName,
            action_url: path,
            metadata: { assessment_id: assessmentId, round, suggested_risks: found.suggestions },
          },
          true,
          {
            template: EMAIL_TEMPLATES.VENDOR_ASSESSMENT_SUBMITTED,
            subjectKey: "Vendor questionnaire submitted: {vendorName}",
            subjectVars: { vendorName },
            variables: {
              vendor_name: vendorName,
              template_name: found.assessment.template_name,
              round: String(round),
              suggested_risks: String(found.suggestions),
              assessment_url: `${frontendBaseUrl()}${path}`,
            },
          },
        );
      } catch (error) {
        logStructuredError(
          "vendor assessment submission notice could not be sent",
          error,
          "notifyStaffOfSubmission",
          "vendorAssessments/submissionNotice.service.ts",
        );
      }
    }
  } catch (error) {
    logStructuredError(
      "vendor assessment submission notice could not be prepared",
      error,
      "notifyStaffOfSubmission",
      "vendorAssessments/submissionNotice.service.ts",
    );
  }
}
