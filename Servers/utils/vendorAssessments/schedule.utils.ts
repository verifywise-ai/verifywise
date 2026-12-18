/**
 * Data access for the two daily jobs of the vendor assessments extension that act on
 * assessment data: due date reminders to contacts and, for organizations that set a
 * retention period, the deletion of closed assessments.
 *
 * The statements that walk organizations read the extension's enablement rows and name no
 * organization on purpose; every statement on assessment data names it.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { VENDOR_WRITABLE_STATUSES } from "../../domain.layer/interfaces/i.vendorAssessment";
import { deleteEvidenceFileRowQuery } from "./evidence.utils";

export interface ExtensionOrganization {
  organization_id: number;
  enabled: boolean;
  configuration: Record<string, unknown> | null;
}

/** Every organization with an enablement row for the extension, on or off. */
export const listExtensionOrganizationsQuery = async (
  extensionKey: string,
): Promise<ExtensionOrganization[]> =>
  // org-scope: a job walks the organizations that have the extension; each is then handled in its own scope
  sequelize.query<ExtensionOrganization>(
    `SELECT en.organization_id, en.enabled, en.configuration
       FROM extension_enablements en
       JOIN extensions e ON e.id = en.extension_id
      WHERE e.key = :extensionKey
      ORDER BY en.organization_id`,
    { replacements: { extensionKey }, type: QueryTypes.SELECT },
  );

export type ReminderKind = "due_soon" | "due_today" | "overdue";

export interface ReminderCandidate {
  id: number;
  vendor_name: string;
  template_name: string;
  contact_name: string;
  contact_email: string;
  organization_name: string;
  /** `YYYY-MM-DD`. */
  due_date: string;
  reminders_sent: string[];
}

/**
 * The assessments a contact may still be reminded of: open to the vendor, under a link
 * that works, with a due date between `from` and `to`.
 */
export const listReminderCandidatesQuery = async (
  organizationId: number,
  from: string,
  to: string,
  now: Date,
): Promise<ReminderCandidate[]> =>
  sequelize.query<ReminderCandidate>(
    `SELECT a.id, v.vendor_name, a.template_name, a.contact_name, a.contact_email,
            o.name AS organization_name, to_char(a.due_date, 'YYYY-MM-DD') AS due_date,
            a.reminders_sent
       FROM vendor_assessments a
       JOIN vendors v ON v.id = a.vendor_id AND v.organization_id = a.organization_id
       JOIN organizations o ON o.id = a.organization_id
      WHERE a.organization_id = :organizationId
        AND a.status IN (:open)
        AND a.contact_email IS NOT NULL AND a.contact_name IS NOT NULL
        AND a.token_hash IS NOT NULL AND a.token_revoked_at IS NULL
        AND a.token_expires_at > :now
        AND a.due_date BETWEEN :from::date AND :to::date
      ORDER BY a.id`,
    {
      replacements: { organizationId, open: VENDOR_WRITABLE_STATUSES, from, to, now },
      type: QueryTypes.SELECT,
    },
  );

/**
 * Marks a reminder as sent before it is sent. False when it was marked already or the
 * assessment is no longer open, so two runs never both send it.
 */
export const claimReminderQuery = async (
  organizationId: number,
  id: number,
  kind: ReminderKind,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `UPDATE vendor_assessments
        SET reminders_sent = array_append(reminders_sent, :kind)
      WHERE organization_id = :organizationId AND id = :id AND status IN (:open)
        AND NOT (:kind = ANY(reminders_sent))
      RETURNING id`,
    {
      replacements: { organizationId, id, kind, open: VENDOR_WRITABLE_STATUSES },
      type: QueryTypes.SELECT,
    },
  );
  return rows.length > 0;
};

/** Takes the mark back when the email could not be sent, so a later run tries again. */
export const releaseReminderQuery = async (
  organizationId: number,
  id: number,
  kind: ReminderKind,
): Promise<void> => {
  await sequelize.query(
    `UPDATE vendor_assessments SET reminders_sent = array_remove(reminders_sent, :kind)
      WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { organizationId, id, kind } },
  );
};

/**
 * Deletes up to `limit` closed assessments whose closing is older than `months`, with
 * their rounds, their evidence links (both cascade) and the evidence files themselves.
 * Closed means approved, rejected or cancelled; the closing is the decision, or the last
 * change of a cancelled one. An assessment that is open or waits for a decision is never
 * deleted. Answers the ids deleted.
 */
export const deleteExpiredAssessmentsQuery = async (
  organizationId: number,
  months: number,
  now: Date,
  limit: number,
): Promise<number[]> =>
  sequelize.transaction(async (transaction: Transaction) => {
    const expired = await sequelize.query<{ id: number }>(
      `SELECT id FROM vendor_assessments
        WHERE organization_id = :organizationId
          AND status IN ('approved', 'rejected', 'cancelled')
          AND COALESCE(decided_at, updated_at)
                < CAST(:now AS timestamptz) - make_interval(months => :months)
        ORDER BY id
        LIMIT :limit
          FOR UPDATE SKIP LOCKED`,
      {
        replacements: { organizationId, months, now, limit },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    const ids = expired.map((row) => row.id);
    if (ids.length === 0) return [];

    const files = await sequelize.query<{ file_id: number }>(
      `SELECT file_id FROM vendor_assessment_files
        WHERE organization_id = :organizationId AND assessment_id IN (:ids)`,
      { replacements: { organizationId, ids }, type: QueryTypes.SELECT, transaction },
    );
    for (const file of files) {
      await deleteEvidenceFileRowQuery(organizationId, file.file_id, transaction);
    }
    await sequelize.query(
      `DELETE FROM vendor_assessments WHERE organization_id = :organizationId AND id IN (:ids)`,
      { replacements: { organizationId, ids }, transaction },
    );
    return ids;
  });
