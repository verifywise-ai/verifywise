import { requestHasPermission, type PermissionRequest } from "../../utils/rolePermissions.utils";
import { isPromptPreviewEnabled } from "./copilotUsage.availability";

/** What the caller may open on the Copilot usage pages. */
export interface CopilotAccess {
  settings: boolean;
  purposes: boolean;
  results: boolean;
  prompt_preview: boolean;
}

/**
 * Whether the caller may see results: only somebody who manages the organization. Both GET
 * /access and requireCopilotResults ask this, so what the screens offer and what the routes
 * allow are the same.
 */
export const mayOpenResults = (caller: PermissionRequest): Promise<boolean> =>
  requestHasPermission(caller, "organization.admin");

export async function getAccess(caller: PermissionRequest): Promise<CopilotAccess> {
  const settings = await requestHasPermission(caller, "extension.admin");
  const manages = await mayOpenResults(caller);
  return {
    settings,
    purposes: manages,
    results: manages,
    prompt_preview: settings && isPromptPreviewEnabled(caller.organizationId),
  };
}
