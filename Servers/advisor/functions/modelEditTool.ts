/**
 * Advisor write tools that need model.edit, the permission the model and
 * dataset routes ask for. The acting user's role is checked when the action is
 * requested, so nobody is asked to approve one that cannot run, and again when
 * an approved one runs.
 */
import { createWriteToolFn } from "../confirmation/createWriteTool";
import { userHasPermission } from "../../utils/userPermission.utils";
import { MODEL_WRITE_REFUSED } from "./modelWriteScope";
import { actingUserId } from "./useCaseScope";

export const DATASET_WRITE_REFUSED = "Your role does not allow changing datasets";

type WriteToolConfig = Parameters<typeof createWriteToolFn>[0];

const modelEditTool =
  (refusal: string) =>
  ({ precheckFn, executeFn, ...config }: WriteToolConfig) => {
    const mayEdit = (params: Record<string, unknown>, organizationId: number) =>
      userHasPermission(organizationId, actingUserId(params), "model.edit");

    return createWriteToolFn({
      ...config,
      precheckFn: async (params, organizationId) => {
        if (!(await mayEdit(params, organizationId))) return refusal;
        return precheckFn ? precheckFn(params, organizationId) : null;
      },
      executeFn: async (params, organizationId) =>
        (await mayEdit(params, organizationId))
          ? executeFn(params, organizationId)
          : { success: false, message: refusal },
    });
  };

/** A tool that changes a dataset or which models it is linked to. */
export const createDatasetEditToolFn = modelEditTool(DATASET_WRITE_REFUSED);

/** A tool that changes a model's files, frameworks or use cases. */
export const createModelEditToolFn = modelEditTool(MODEL_WRITE_REFUSED);
