/**
 * Who may attach a file to a framework requirement or detach it: the same
 * people who may change it by saving the requirement. Auditor feedback files
 * take framework.audit, every other file takes framework.edit, and both take
 * write access to the requirement's use case.
 *
 * Mount after authenticateJWT.
 */
import { NextFunction, Request, RequestHandler, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import { getFileLinkTypeQuery, useCaseOfFileLinkTarget } from "../utils/fileLinkTarget.utils";
import { toPositiveId } from "../utils/modelReferences.utils";
import { requireUseCaseAccessVia } from "./projectAccess.middleware";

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
      const permission =
        String(await linkTypeOf(req)) === "feedback" ? "framework.audit" : "framework.edit";
      if (!(await requestHasPermission(req, permission))) {
        return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };

const targetUseCase = requireUseCaseAccessVia(useCaseOfFileLinkTarget, {
  param: "entity_id",
  source: "body",
});

export const requireFileAttachAccess: RequestHandler[] = [
  requireLinkPermission(requestedLinkType),
  targetUseCase,
];

export const requireFileDetachAccess: RequestHandler[] = [
  requireLinkPermission(storedLinkType),
  targetUseCase,
];
