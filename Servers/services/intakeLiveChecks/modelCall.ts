// Servers/services/intakeLiveChecks/modelCall.ts
// Shared by the AI checks and the document prefill: exactly one model call
// under a hard deadline, with the output re-validated, plus the excerpt
// normalisation both use to check that a quote is really in its source.
import { NoObjectGeneratedError } from "ai";
import type { z } from "zod";
import {
  extractValidationIssues,
  generateObjectWithSelfCorrection,
  GenerateObjectImpl,
} from "../../advisor/llmSelfCorrect";
import logger from "../../utils/logger/fileLogger";

export type ModelCallResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Whitespace-collapsed and lower-cased, for verbatim-quote checks. */
export const normaliseForMatch = (value: string): string =>
  value.replace(/\s+/g, " ").trim().toLowerCase();

/** Shortest verbatim quote a hint or suggestion may give; a shorter one matches almost anything. */
export const MIN_EXCERPT_CHARS = 15;

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** All a caller with private content learns about a failure. */
type PrivateFailure = "timeout" | "invalid_output" | "provider_rejected" | "provider_error";

/** HTTP statuses with which a provider rejects the request itself, however often it is sent. */
const REJECTED_STATUSES: readonly unknown[] = [400, 413, 422];

/** The names fetch and the AI SDK give a request stopped by its signal. */
const ABORT_NAMES: readonly unknown[] = ["AbortError", "TimeoutError", "ResponseAborted"];

function privateFailure(err: unknown): PrivateFailure {
  const { name, statusCode } = (err ?? {}) as { name?: unknown; statusCode?: unknown };
  if (ABORT_NAMES.includes(name)) return "timeout";
  if (REJECTED_STATUSES.includes(statusCode)) return "provider_rejected";
  // Before the output is looked at: the body of such an answer is not the model's. Some providers
  // send a rate limit or an outage with status 200, so a success counts here too.
  if (typeof statusCode === "number") return "provider_error";
  return NoObjectGeneratedError.isInstance(err) || extractValidationIssues(err)
    ? "invalid_output"
    : "provider_error";
}

export async function callModelOnce<T>(params: {
  model: unknown;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  timeoutMs: number;
  generate?: GenerateObjectImpl;
  /** Prefix for log lines, such as "intake live checks". */
  logLabel: string;
  /**
   * The prompt may be in no log, and in no error this returns. Provider and validation messages
   * can quote it, so a failure is logged and returned as a PrivateFailure code only. People typed that content,
   * so an object inside prose is not taken for the answer either: it may be one they wrote.
   */
  privateContent?: boolean;
}): Promise<ModelCallResult<T>> {
  const { model, schema, system, prompt, timeoutMs, generate, logLabel, privateContent } = params;

  const fail = (code: PrivateFailure): ModelCallResult<T> => {
    logger.warn(`${logLabel}: model call failed: ${code}`);
    return { ok: false, error: code };
  };

  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;
  // The abort signal stops a well-behaved provider; this race also bounds a
  // call that ignores it.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("Timed out waiting for the model"));
    }, timeoutMs);
  });

  try {
    const { object } = await Promise.race([
      generateObjectWithSelfCorrection(
        {
          model,
          schema,
          system,
          prompt,
          temperature: 0,
          // Exactly one model call per run.
          innerMaxRetries: 0,
          maxSelfCorrectionAttempts: 0,
          timeoutMs,
          quiet: privateContent,
          noSalvage: privateContent,
        },
        generate,
      ),
      deadline,
    ]);
    // The real SDK validates already; an injected generate may not.
    const parsed = schema.safeParse(object);
    if (!parsed.success) {
      if (privateContent) return fail("invalid_output");
      logger.warn(`${logLabel}: model output did not match the schema`);
      return { ok: false, error: "Model output did not match the schema" };
    }
    return { ok: true, data: parsed.data };
  } catch (err) {
    if (privateContent) return fail(timedOut ? "timeout" : privateFailure(err));
    const message = errorMessage(err);
    // The message only: never the prompt, the answers, the document or the key.
    logger.warn(`${logLabel}: model call failed: ${message}`);
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}
