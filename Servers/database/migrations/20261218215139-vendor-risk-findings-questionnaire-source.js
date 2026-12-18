"use strict";

/**
 * Suggested risks from vendor questionnaires share `vendor_risk_findings` with the findings of
 * vendor research, so both are read, accepted and dismissed by the same code:
 *
 * - `source`: 'research' (the default, and every row so far) or 'questionnaire'.
 * - `run_id` becomes nullable: a questionnaire suggestion has no research run.
 * - `assessment_id` and `round`: the assessment and the round whose answers gave the suggestion.
 *   The reference names the organization too, so a suggestion can only belong to an assessment of
 *   its own organization. A suggestion goes with its assessment when retention deletes it; the
 *   vendor risk that an accepted one made stays.
 * - a CHECK that a research row has its run and a questionnaire row its assessment and round.
 * - `category` gains 'questionnaire'.
 * - an index for the list by source and status.
 *
 * The `sources` of a questionnaire row are `{ questionId, quote }` entries.
 */
const CATEGORIES_BEFORE = [
  "security_incidents",
  "certifications",
  "legal_regulatory",
  "ai_specific",
  "availability",
  "financial_health",
];
const CATEGORIES_AFTER = [...CATEGORIES_BEFORE, "questionnaire"];

const list = (values) => values.map((value) => `'${value}'`).join(", ");

const setCategories = async (sequelize, categories, transaction) => {
  await sequelize.query(
    `ALTER TABLE verifywise.vendor_risk_findings
       DROP CONSTRAINT IF EXISTS vendor_risk_findings_category_check;`,
    { transaction },
  );
  await sequelize.query(
    `ALTER TABLE verifywise.vendor_risk_findings
       ADD CONSTRAINT vendor_risk_findings_category_check
       CHECK (category IN (${list(categories)}));`,
    { transaction },
  );
};

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    await sequelize.transaction(async (transaction) => {
      const statements = [
        `ALTER TABLE verifywise.vendor_risk_findings ALTER COLUMN run_id DROP NOT NULL;`,
        `ALTER TABLE verifywise.vendor_risk_findings
           ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'research',
           ADD COLUMN IF NOT EXISTS assessment_id INTEGER,
           ADD COLUMN IF NOT EXISTS round INTEGER;`,
        `ALTER TABLE verifywise.vendor_risk_findings
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_source_check,
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_origin_check,
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_assessment_fk;`,
        `ALTER TABLE verifywise.vendor_risk_findings
           ADD CONSTRAINT vendor_risk_findings_source_check
             CHECK (source IN ('research', 'questionnaire')),
           ADD CONSTRAINT vendor_risk_findings_origin_check
             CHECK (
               (source = 'research' AND run_id IS NOT NULL AND assessment_id IS NULL)
               OR (source = 'questionnaire' AND run_id IS NULL
                   AND assessment_id IS NOT NULL AND round IS NOT NULL AND round >= 1)
             ),
           ADD CONSTRAINT vendor_risk_findings_assessment_fk
             FOREIGN KEY (assessment_id, organization_id)
             REFERENCES verifywise.vendor_assessments (id, organization_id) ON DELETE CASCADE;`,
        `CREATE INDEX IF NOT EXISTS idx_vendor_risk_findings_org_source_status_created
           ON verifywise.vendor_risk_findings (organization_id, source, status, created_at DESC);`,
        `CREATE INDEX IF NOT EXISTS idx_vendor_risk_findings_assessment
           ON verifywise.vendor_risk_findings (assessment_id) WHERE assessment_id IS NOT NULL;`,
      ];
      for (const statement of statements) {
        await sequelize.query(statement, { transaction });
      }
      await setCategories(sequelize, CATEGORIES_AFTER, transaction);
    });
  },

  async down(queryInterface) {
    const { sequelize } = queryInterface;
    await sequelize.transaction(async (transaction) => {
      // A questionnaire suggestion has no run, which the table needs again: it is deleted. The
      // vendor risk that an accepted one made is not.
      await sequelize.query(
        `DELETE FROM verifywise.vendor_risk_findings WHERE source = 'questionnaire';`,
        { transaction },
      );
      const statements = [
        `DROP INDEX IF EXISTS verifywise.idx_vendor_risk_findings_assessment;`,
        `DROP INDEX IF EXISTS verifywise.idx_vendor_risk_findings_org_source_status_created;`,
        `ALTER TABLE verifywise.vendor_risk_findings
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_assessment_fk,
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_origin_check,
           DROP CONSTRAINT IF EXISTS vendor_risk_findings_source_check;`,
        `ALTER TABLE verifywise.vendor_risk_findings
           DROP COLUMN IF EXISTS round,
           DROP COLUMN IF EXISTS assessment_id,
           DROP COLUMN IF EXISTS source;`,
        `ALTER TABLE verifywise.vendor_risk_findings ALTER COLUMN run_id SET NOT NULL;`,
      ];
      for (const statement of statements) {
        await sequelize.query(statement, { transaction });
      }
      await setCategories(sequelize, CATEGORIES_BEFORE, transaction);
    });
  },
};
