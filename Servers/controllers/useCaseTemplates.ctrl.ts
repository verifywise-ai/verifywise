import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { translateError } from "../utils/i18n.utils";
import { resolveUseCaseTemplates } from "../structures/use-case-templates";

const FILE = "useCaseTemplates.ctrl.ts";

/**
 * The built-in use case templates. They ship with the code and hold no
 * organization data, so the answer is the same for every organization.
 */
export async function listUseCaseTemplates(req: Request, res: Response) {
  const fn = "listUseCaseTemplates";
  logStructured("processing", "listing use case templates", fn, FILE);
  try {
    const templates = resolveUseCaseTemplates();
    logStructured("successful", `${templates.length} use case templates listed`, fn, FILE);
    return res.status(200).json(STATUS_CODE[200](templates));
  } catch (error) {
    logStructured("error", "failed to list use case templates", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
