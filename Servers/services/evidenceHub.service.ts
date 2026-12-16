/**
 * Writing evidence: the rows and the history the model and evidence screens
 * show, in the caller's transaction. Shared by the evidence routes and the
 * advisor's evidence tools, which check permissions and links first.
 */
import { Transaction } from "sequelize";
import { EvidenceHubModel } from "../domain.layer/models/evidenceHub/evidenceHub.model";
import {
  createNewEvidenceQuery,
  deleteEvidenceByIdQuery,
  updateEvidenceByIdQuery,
} from "../utils/evidenceHub.utils";
import {
  recordEvidenceAddedToModel,
  recordEvidenceFieldChangeForModel,
  recordEvidenceRemovedFromModel,
} from "../utils/modelInventoryChangeHistory.utils";
import { recordMultipleFieldChanges, trackEntityChanges } from "../utils/changeHistory.base.utils";

export interface EvidenceWriter {
  organizationId: number;
  userId: number;
}

export async function createEvidenceService(
  evidence: EvidenceHubModel,
  { organizationId, userId }: EvidenceWriter,
  transaction: Transaction,
): Promise<EvidenceHubModel> {
  const saved = await createNewEvidenceQuery(evidence, organizationId, transaction);
  for (const modelId of saved.mapped_model_ids ?? []) {
    await recordEvidenceAddedToModel(
      modelId,
      userId,
      organizationId,
      saved.evidence_name,
      saved.evidence_type,
      transaction,
    );
  }
  return saved;
}

/** Saves `fields` on the stored evidence; a field left out keeps its value. */
export async function updateEvidenceService(
  stored: EvidenceHubModel,
  fields: Record<string, unknown>,
  { organizationId, userId }: EvidenceWriter,
  transaction: Transaction,
): Promise<EvidenceHubModel> {
  // Snapshot the fields the evidence hub change history tracks, before
  // the Object.assign below replaces them (#4915).
  const evidenceHubBefore = {
    evidence_name: stored.evidence_name,
    evidence_type: stored.evidence_type,
    description: stored.description,
  };

  // Track model mapping changes. A body without mapped_model_ids leaves
  // the links as they are, so nothing is added or removed.
  const oldMappedModels = stored.mapped_model_ids || [];
  const newMappedModels =
    fields.mapped_model_ids === undefined
      ? oldMappedModels
      : (fields.mapped_model_ids as number[] | null) || [];

  // Models that were added
  const addedModels = newMappedModels.filter((id: number) => !oldMappedModels.includes(id));
  // Models that were removed
  const removedModels = oldMappedModels.filter((id) => !newMappedModels.includes(id));

  // Track field changes for models that remain mapped
  const continuingModels = newMappedModels.filter((id: number) => oldMappedModels.includes(id));

  // evidence_files names the files to add; the stored row's are linked already.
  Object.assign(stored, {
    ...fields,
    evidence_files: fields.evidence_files,
    updated_at: new Date(),
  });
  const updatedEvidence = await updateEvidenceByIdQuery(
    stored.id!,
    stored,
    organizationId,
    transaction,
  );

  // Record evidence added to new models
  for (const modelId of addedModels) {
    await recordEvidenceAddedToModel(
      modelId,
      userId,
      organizationId,
      updatedEvidence.evidence_name,
      updatedEvidence.evidence_type,
      transaction,
    );
  }

  // Record evidence removed from old models
  for (const modelId of removedModels) {
    await recordEvidenceRemovedFromModel(
      modelId,
      userId,
      organizationId,
      // The row was overwritten by the Object.assign above; the removal is
      // recorded under the evidence's name before this edit.
      evidenceHubBefore.evidence_name,
      evidenceHubBefore.evidence_type,
      transaction,
    );
  }

  // Record evidence hub field changes in its change history (#4915)
  const evidenceHubChanges = await trackEntityChanges(
    "evidence_hub",
    evidenceHubBefore,
    updatedEvidence,
  );
  if (evidenceHubChanges.length > 0) {
    await recordMultipleFieldChanges(
      "evidence_hub",
      stored.id!,
      userId,
      organizationId,
      evidenceHubChanges,
      transaction,
    );
  }

  // Track field changes for continuing models
  if (continuingModels.length > 0) {
    // Check each field for changes
    const fieldsToTrack = [
      { field: "evidence_name", label: "Name" },
      { field: "evidence_type", label: "Type" },
      { field: "description", label: "Description" },
    ];

    for (const { field, label } of fieldsToTrack) {
      // From the snapshot: stored already holds the new values.
      const oldValue = (evidenceHubBefore as Record<string, unknown>)[field];
      const newValue = fields[field];

      if (newValue !== undefined && oldValue !== newValue) {
        const oldStr = oldValue ? String(oldValue) : "-";
        const newStr = newValue ? String(newValue) : "-";

        if (oldStr !== newStr) {
          // Record for all continuing models
          for (const modelId of continuingModels) {
            await recordEvidenceFieldChangeForModel(
              modelId,
              userId,
              organizationId,
              updatedEvidence.evidence_name,
              label,
              oldStr,
              newStr,
              transaction,
            );
          }
        }
      }
    }
  }

  return updatedEvidence;
}

export async function deleteEvidenceService(
  stored: EvidenceHubModel,
  { organizationId, userId }: EvidenceWriter,
  transaction: Transaction,
): Promise<void> {
  for (const modelId of stored.mapped_model_ids ?? []) {
    await recordEvidenceRemovedFromModel(
      modelId,
      userId,
      organizationId,
      stored.evidence_name,
      stored.evidence_type,
      transaction,
    );
  }
  await deleteEvidenceByIdQuery(stored.id!, organizationId, transaction);
}
