import { Request, Response } from "express";
import { ForbiddenException } from "../domain.layer/exceptions/custom.exception";
import {
  listPrompts,
  RAW_PROMPT_ERRORS,
  RawPromptError,
  readPrompt,
  requireReadPermission,
  type RawPromptReader,
} from "../services/rawPrompts.service";
import { AiGatewayError } from "../utils/aiGatewayInternal.utils";
import { logStructured } from "../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../utils/rlsScope.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";

const FILE_NAME = "rawPrompts.ctrl.ts";

/** Names and codes only: a database error quotes its statement, and other errors their input. */
function describeCause(cause: unknown): string {
  if (cause instanceof AiGatewayError) return `gateway status ${cause.status}`;
  const { name, original } = (cause ?? {}) as { name?: string; original?: { code?: string } };
  return [name ?? "no cause", original?.code].filter(Boolean).join(" ");
}

/**
 * - ForbiddenException → 403, the same answer as authorize() gives
 * - RawPromptError → its status with `{ message, code }`: the translated message and the stable
 *   code the screen reacts to. STATUS_CODE puts it in `data` for a 4xx and in `error` for a 5xx
 * - anything else → 500 with a generic message
 */
function sendError(req: Request, res: Response, error: unknown, functionName: string) {
  if (error instanceof ForbiddenException) {
    return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
  }
  if (!(error instanceof RawPromptError)) {
    logStructured("error", `failed: ${describeCause(error)}`, functionName, FILE_NAME);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
  const { code, cause } = error;
  const [status, message] = RAW_PROMPT_ERRORS[code];
  if (status >= 500) {
    logStructured("error", `${code}: ${describeCause(cause)}`, functionName, FILE_NAME);
  }
  return res.status(status).json(STATUS_CODE[status]({ message: req.t!(message), code }));
}

/**
 * Answers 200 with what `work` returns, for somebody who holds the permission at this moment.
 *
 * With row-level security enforced, every query here runs in its own short transaction, bound to
 * the organization. The ledger entry is then saved before the answer, and stays if the request's
 * own transaction is rolled back. That transaction, opened when the person was authenticated, is
 * not used here but stays open until the answer, also during the whole call to the gateway. So a
 * request holds one database connection for that long, and each query takes a second one.
 */
const handle =
  (functionName: string, work: (req: Request, reader: RawPromptReader) => Promise<unknown>) =>
  async (req: Request, res: Response): Promise<any> => {
    const reader = {
      organizationId: req.organizationId as number,
      userId: req.userId as number,
      requestId: req.requestId,
    };
    return inOrganizationQueryScope(reader.organizationId, async () => {
      try {
        await requireReadPermission(reader);
        return res.status(200).json(STATUS_CODE[200](await work(req, reader)));
      } catch (error) {
        return sendError(req, res, error, functionName);
      }
    });
  };

export const listRawPrompts = handle("listRawPrompts", (req, reader) =>
  listPrompts(reader, req.query),
);

export const readRawPrompt = handle("readRawPrompt", (req, reader) =>
  readPrompt(reader, String(req.params.ref), req.body?.logId),
);
