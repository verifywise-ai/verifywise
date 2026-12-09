import { sequelize } from "../../../database/db";
import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import {
  getStaleEvidenceRiskIdsQuery,
  getUnnotifiedStaleRisksQuery,
  markEvidenceStaleNotifiedQuery,
} from "../../../utils/evidenceHub.utils";
import { notifyEvidenceStale } from "../../inAppNotification.service";
import { recordSnapshotIfChanged } from "../../../utils/history/riskHistory.utils";
import {
  getFieldLabel,
  recordEntityFieldChangeBulk,
} from "../../../utils/changeHistory.base.utils";
import logger from "../../../utils/logger/fileLogger";
import { inOrganizationScope } from "../../../utils/rlsScope.utils";

/**
 * Evidence freshness — nightly sweep.
 *
 * Flags risks whose mapped evidence has gone stale (past its explicit expiry
 * date, or untouched for EVIDENCE_FRESHNESS_DAYS) by setting
 * risks.evidence_stale_at, and clears the flag when nothing mapped is stale
 * anymore. Transition detection is the WHERE clause, not application code:
 * both UPDATEs filter on the current flag state and RETURNING hands back
 * exactly the rows that transitioned, so a re-run over unchanged state writes
 * nothing and notifies nothing. There is deliberately no DB trigger here —
 * the sweep owns both the set and the clear.
 *
 * Freshly flagged risks sitting at 'Completed' are downgraded to
 * 'Requires review': stale evidence contradicts a completed mitigation, and
 * 'Completed' is the only status that claim is made from — every other status
 * is already open or parked, so there is nothing to walk back. The clear path
 * deliberately does NOT restore it. Re-attesting a mitigation as complete is a
 * human act; an unattended 05:00 job promoting a risk back to 'Completed' is a
 * far more dangerous write than leaving a review flag up one day too long.
 */

export interface EvidenceFreshnessSweepSummary {
  organization_id: number;
  stale: number; // risks newly flagged this run
  downgraded: number; // flagged risks knocked off 'Completed' this run
  cleared: number; // risks whose flag was lifted this run
  notified: number;
}

interface FlaggedRiskRow {
  id: number;
  risk_name: string;
  risk_owner: number | null;
}

