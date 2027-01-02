import { Request, Response } from "express";
import {
  WEBHOOK_API_ERRORS,
  WebhookApiError,
  type WebhookApiErrorCode,
} from "../services/webhooks/webhookApiError";
import {
  getDelivery,
  listDeliveries,
  resendDelivery,
  resendFailedDeliveries,
  sendTest,
} from "../services/webhooks/webhookDeliveries.service";
import {
  createEndpoint,
  deleteEndpoint,
  getEndpoint,
  listEndpoints,
  listEventTypes,
  replaceSecret,
  stopPreviousSecret,
  updateEndpoint,
  type WebhookAdmin,
} from "../services/webhooks/webhookEndpoints.service";
import { readSettings, saveSettings } from "../services/webhooks/webhookSettings.service";
import { describeError } from "../utils/describeError.utils";
import { logStructured } from "../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../utils/rlsScope.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";

const FILE_NAME = "webhookEndpoint.ctrl.ts";
const MAX_ID = 2 ** 31 - 1;

/** Anything that can't be an id is answered like an id that doesn't exist. */
const parseId = (value: unknown, notFound: WebhookApiErrorCode): number => {
  const raw = String(value);
  const id = /^\d{1,10}$/.test(raw) ? Number(raw) : 0;
  if (id < 1 || id > MAX_ID) throw new WebhookApiError(notFound);
  return id;
};
const endpointId = (req: Request): number => parseId(req.params.id, "not_found");
const deliveryId = (req: Request): number => parseId(req.params.deliveryId, "delivery_not_found");

/**
 * - WebhookApiError → its status with `{ message, code }`, and a `reason` for a refused address:
 *   the translated message and the stable codes the screen reacts to
 * - anything else → 500 with a generic message. The log gets its name and code only, as a
 *   database error quotes the statement with the address and the encrypted secrets.
 */
const sendError = (req: Request, res: Response, error: unknown, functionName: string) => {
  if (!(error instanceof WebhookApiError)) {
    logStructured("error", `failed: ${describeError(error)}`, functionName, FILE_NAME);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
  const { code, reason } = error;
  const [status, message] = WEBHOOK_API_ERRORS[code];
  return res
    .status(status)
    .json(STATUS_CODE[status]({ message: req.t!(message), code, ...(reason && { reason }) }));
};

/**
 * Answers with what `work` returns. With row-level security enforced, its queries run in
 * transactions of their own, so the ledger entry stays if the request's transaction is rolled back.
 */
const handle =
  (
    functionName: string,
    work: (admin: WebhookAdmin, req: Request) => Promise<unknown>,
    status: 200 | 201 | 202 = 200,
  ) =>
  async (req: Request, res: Response): Promise<any> => {
    const admin = { organizationId: req.organizationId as number, userId: req.userId as number };
    return inOrganizationQueryScope(admin.organizationId, async () => {
      try {
        return res.status(status).json(STATUS_CODE[status](await work(admin, req)));
      } catch (error) {
        return sendError(req, res, error, functionName);
      }
    });
  };

export const listWebhookEventTypes = handle("listWebhookEventTypes", async () => listEventTypes());

export const listWebhookEndpoints = handle("listWebhookEndpoints", (admin) => listEndpoints(admin));

export const getWebhookEndpoint = handle("getWebhookEndpoint", async (admin, req) =>
  getEndpoint(admin, endpointId(req)),
);

export const createWebhookEndpoint = handle(
  "createWebhookEndpoint",
  (admin, req) => createEndpoint(admin, req.body),
  201,
);

export const updateWebhookEndpoint = handle("updateWebhookEndpoint", async (admin, req) =>
  updateEndpoint(admin, endpointId(req), req.body),
);

export const deleteWebhookEndpoint = handle("deleteWebhookEndpoint", async (admin, req) =>
  deleteEndpoint(admin, endpointId(req)),
);

export const replaceWebhookSecret = handle("replaceWebhookSecret", async (admin, req) =>
  replaceSecret(admin, endpointId(req)),
);

export const stopPreviousWebhookSecret = handle("stopPreviousWebhookSecret", async (admin, req) =>
  stopPreviousSecret(admin, endpointId(req)),
);

export const sendWebhookTest = handle(
  "sendWebhookTest",
  async (admin, req) => sendTest(admin, endpointId(req)),
  202,
);

export const listWebhookDeliveries = handle("listWebhookDeliveries", async (admin, req) =>
  listDeliveries(admin, endpointId(req), req.query),
);

export const getWebhookDelivery = handle("getWebhookDelivery", async (admin, req) =>
  getDelivery(admin, endpointId(req), deliveryId(req)),
);

export const resendWebhookDelivery = handle(
  "resendWebhookDelivery",
  async (admin, req) => resendDelivery(admin, endpointId(req), deliveryId(req)),
  202,
);

export const resendFailedWebhookDeliveries = handle(
  "resendFailedWebhookDeliveries",
  async (admin, req) => resendFailedDeliveries(admin, endpointId(req), req.body),
  202,
);

export const getWebhookSettings = handle("getWebhookSettings", (admin) => readSettings(admin));

export const updateWebhookSettings = handle("updateWebhookSettings", (admin, req) =>
  saveSettings(admin, req.body),
);
