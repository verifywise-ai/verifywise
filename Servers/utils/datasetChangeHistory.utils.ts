import { sequelize } from "../database/db";
import { Transaction } from "sequelize";
import { DatasetChangeHistoryModel } from "../domain.layer/models/dataset/datasetChangeHistory.model";
import { DatasetModel } from "../domain.layer/models/dataset/dataset.model";
import { WebhookAction } from "../services/webhooks/webhookEvents";
import { captureWebhookEvents } from "../services/webhooks/captureWebhookEvents";

/** Stores the webhook event of history just written. Without a user, the system did it. */
const captureDatasetEvent = (
  datasetId: number,
  action: WebhookAction,
  userId: number | undefined,
  organizationId: number,
  transaction?: Transaction,
  fieldNames: string[] = [],
): Promise<void> =>
  captureWebhookEvents(
    {
      entityType: "dataset",
      action,
      changes: [{ recordId: datasetId, fieldNames }],
      actor: { userId: userId || null, system: !userId },
      organizationId,
    },
    transaction,
  );

/**
 * Record dataset creation in change history
 */
export const recordDatasetCreation = async (
  datasetId: number,
  userId: number | undefined,
  organizationId: number,
  transaction?: Transaction,
) => {
  try {
    await sequelize.query(
      `INSERT INTO dataset_change_histories
        (organization_id, dataset_id, action, changed_by_user_id, changed_by_system, changed_at)
       VALUES (:organization_id, :dataset_id, 'created', :user_id, :by_system, NOW())`,
      {
        replacements: {
          organization_id: organizationId,
          dataset_id: datasetId,
          user_id: userId || null,
          by_system: !userId,
        },
        transaction,
      },
    );
  } catch (error) {
    console.error("Error recording dataset creation:", error);
    throw error;
  }
  await captureDatasetEvent(datasetId, "created", userId, organizationId, transaction);
};

/**
 * Record dataset deletion in change history
 */
export const recordDatasetDeletion = async (
  datasetId: number,
  userId: number | undefined,
  organizationId: number,
  transaction?: Transaction,
) => {
  try {
    await sequelize.query(
      `INSERT INTO dataset_change_histories
        (organization_id, dataset_id, action, changed_by_user_id, changed_by_system, changed_at)
       VALUES (:organization_id, :dataset_id, 'deleted', :user_id, :by_system, NOW())`,
      {
        replacements: {
          organization_id: organizationId,
          dataset_id: datasetId,
          user_id: userId || null,
          by_system: !userId,
        },
        transaction,
      },
    );
  } catch (error) {
    console.error("Error recording dataset deletion:", error);
    throw error;
  }
  await captureDatasetEvent(datasetId, "deleted", userId, organizationId, transaction);
};

/**
 * Track changes between old and new dataset values
 */
export const trackDatasetChanges = (
  oldDataset: DatasetModel,
  newData: Partial<DatasetModel>,
): { field: string; oldValue: string; newValue: string }[] => {
  const changes: { field: string; oldValue: string; newValue: string }[] = [];

  const fieldsToTrack = [
    "name",
    "description",
    "version",
    "owner",
    "type",
    "function",
    "source",
    "license",
    "format",
    "classification",
    "contains_pii",
    "pii_types",
    "status",
    "known_biases",
    "bias_mitigation",
    "collection_method",
    "preprocessing_steps",
    "is_demo",
  ];

  for (const field of fieldsToTrack) {
    const oldValue = (oldDataset as any)[field];
    const newValue = (newData as any)[field];

    if (newValue !== undefined && String(oldValue) !== String(newValue)) {
      changes.push({
        field,
        oldValue: oldValue !== null && oldValue !== undefined ? String(oldValue) : "",
        newValue: newValue !== null && newValue !== undefined ? String(newValue) : "",
      });
    }
  }

  return changes;
};

/**
 * Record multiple field changes in change history
 */
export const recordDatasetFieldChanges = async (
  datasetId: number,
  changes: { field: string; oldValue: string; newValue: string }[],
  userId: number | undefined,
  organizationId: number,
  transaction?: Transaction,
) => {
  try {
    for (const change of changes) {
      await sequelize.query(
        `INSERT INTO dataset_change_histories
          (organization_id, dataset_id, action, field_name, old_value, new_value, changed_by_user_id, changed_by_system, changed_at)
         VALUES (:organization_id, :dataset_id, 'updated', :field_name, :old_value, :new_value, :user_id, :by_system, NOW())`,
        {
          replacements: {
            organization_id: organizationId,
            dataset_id: datasetId,
            field_name: change.field,
            old_value: change.oldValue,
            new_value: change.newValue,
            user_id: userId || null,
            by_system: !userId,
          },
          transaction,
        },
      );
    }
  } catch (error) {
    console.error("Error recording dataset field changes:", error);
    throw error;
  }
  if (changes.length === 0) return;
  await captureDatasetEvent(
    datasetId,
    "updated",
    userId,
    organizationId,
    transaction,
    changes.map(({ field }) => field),
  );
};

/**
 * Get change history for a dataset
 */
export const getDatasetChangeHistory = async (datasetId: number, organizationId: number) => {
  try {
    const history = await sequelize.query(
      `SELECT dch.*, u.name as changed_by_name
       FROM dataset_change_histories dch
       LEFT JOIN users u ON dch.changed_by_user_id = u.id
       WHERE dch.dataset_id = :dataset_id AND dch.organization_id = :organization_id
       ORDER BY dch.changed_at DESC`,
      {
        replacements: { dataset_id: datasetId, organization_id: organizationId },
        mapToModel: true,
        model: DatasetChangeHistoryModel,
      },
    );
    return history;
  } catch (error) {
    console.error("Error getting dataset change history:", error);
    throw error;
  }
};