/** Sweep one org. Each notification is isolated so one failure cannot poison the rest. */
export async function runEvidenceFreshnessSweep(
  organizationId: number,
  now: Date = new Date(),
): Promise<EvidenceFreshnessSweepSummary> {
  const staleRiskIds = await getStaleEvidenceRiskIdsQuery(organizationId, now);

  // Flag, downgrade and history in ONE transaction. Later runs skip rows whose
  // flag is already set, so a crash between the flag and the downgrade would
  // otherwise leave a risk 'Completed' with stale evidence forever; with the
  // transaction a failure rolls the flag back and the next run retries it.
  // Skipped entirely when empty — id IN () is a syntax error in Postgres.
  let flagged: FlaggedRiskRow[] = [];
  let downgraded: { id: number }[] = [];
  if (staleRiskIds.length > 0) {
    await sequelize.transaction(async (transaction) => {
      const [flaggedRows] = (await sequelize.query(
        `UPDATE risks
            SET evidence_stale_at = :now
          WHERE organization_id = :organizationId
            AND is_deleted = false
            AND id IN (:staleRiskIds)
            AND evidence_stale_at IS NULL
         RETURNING id, risk_name, risk_owner`,
        { replacements: { organizationId, staleRiskIds, now }, transaction },
      )) as [FlaggedRiskRow[], number];
      if (flaggedRows.length === 0) return;

      // Downgrade the freshly flagged rows that still claim 'Completed'.
      // Separate UPDATE rather than a CASE in the one above: RETURNING hands
      // back the NEW value, so an exact list of what changed is only available
      // this way. No is_deleted filter needed — these ids came out of the
      // UPDATE that applied it.
      const [downgradedRows] = (await sequelize.query(
        `UPDATE risks
            SET mitigation_status = 'Requires review'
          WHERE organization_id = :organizationId
            AND id IN (:flaggedIds)
            AND mitigation_status = 'Completed'
         RETURNING id`,
        {
          replacements: {
            organizationId,
            flaggedIds: flaggedRows.map((risk) => risk.id),
          },
          transaction,
        },
      )) as [{ id: number }[], number];

      // The raw UPDATE bypasses the risk controller, so record the status
      // change in the risk's change history ourselves, in one INSERT. Actor is
      // null: no user made this change, an unattended job did. Ledger entries
      // follow after commit, so a rollback leaves no audit record behind.
      await recordEntityFieldChangeBulk(
        "risk",
        downgradedRows.map(({ id }) => id),
        organizationId,
        getFieldLabel("risk", "mitigation_status"),
        "Completed",
        "Requires review",
        transaction,
      );

      flagged = flaggedRows;
      downgraded = downgradedRows;
    });
  }

  // Clear: only flagged rows that no longer qualify. Without the NOT IN
  // clause when there is nothing stale, so an empty sweep still heals.
  const [clearedRows] =
    staleRiskIds.length > 0
      ? ((await sequelize.query(
          `UPDATE risks
              SET evidence_stale_at = NULL
            WHERE organization_id = :organizationId
              AND evidence_stale_at IS NOT NULL
              AND id NOT IN (:staleRiskIds)
           RETURNING id`,
          { replacements: { organizationId, staleRiskIds } },
        )) as [{ id: number }[], number])
      : ((await sequelize.query(
          `UPDATE risks
              SET evidence_stale_at = NULL
            WHERE organization_id = :organizationId
              AND evidence_stale_at IS NOT NULL
           RETURNING id`,
          { replacements: { organizationId } },
        )) as [{ id: number }[], number]);

  // Notify every flagged risk whose CURRENT staleness the owner has not been
  // told about — not just the rows flagged this run. A delivery that failed on
  // a prior run is still unnotified, so it is retried here. A risk with no owner
  // is stamped without a send so it does not rescan forever.
  const unnotified = await getUnnotifiedStaleRisksQuery(organizationId);
  let notified = 0;
  for (const risk of unnotified) {
    try {
      if (risk.risk_owner != null) {
        await notifyEvidenceStale(organizationId, {
          id: risk.id,
          risk_name: risk.risk_name,
          risk_owner: risk.risk_owner,
        });
        notified += 1;
      }
      await markEvidenceStaleNotifiedQuery(organizationId, risk.id, risk.evidence_stale_at);
    } catch (error) {
      logger.error(
        `❌ Evidence-stale notification failed for org ${organizationId} risk ${risk.id}:`,
        error,
      );
    }
  }

  // The downgrade is a raw UPDATE, so it bypasses the snapshot call the normal
  // risk create/update paths make — without this the mitigation_status chart
  // would keep showing the pre-sweep distribution. recordSnapshotIfChanged is
  // self-guarding (it no-ops when the distribution is unchanged), so there is
  // nothing to condition on here. A history failure must not fail the sweep.
  try {
    await recordSnapshotIfChanged("mitigation_status", organizationId);
  } catch (error) {
    logger.error(
      `❌ Evidence freshness sweep history snapshot failed for org ${organizationId}:`,
      error,
    );
  }

  return {
    organization_id: organizationId,
    stale: flagged.length,
    downgraded: downgraded.length,
    cleared: clearedRows.length,
    notified,
  };
}

/**
 * Sweep every org — the BullMQ daily job entry point. Isolated per org so one
 * org's failure cannot block the others.
 */
export async function runEvidenceFreshnessSweepAllOrgs(): Promise<void> {
  const now = new Date();
  const organizations = await getAllOrganizationsQuery();
  for (const org of organizations) {
    const organizationId = org.id;
    if (organizationId === undefined || organizationId === null) continue;
    try {
      // RLS: run the org's queries inside a scoped transaction; the catch
      // stays outside the scope so a failure rolls back and skips only this org.
      const summary = await inOrganizationScope(organizationId, () =>
        runEvidenceFreshnessSweep(organizationId, now),
      );
      if (summary.stale > 0 || summary.cleared > 0) {
        logger.info(
          `Evidence freshness sweep org ${organizationId}: stale=${summary.stale} downgraded=${summary.downgraded} cleared=${summary.cleared} notified=${summary.notified}`,
        );
      }
    } catch (error) {
      logger.error(`❌ Evidence freshness sweep failed for org ${organizationId}:`, error);
    }
  }
}
