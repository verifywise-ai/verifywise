import { ErrorRequestHandler } from "express";

/**
 * Takes the request body out of a body parser's error before Express logs it.
 *
 * The JSON parser attaches the whole raw body to the error, and its message can quote part of
 * it. Express prints an unhandled error with all its properties, so a malformed login request
 * would put the password in the log. The status and type are kept, so the answer is the same.
 *
 * Mounted after every route: errors of the parsers inside routers end here too.
 */
export const withoutRequestBody: ErrorRequestHandler = (err, _req, _res, next) => {
  if (err?.type !== "entity.parse.failed" && err?.type !== "entity.verify.failed") {
    return next(err);
  }
  const { status, type } = err;
  next(Object.assign(new Error("Malformed request body"), { status, statusCode: status, type }));
};
