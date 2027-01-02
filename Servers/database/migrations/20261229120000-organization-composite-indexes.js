"use strict";

/**
 * Organization-leading composite secondary indexes for hot tenant lookups.
 *
 * Selected from the high-frequency `organization_id` SQL WHERE/ORDER BY patterns
 * across utils/services/controllers, excluding tables that already have an
 * equivalent or left-prefix index. Candidates that the query planner did not
 * use at benchmark cardinality (five status indexes) or that added no measurable
 * benefit over existing single-column FK indexes (eleven indexes) were pruned
 * from the final wave using EXPLAIN (ANALYZE, BUFFERS) evidence.
 *
 * Plain CREATE INDEX IF NOT EXISTS (same rationale as retention index migration
 * 20261011150200): migrations run on the container start path, and a failed
 * CONCURRENTLY build would leave an INVALID index that IF NOT EXISTS skips.
 * Tables missing from a particular deployment are skipped via to_regclass.
 */
const INDEXES = [
  {
    table: "projects_frameworks",
    index: "idx_projects_frameworks_org_framework",
    columns: ["organization_id", "framework_id"],
  },
  {
    table: "file_entity_links",
    index: "idx_file_entity_links_org_entity",
    columns: ["organization_id", "entity_type", "entity_id"],
  },
  {
    table: "policy_manager",
    index: "idx_policy_manager_org_review_date",
    columns: ["organization_id", "next_review_date"],
  },
  {
    table: "vendorrisks",
    index: "idx_vendorrisks_org_vendor",
    columns: ["organization_id", "vendor_id"],
  },
  {
    table: "controls_eu",
    index: "idx_controls_eu_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "subcontrols_eu",
    index: "idx_subcontrols_eu_org_control",
    columns: ["organization_id", "control_id"],
  },
  {
    table: "projects_risks",
    index: "idx_projects_risks_org_project",
    columns: ["organization_id", "project_id"],
  },
  {
    table: "approval_requests",
    index: "idx_approval_requests_org_entity",
    columns: ["organization_id", "entity_type", "entity_id"],
  },
  {
    table: "assessments",
    index: "idx_assessments_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "notifications",
    index: "idx_notifications_org_user_read",
    columns: ["organization_id", "user_id", "is_read"],
  },
  {
    table: "annexcategories_iso",
    index: "idx_annexcategories_iso_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "post_market_monitoring_cycles",
    index: "idx_post_market_monitoring_cycles_org_config",
    columns: ["organization_id", "config_id"],
  },
  { table: "tasks", index: "idx_tasks_org_due_date", columns: ["organization_id", "due_date"] },
  {
    table: "vendors_projects",
    index: "idx_vendors_projects_org_project",
    columns: ["organization_id", "project_id"],
  },
  {
    table: "annexcontrols_iso27001",
    index: "idx_annexcontrols_iso27001_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "subclauses_iso",
    index: "idx_subclauses_iso_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "subclauses_iso27001",
    index: "idx_subclauses_iso27001_org_pf_id",
    columns: ["organization_id", "projects_frameworks_id"],
  },
  {
    table: "answers_eu",
    index: "idx_answers_eu_org_assessment",
    columns: ["organization_id", "assessment_id"],
  },
  {
    table: "model_risks",
    index: "idx_model_risks_org_model",
    columns: ["organization_id", "model_id"],
  },
  {
    table: "post_market_monitoring_questions",
    index: "idx_pmm_questions_org_config_order",
    columns: ["organization_id", "config_id", "display_order"],
  },
  {
    table: "projects_members",
    index: "idx_projects_members_org_project",
    columns: ["organization_id", "project_id"],
  },
  {
    table: "automation_actions_data",
    index: "idx_automation_actions_data_org_auto",
    columns: ["organization_id", "automation_id"],
  },
  {
    table: "task_entity_links",
    index: "idx_task_entity_links_org_entity",
    columns: ["organization_id", "entity_type", "entity_id"],
  },
  {
    table: "model_inventories",
    index: "idx_model_inventories_org_created_at",
    columns: ["organization_id", "created_at"],
  },
];

module.exports = {
  INDEXES,

  async up(queryInterface) {
    for (const { table, index, columns } of INDEXES) {
      // Table and column values come only from the hard-coded INDEXES list.
      await queryInterface.sequelize.query(`
        DO $$
        BEGIN
          IF to_regclass('verifywise.${table}') IS NOT NULL THEN
            CREATE INDEX IF NOT EXISTS ${index}
              ON verifywise.${table} (${columns.join(", ")});
          END IF;
        END $$;
      `);
    }
  },

  async down(queryInterface) {
    for (const { index } of [...INDEXES].reverse()) {
      await queryInterface.sequelize.query(`DROP INDEX IF EXISTS verifywise.${index};`);
    }
  },
};
