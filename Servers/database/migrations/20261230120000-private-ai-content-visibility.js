"use strict";

/**
 * AI content rows recorded for a private readiness calculation or a private
 * file analysis were stored as public, with the score or file name in
 * prompt_summary. Make them private to the person they were recorded for.
 *
 * Fails closed: a row whose score or analysis was deleted or replaced is made
 * private too, since what it was can no longer be read. A row without a creator is left as
 * it is: a private calculation or analysis always has one, and a private row
 * nobody owns would be visible to no one.
 *
 * Idempotent. down() does nothing: the rows changed here cannot be told apart
 * from rows written correctly since.
 */
module.exports = {
  async up(queryInterface) {
    // A recalculation can switch a score's visibility, so its history point,
    // written just before the content row, says what that calculation was.
    await queryInterface.sequelize.query(
      `UPDATE verifywise.ai_content_metadata m
          SET visibility = 'private'
        WHERE m.entity_type = 'readiness_score'
          AND m.visibility = 'public'
          AND m.created_by IS NOT NULL
          AND (
            NOT EXISTS (
              SELECT 1 FROM verifywise.framework_readiness_scores f
               WHERE f.id = m.entity_id
                 AND f.organization_id = m.organization_id
                 AND f.visibility = 'public'
            )
            OR EXISTS (
              SELECT 1 FROM verifywise.readiness_history h
               WHERE h.organization_id = m.organization_id
                 AND h.created_by = m.created_by
                 AND h.visibility = 'private'
                 AND h.calculated_at BETWEEN m.created_at - INTERVAL '1 minute' AND m.created_at
            )
          );`,
    );
    // A file keeps only its latest analysis, stored just before its content
    // row. An item stays public only when it belongs to that analysis and the
    // analysis is public; what an earlier run was can no longer be read.
    await queryInterface.sequelize.query(
      `UPDATE verifywise.ai_content_metadata m
          SET visibility = 'private'
        WHERE m.entity_type = 'evidence'
          AND m.visibility = 'public'
          AND m.created_by IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM verifywise.evidence_ai_analysis eaa
             WHERE eaa.file_id = m.entity_id
               AND eaa.organization_id = m.organization_id
               AND eaa.visibility = 'public'
               AND eaa.analyzed_by = m.created_by
               AND eaa.analyzed_at <= m.created_at
          );`,
    );
  },

  async down() {},
};
