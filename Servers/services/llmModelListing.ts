/**
 * Lists the chat models an LLM key can use, for the LLM keys form: the
 * provider's own models list, read with the key and its custom headers, with
 * non-chat models (embeddings, speech, images, ...) left out.
 *
 * The list URL, auth headers, parser and chat filter of each provider are its
 * `models` config in `advisor/llmProviders.ts`, the same config the key check
 * reads. Requests go through the key check's `request` (`safeFetch`, timeout),
 * with a body cap of MAX_MODEL_LIST_BYTES: OpenRouter's list alone is close
 * to the key check's 1 MiB. Paged lists are followed for at most
 * MAX_MODEL_PAGES pages and LISTING_DEADLINE_MS in all; past either, or when
 * a later page fails, the models read so far come back with `complete: false`.
 *
 * The key is never logged, and neither are the custom headers.
 */
import logger from "../utils/logger/fileLogger";
import { getProviderSpec, withParam } from "../advisor/llmProviders";
import {
  buildHeaders,
  classifyStatus,
  HAS_NON_KEY_CHARACTERS,
  KEY_INVALID_400,
  LLMKeyToVerify,
  ProviderResponse,
  request,
  withoutTrailingSlashes,
} from "./llmKeyVerification";

/** The most pages of a paged models list that are read. */
export const MAX_MODEL_PAGES = 5;

/** The most bytes of one models list page that are read. */
export const MAX_MODEL_LIST_BYTES = 8 * 1024 * 1024;

/** The time allowed for a whole listing, every page included. */
export const LISTING_DEADLINE_MS = 15_000;

export interface ListedModel {
  id: string;
  name: string;
}

/**
 * `invalid_key`: the provider refused the key. `unreachable`: the list could
 * not be read (network error, timeout, 5xx, 429, refused URL, a key that may
 * not list models, a body that is not a models list).
 */
export type LLMModelListingCode = "invalid_key" | "unreachable";

export type LLMModelListingResult =
  | {
      ok: true;
      /** Chat models, the provider's default first when listed, then by name. */
      models: ListedModel[];
      /**
       * The model the form picks first: the provider's listing default, else
       * its registry default; null for Custom.
       */
      defaultModel: string | null;
      /** False when pages were left unread. */
      complete: boolean;
    }
  | { ok: false; code: LLMModelListingCode };

/** A key to list models for; the stored model is not needed. */
export type LLMKeyToList = Omit<LLMKeyToVerify, "model">;

const failed = (code: LLMModelListingCode): LLMModelListingResult => ({ ok: false, code });

/** The listing code for a provider answer that is not a usable 2xx, else null. */
const refusal = (res: ProviderResponse): LLMModelListingCode | null => {
  if (res.status === 400 && KEY_INVALID_400.test(res.body)) return "invalid_key";
  const verdict = classifyStatus(res);
  if (!verdict || verdict.ok) return null;
  // A key that may not list models, or an Anthropic key outside a workspace,
  // is not a wrong key: the form falls back to typing the model.
  return verdict.code === "invalid_key" ? "invalid_key" : "unreachable";
};

/** The default first, then by name (case-insensitive, locale-independent), then by id. */
const byDefaultThenName =
  (defaultModel: string | null) =>
  (a: ListedModel, b: ListedModel): number => {
    if (a.id === defaultModel) return -1;
    if (b.id === defaultModel) return 1;
    const an = a.name.toLowerCase();
    const bn = b.name.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };

const fetchModels = async (
  input: LLMKeyToList,
  deadline: AbortSignal,
): Promise<LLMModelListingResult> => {
  const spec = getProviderSpec(input.name);
  if (!spec) return failed("unreachable");
  const base = input.url || spec.defaultUrl;
  if (!base) return failed("unreachable");
  if (HAS_NON_KEY_CHARACTERS.test(input.key)) return failed("invalid_key");

  const { models: config } = spec;
  const listUrl = config.url(withoutTrailingSlashes(base));
  const firstUrl = config.chatOnlyQuery
    ? withParam(listUrl, config.chatOnlyQuery.name, config.chatOnlyQuery.value)
    : listUrl;
  // Only setting the provider's auth header can throw here: buildHeaders
  // leaves out a custom header it cannot set. A key the auth header cannot
  // hold is a refused key. The error is not logged: it can quote the value.
  let headers: Headers;
  try {
    headers = buildHeaders(config.auth(input.key), input.custom_headers);
  } catch (error) {
    if (error instanceof TypeError) return failed("invalid_key");
    throw error;
  }

  const found = new Map<string, ListedModel>();
  let url = firstUrl;
  let complete = false;
  for (let page = 1; page <= MAX_MODEL_PAGES; page++) {
    // Past the deadline no further page is asked for (page 1 always is).
    if (page > 1 && deadline.aborted) break;
    const res = await request(url, headers, {
      maxBytes: MAX_MODEL_LIST_BYTES,
      signal: deadline,
    });
    const code = res ? refusal(res) : "unreachable";
    const parsed = res && !code && !res.tooLarge ? config.parse(res.body) : null;
    if (!parsed) {
      // The first page decides the answer; a later failure keeps what was read.
      if (page === 1) return failed(code ?? "unreachable");
      break;
    }
    for (const entry of parsed.entries) {
      if (entry.chat && !found.has(entry.id)) {
        found.set(entry.id, { id: entry.id, name: entry.name });
      }
    }
    if (!parsed.next || !config.nextUrl) {
      complete = true;
      break;
    }
    url = config.nextUrl(firstUrl, parsed.next);
  }

  const defaultModel = spec.name === "Custom" ? null : (config.defaultModel ?? spec.defaultModel);
  return {
    ok: true,
    models: [...found.values()].sort(byDefaultThenName(defaultModel)),
    defaultModel,
    complete,
  };
};

/** The chat models the key can use, or why they could not be listed. */
export const listModelsForKey = async (input: LLMKeyToList): Promise<LLMModelListingResult> => {
  let result: LLMModelListingResult;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), LISTING_DEADLINE_MS);
  try {
    result = await fetchModels(input, deadline.signal);
  } finally {
    clearTimeout(timer);
  }
  logger.debug(
    `LLM model listing for ${input.name}: ${
      result.ok
        ? `${result.models.length} models${result.complete ? "" : " (incomplete)"}`
        : result.code
    }`,
  );
  return result;
};
