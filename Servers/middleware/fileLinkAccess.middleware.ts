/**
 * Who may attach a file to a framework requirement or detach it: the same
 * people who may change it by saving the requirement. Auditor feedback files,
 * which only EU AI Act subcontrols have, take framework.audit; every other
 * file takes framework.edit. Both take write access to the requirement's use
 * case.
 *
 * Mount after authenticateJWT.
 */
import { NextFunction, Request, RequestHandler, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import {
  getFileLinkTypeQuery,
  isFrameworkLinkType,
  useCaseOfFileLinkTarget,
} from "../utils/fileLinkTarget.utils";
import { toPositiveId } from "../utils/modelReferences.utils";
import { useCaseOfFria } from "../utils/useCaseOfChild.utils";
import { requireUseCaseAccessVia, type UseCaseOfChild } from "./projectAccess.middleware";

const hasFeedbackFiles = ({ body }: Request): boolean =>
  String(body.framework_type) === "eu_ai_act" && String(body.entity_type) === "subcontrol";

type LinkTypeOf = (req: Request) => Promise<unknown>;

const requestedLinkType: LinkTypeOf = async (req) => req.body.link_type;

/** The stored type: the body of a detach carries none, and would not be trusted. */
const storedLinkType: LinkTypeOf = async (req) => {
  const fileId = toPositiveId(req.body.file_id);
  const entityId = toPositiveId(req.body.entity_id);
  if (!req.organizationId || fileId === null || entityId === null) return null;
  return getFileLinkTypeQuery(
    {
      fileId,
      frameworkType: String(req.body.framework_type),
      entityType: String(req.body.entity_type),
      entityId,
    },
    req.organizationId,
  );
};

const requireLinkPermission =
  (linkTypeOf: LinkTypeOf) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isFeedback = hasFeedbackFiles(req) && String(await linkTypeOf(req)) === "feedback";
      const permission = isFeedback ? "framework.audit" : "framework.edit";
      if (!(await requestHasPermission(req, permission))) {
        return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };

export const requireFileAttachAccess: RequestHandler[] = [
  requireLinkPermission(requestedLinkType),
  requireUseCaseAccessVia(useCaseOfFileLinkTarget("body"), { param: "entity_id", source: "body" }),
];

/** FRIA, evidence hub and model links are only changed through their own routes. */
const requireFrameworkLink = (req: Request, res: Response, next: NextFunction) =>
  isFrameworkLinkType(req.body.framework_type)
    ? next()
    : res.status(404).json(STATUS_CODE[404](req.t!("File link not found")));

/**
 * A link can outlive its requirement, or name one no screen links to (evidence
 * AI stores "control"): a role that sees every use case may still remove it.
 */
export const requireFileDetachAccess: RequestHandler[] = [
  requireLinkPermission(storedLinkType),
  requireFrameworkLink,
  requireUseCaseAccessVia(useCaseOfFileLinkTarget("body"), {
    param: "entity_id",
    source: "body",
    missing: "seesAll",
  }),
];

const entityFilesTarget = useCaseOfFileLinkTarget("params");

/** A FRIA is not a FILE_LINK_TARGETS row: only its own routes change its links. */
const useCaseOfListedEntity: UseCaseOfChild = (id, organizationId, req) =>
  (req.params.framework_type === "fria" ? useCaseOfFria : entityFilesTarget)(
    id,
    organizationId,
    req,
  );

/**
 * Listing a requirement's or a FRIA's files takes read access to its use case.
 * A link that names no use case row (a model, a template control) is passed on
 * without checkedUseCaseId: the handler then lists only the files the caller
 * can open.
 */
export const requireEntityFilesAccess = requireUseCaseAccessVia(useCaseOfListedEntity, {
  param: "entity_id",
  missing: "pass",
});
