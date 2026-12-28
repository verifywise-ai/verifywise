import type { RequestHandler } from "express";

/** Tells browsers and proxies to keep no copy of the answer, errors included. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};
