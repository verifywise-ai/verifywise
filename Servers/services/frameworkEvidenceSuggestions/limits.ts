/**
 * Spend limits of a framework evidence suggestions run. Kept apart from the
 * runner so the settings and the UI can state the bound without loading it.
 */

/**
 * Requirements per matcher call. The matcher's pre-filter keeps this many per
 * key, so a chunk is seen whole: every requirement of a framework reaches the
 * model, not only the first few.
 */
export const REQUIREMENTS_PER_MATCH_CALL = 40;

/**
 * The most matcher calls per file. Cost bound: a file costs at most
 * MAX_MATCH_CALLS_PER_FILE model calls of at most REQUIREMENTS_PER_MATCH_CALL
 * candidates per key (a three-level framework has two keys), whatever the
 * framework's size. Above 240 requirements, chunks grow and the pre-filter
 * (embeddings when the key allows, keywords otherwise) picks each chunk's 40
 * per key.
 */
export const MAX_MATCH_CALLS_PER_FILE = 6;

/**
 * The most files one run matches, newest analyses first. A file already
 * matched against the same requirements with the same analysis is skipped,
 * so the next run carries on with the rest. Spend bound per run:
 * MAX_FILES_MATCHED_PER_RUN x MAX_MATCH_CALLS_PER_FILE = 50 x 6 = 300 model
 * calls, plus MAX_FILES_ANALYZED_PER_RUN (25) analyses for analyze and match.
 */
export const MAX_FILES_MATCHED_PER_RUN = 50;

/** The most suggestions kept per file, best first. */
export const MAX_SUGGESTIONS_PER_FILE = 10;

/**
 * The most files one "Analyze and match" run analyzes, to bound what one
 * click can spend on the organization's LLM key. The rest stay unanalyzed and
 * are counted in the status, so another click carries on.
 */
export const MAX_FILES_ANALYZED_PER_RUN = 25;

/**
 * The most model calls one match run makes: what adding a framework can spend
 * on the organization's LLM key when suggest_evidence_on_add is on.
 */
export const MAX_MODEL_CALLS_PER_RUN = MAX_FILES_MATCHED_PER_RUN * MAX_MATCH_CALLS_PER_FILE;
