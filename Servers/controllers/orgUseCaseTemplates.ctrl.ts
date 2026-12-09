import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { logFailure, logProcessing, logSuccess } from "../utils/logger/logHelper";
import { translateError } from "../utils/i18n.utils";
import {
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  createOrgUseCaseTemplate,
  deleteOrgUseCaseTemplate,
  getOrgUseCaseTemplate,
  listOrgUseCaseTemplates,
  updateOrgUseCaseTemplate,
} from "../services/orgUseCaseTemplate.service";
import {
  applyMissingItems,
  getMissingItemsForTemplate,
} from "../services/useCaseTemplateApply.service";
import { parseApplyMissingItems } from "../middleware/validators/orgUseCaseTemplate.validator";

const FILE = "orgUseCaseTemplates.ctrl.ts";

type EventType = "Read" | "Create" | "Update" | "Delete";

const context = (req: Request) => ({
  userId: req.userId!,
  organizationId: req.organizationId!,
});

const fail = async (
  req: Request,
  res: Response,
  eventType: EventType,
  functionName: string,
  description: string,
  error: unknown,
) => {
  await logFailure({
    eventType,
    description,
    functionName,
    fileName: FILE,
    error: error as Error,
    ...context(req),
  });
  if (error instanceof ValidationException) {
    return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
  }
  if (error instanceof NotFoundException) {
    return res.status(404).json(STATUS_CODE[404](translateError(req, error)));
  }
  return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
};

/** Lists the organization's templates (the library and the picker answer the same). */
export async function listOrgUseCaseTemplatesHandler(req: Request, res: Response) {
  const functionName = "listOrgUseCaseTemplatesHandler";
  logProcessing({
    description: "starting listOrgUseCaseTemplates",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const templates = await listOrgUseCaseTemplates(req.organizationId!);
    await logSuccess({
      eventType: "Read",
      description: `Listed ${templates.length} organization use case templates`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200](templates));
  } catch (error) {
    return fail(req, res, "Read", functionName, "failed to list use case templates", error);
  }
}

export async function getOrgUseCaseTemplateHandler(req: Request, res: Response) {
  const functionName = "getOrgUseCaseTemplateHandler";
  logProcessing({
    description: "starting getOrgUseCaseTemplate",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const id = Number(req.params.id);
    const template = await getOrgUseCaseTemplate(id, req.organizationId!);
    if (!template) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Use case template not found")));
    }
    await logSuccess({
      eventType: "Read",
      description: `Read use case template ${id}`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200](template));
  } catch (error) {
    return fail(req, res, "Read", functionName, "failed to read use case template", error);
  }
}

export async function createOrgUseCaseTemplateHandler(req: Request, res: Response) {
  const functionName = "createOrgUseCaseTemplateHandler";
  logProcessing({
    description: "starting createOrgUseCaseTemplate",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const template = await createOrgUseCaseTemplate(req.body, context(req));
    await logSuccess({
      eventType: "Create",
      description: `Created use case template ${template.id}`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(201).json(STATUS_CODE[201](template));
  } catch (error) {
    return fail(req, res, "Create", functionName, "failed to create use case template", error);
  }
}

export async function updateOrgUseCaseTemplateHandler(req: Request, res: Response) {
  const functionName = "updateOrgUseCaseTemplateHandler";
  logProcessing({
    description: "starting updateOrgUseCaseTemplate",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const id = Number(req.params.id);
    const template = await updateOrgUseCaseTemplate(id, req.body, context(req));
    await logSuccess({
      eventType: "Update",
      description: `Updated use case template ${id}`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200](template));
  } catch (error) {
    return fail(req, res, "Update", functionName, "failed to update use case template", error);
  }
}

export async function deleteOrgUseCaseTemplateHandler(req: Request, res: Response) {
  const functionName = "deleteOrgUseCaseTemplateHandler";
  logProcessing({
    description: "starting deleteOrgUseCaseTemplate",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const id = Number(req.params.id);
    if (!(await deleteOrgUseCaseTemplate(id, req.organizationId!))) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Use case template not found")));
    }
    await logSuccess({
      eventType: "Delete",
      description: `Deleted use case template ${id}`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200]({ id }));
  } catch (error) {
    return fail(req, res, "Delete", functionName, "failed to delete use case template", error);
  }
}

/** The use cases linked to the template that lack some of its frameworks or risks. */
export async function getOrgUseCaseTemplateMissingHandler(req: Request, res: Response) {
  const functionName = "getOrgUseCaseTemplateMissingHandler";
  logProcessing({
    description: "starting getMissingItemsForTemplate",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const id = Number(req.params.id);
    const missing = await getMissingItemsForTemplate(id, req.organizationId!);
    await logSuccess({
      eventType: "Read",
      description: `Read missing items of use case template ${id}: ${missing.length} use cases`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200](missing));
  } catch (error) {
    return fail(req, res, "Read", functionName, "failed to read missing template items", error);
  }
}

/** Adds the selected missing frameworks and risks to the template's use cases. */
export async function applyOrgUseCaseTemplateMissingHandler(req: Request, res: Response) {
  const functionName = "applyOrgUseCaseTemplateMissingHandler";
  logProcessing({
    description: "starting applyMissingItems",
    functionName,
    fileName: FILE,
    ...context(req),
  });
  try {
    const id = Number(req.params.id);
    const items = parseApplyMissingItems(req.body);
    const result = await applyMissingItems(id, items, { ...context(req), role: req.role ?? "" });
    await logSuccess({
      eventType: "Update",
      description: `Pushed use case template ${id}: ${result.updated} use cases updated, ${result.skipped.length} skipped`,
      functionName,
      fileName: FILE,
      ...context(req),
    });
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    return fail(req, res, "Update", functionName, "failed to push template items", error);
  }
}
