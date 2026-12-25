import { userHasPermission } from "../../utils/userPermission.utils";
import { actingRequesterId } from "./actingRequester";

export const FRAMEWORK_EDIT_REFUSAL = "Your role does not allow changing framework controls";

/**
 * The permissions of the framework save routes for the ISO and NIST tools:
 * status and notes need framework.edit, auditor feedback framework.audit.
 */
export const frameworkSaveRefusal = async (
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> => {
  const userId = actingRequesterId(params);
  if (
    (params.status !== undefined || params.notes !== undefined) &&
    !(await userHasPermission(organizationId, userId, "framework.edit"))
  ) {
    return FRAMEWORK_EDIT_REFUSAL;
  }
  if (
    params.evidence !== undefined &&
    !(await userHasPermission(organizationId, userId, "framework.audit"))
  ) {
    return "Your role does not allow recording audit results";
  }
  return null;
};
