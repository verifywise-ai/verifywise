import { requestHasPermission, type PermissionRequest } from "../../utils/rolePermissions.utils";
import { isPromptPreviewEnabled } from "./copilotUsage.availability";
import { isCurrentReviewer } from "./settings.service";

/** What the caller may open on the Copilot usage pages. */
export interface CopilotAccess {
  settings: boolean;
  purposes: boolean;
  results: boolean;
  prompt_preview: boolean;
}

export interface CopilotCaller extends PermissionRequest {
  userId?: number;
}

/**
 * Whether the caller may see results: somebody who manages the organization, or a reviewer who
 * is a member of it now. Both GET /access and requireCopilotResults ask this, so what the
 * screens offer and what the routes allow are the same.
 */
export async function mayOpenResults(caller: CopilotCaller): Promise<boolean> {
  if (await requestHasPermission(caller, "organization.admin")) return true;
  const { organizationId, userId } = caller;
  return !!organizationId && !!userId && isCurrentReviewer(organizationId, userId);
}

export async function getAccess(caller: CopilotCaller): Promise<CopilotAccess> {
  const settings = await requestHasPermission(caller, "extension.admin");
  return {
    settings,
    purposes: await requestHasPermission(caller, "organization.admin"),
    results: await mayOpenResults(caller),
    prompt_preview: settings && isPromptPreviewEnabled(),
  };
}
