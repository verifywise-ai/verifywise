import { dynamicKeyPrefixes, dynamicKeys, storageService } from "../../infrastructure/storage";
import type { Answers } from "../../domain/types/euAiActClassification";

/** Unsaved risk analysis answers are kept this long after their last change. */
export const RISK_ANALYSIS_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface StoredDraft {
  savedAt: number;
  answers: Answers;
}

/** True for a well-formed draft saved within the last 30 days. */
const isLiveDraft = (value: unknown, now: number): value is StoredDraft => {
  const draft = value as Partial<StoredDraft> | null;
  return (
    !!draft &&
    typeof draft === "object" &&
    typeof draft.savedAt === "number" &&
    now - draft.savedAt < RISK_ANALYSIS_DRAFT_TTL_MS &&
    !!draft.answers &&
    typeof draft.answers === "object"
  );
};

/**
 * The user's unsaved answers for a use case, or null. An expired or
 * malformed draft is removed instead of returned.
 */
export const readRiskAnalysisDraft = (
  userId: number,
  projectId: string,
  now = Date.now(),
): Answers | null => {
  const key = dynamicKeys.riskAnalysisDraft(userId, projectId);
  const stored = storageService.getRaw<unknown>(key, null);
  if (stored === null) return null;
  if (!isLiveDraft(stored, now)) {
    storageService.remove(key);
    return null;
  }
  return stored.answers;
};

export const saveRiskAnalysisDraft = (
  userId: number,
  projectId: string,
  answers: Answers,
  now = Date.now(),
): void => {
  const draft: StoredDraft = { savedAt: now, answers };
  storageService.setRaw(dynamicKeys.riskAnalysisDraft(userId, projectId), draft);
};

export const removeRiskAnalysisDraft = (userId: number, projectId: string): void => {
  storageService.remove(dynamicKeys.riskAnalysisDraft(userId, projectId));
};

/** Removes every expired or malformed draft of the user, across use cases. */
export const pruneExpiredRiskAnalysisDrafts = (userId: number, now = Date.now()): void => {
  for (const key of storageService.keysWithPrefix(dynamicKeyPrefixes.riskAnalysisDrafts(userId))) {
    if (!isLiveDraft(storageService.getRaw<unknown>(key, null), now)) {
      storageService.remove(key);
    }
  }
};

/**
 * Removes a use case's draft saved before drafts were kept per user. Its
 * author cannot be known, so it is never shown.
 */
export const removeLegacyRiskAnalysisDraft = (projectId: string): void => {
  storageService.remove(dynamicKeys.legacyRiskAnalysisDraft(projectId));
};
