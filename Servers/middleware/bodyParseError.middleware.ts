import { ErrorRequestHandler } from "express";

/**
 * Takes the request body out of a body parser's error before Express logs it.
 *
 * The JSON and form parsers attach the whole raw body to the error, and the message can quote
 * part of it. Express prints an unhandled error with all its properties, so a malformed login
 * request would put the password in the log. The status and type are kept, so the answer is
 * the same. A parser's error is known by its type and body, not by a list of types: the
 * parsers attach the body to every error thrown while parsing.
 *
 * Mounted after every route: errors of the parsers inside routers end here too.
 */
export const withoutRequestBody: ErrorRequestHandler = (err, _req, _res, next) => {
  if (typeof err?.type !== "string" || err.body === undefined) return next(err);
  const { status, type } = err;
  next(Object.assign(new Error("Malformed request body"), { status, statusCode: status, type }));
};
