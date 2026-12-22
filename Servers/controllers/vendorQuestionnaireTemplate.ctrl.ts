/**
 * Vendor questionnaire templates (vendor assessments extension), /api/v1/vendor-questionnaire-templates.
 *
 * The organization and the user always come from the request, never from the body or the
 * path. A template of another organization is a 404, the same as one that does not exist.
 */
import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import { logFailure, logProcessing, logSuccess, EventType } from "../utils/logger/logHelper";
import { toId } from "../utils/validations/validation.utils";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  TemplateSchemaError,
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  getTemplate,
  listTemplates,
  setTemplateArchived,
  toTemplateResponse,
  updateTemplate,
} from "../services/vendorAssessments/template.service";

const FILE_NAME = "vendorQuestionnaireTemplate.ctrl.ts";

/** A positive whole number a float holds exactly, or NaN (see vendorResearch.ctrl.ts). */
const positiveId = (value: unknown): number => {
  const id = toId(value);
  return Number.isSafeInteger(id) && id > 0 ? id : NaN;
};

function refusalStatus(error: unknown): 400 | 404 | 409 | undefined {
  if (error instanceof NotFoundException) return 404;
  if (error instanceof ConflictException) return 409;
  if (error instanceof ValidationException) return 400;
  return undefined;
}

/**
 * Answers a failed request. A refusal (bad input, missing row, conflict) is the caller's to
 * fix and is not logged as a failure. A schema refusal also lists each problem (`errors`,
 * in English: they quote the ids and limits of the questionnaire).
 */
async function answerError(
  req: Request,
  res: Response,
  error: unknown,
  context: { functionName: string; eventType: EventType; description: string },
): Promise<Response> {
  const status = refusalStatus(error);
  if (status === undefined) {
    await logFailure({
      eventType: context.eventType,
      description: context.description,
      functionName: context.functionName,
      fileName: FILE_NAME,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
  if (error instanceof TemplateSchemaError) {
    return res.status(400).json(
      STATUS_CODE[400]({
        message: req.t!("The questionnaire is not valid"),
        errors: error.details,
      }),
    );
  }
  if (error instanceof ConflictException && typeof error.metadata?.assessments === "number") {
    return res.status(409).json(
      STATUS_CODE[409]({
        message: translateError(req, error),
        assessments: error.metadata.assessments,
      }),
    );
  }
  return res.status(status).json(STATUS_CODE[status](translateError(req, error)));
}

export async function listVendorQuestionnaireTemplates(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "listVendorQuestionnaireTemplates";
  try {
    const includeArchived = req.query.includeArchived === "true";
    const templates = await listTemplates(req.organizationId!, includeArchived);
    return res.status(200).json(STATUS_CODE[200](templates));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Read",
      description: "failed to list vendor questionnaire templates",
    });
  }
}

export async function getVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "getVendorQuestionnaireTemplate";
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid template ID")));
  }
  try {
    const template = await getTemplate(req.organizationId!, id);
    return res.status(200).json(STATUS_CODE[200](toTemplateResponse(template)));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Read",
      description: `failed to read vendor questionnaire template ID ${id}`,
    });
  }
}

export async function createVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "createVendorQuestionnaireTemplate";
  logProcessing({
    description: "starting createVendorQuestionnaireTemplate",
    functionName,
    fileName: FILE_NAME,
    userId: req.userId!,
    organizationId: req.organizationId!,
  });
  try {
    const body = req.body ?? {};
    const template = await createTemplate(req.organizationId!, req.userId!, {
      name: body.name,
      description: body.description,
      schema: body.schema,
    });
    await logSuccess({
      eventType: "Create",
      description: `created vendor questionnaire template ID ${template.id}`,
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(201).json(STATUS_CODE[201](toTemplateResponse(template)));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Create",
      description: "failed to create vendor questionnaire template",
    });
  }
}

export async function updateVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "updateVendorQuestionnaireTemplate";
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid template ID")));
  }
  try {
    const body = req.body ?? {};
    const template = await updateTemplate(req.organizationId!, id, {
      name: body.name,
      description: body.description,
      schema: body.schema,
    });
    const changed = ["name", "description", "schema"].filter((key) => body[key] !== undefined);
    await logSuccess({
      eventType: "Update",
      description: `updated vendor questionnaire template ID ${id}: ${changed.join(", ")}`,
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(200).json(STATUS_CODE[200](toTemplateResponse(template)));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Update",
      description: `failed to update vendor questionnaire template ID ${id}`,
    });
  }
}

export async function archiveVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "archiveVendorQuestionnaireTemplate";
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid template ID")));
  }
  // `{ archived: false }` restores an archived template; anything else archives.
  const archived = req.body?.archived;
  if (archived !== undefined && typeof archived !== "boolean") {
    return res.status(400).json(STATUS_CODE[400](req.t!("archived must be true or false")));
  }
  try {
    const template = await setTemplateArchived(req.organizationId!, id, archived !== false);
    await logSuccess({
      eventType: "Update",
      description: `${archived === false ? "restored" : "archived"} vendor questionnaire template ID ${id}`,
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(200).json(STATUS_CODE[200](toTemplateResponse(template)));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Update",
      description: `failed to archive vendor questionnaire template ID ${id}`,
    });
  }
}

export async function duplicateVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "duplicateVendorQuestionnaireTemplate";
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid template ID")));
  }
  try {
    const template = await duplicateTemplate(req.organizationId!, req.userId!, id);
    await logSuccess({
      eventType: "Create",
      description: `duplicated vendor questionnaire template ID ${id} as ID ${template.id}`,
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(201).json(STATUS_CODE[201](toTemplateResponse(template)));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Create",
      description: `failed to duplicate vendor questionnaire template ID ${id}`,
    });
  }
}

export async function deleteVendorQuestionnaireTemplate(
  req: Request,
  res: Response,
): Promise<Response> {
  const functionName = "deleteVendorQuestionnaireTemplate";
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid template ID")));
  }
  try {
    await deleteTemplate(req.organizationId!, id);
    await logSuccess({
      eventType: "Delete",
      description: `deleted vendor questionnaire template ID ${id}`,
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(200).json(STATUS_CODE[200]({ id }));
  } catch (error) {
    return answerError(req, res, error, {
      functionName,
      eventType: "Delete",
      description: `failed to delete vendor questionnaire template ID ${id}`,
    });
  }
}
