import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { logFailure, logProcessing, logSuccess } from "../utils/logger/logHelper";
import { translateError } from "../utils/i18n.utils";
import { resolveUseCaseTemplates } from "../structures/use-case-templates";

const FILE = "useCaseTemplates.ctrl.ts";

/**
 * The built-in use case templates. They ship with the code and hold no
 * organization data, so the answer is the same for every organization.
 */
export async function listUseCaseTemplates(req: Request, res: Response) {
  const functionName = "listUseCaseTemplates";
  logProcessing({
    description: "starting listUseCaseTemplates",
    functionName,
    fileName: FILE,
    userId: req.userId!,
    organizationId: req.organizationId!,
  });
  try {
    const templates = resolveUseCaseTemplates();
    await logSuccess({
      eventType: "Read",
      description: `Listed ${templates.length} use case templates`,
      functionName,
      fileName: FILE,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(200).json(STATUS_CODE[200](templates));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "failed to list use case templates",
      functionName,
      fileName: FILE,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
