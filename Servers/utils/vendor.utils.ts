import { VendorModel } from "../domain.layer/models/vendor/vendor.model";
import { sequelize } from "../database/db";
import { deleteVendorRisksForVendorQuery } from "./vendorRisk.utils";
import { VendorsProjectsModel } from "../domain.layer/models/vendorsProjects/vendorsProjects.model";
import { QueryTypes, Transaction } from "sequelize";
import { getUserProjects, updateProjectUpdatedByIdQuery } from "./project.utils";
import { projectVisibilitySql, type ProjectViewer } from "./projectVisibility.utils";
import { IVendor } from "../domain.layer/interfaces/i.vendor";
import {
  buildVendorReplacements,
  buildVendorUpdateReplacements,
} from "./automation/vendor.automation.utils";
import { runEventAutomations } from "./automation/automationActions.utils";
import { fetchCustomFieldsForEntities } from "./customField.utils";
import { withdrawApprovalRequestQuery } from "./approvalRequest.utils";
import { ApprovalRequestStatus } from "../domain.layer/enums/approval-workflow.enum";
import { recordEntityDeletion } from "./changeHistory.base.utils";
import { findUserFieldOutsideOrganization } from "./user.utils";
import {
  ConflictException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import { calculateVendorRiskScore } from "./vendorScorecard.utils";

/**
 * The ids of the use cases a vendor is linked to (:vendor_id, in
 * :organizationId). With a viewer, only the use cases that viewer can see
 * (projectVisibilitySql: every one for an Admin), so a vendor names no use
 * case hidden from the reader. Without one, every link: for internal callers
 * (jobs, automations, the write paths' own checks).
 *
 * Only the response is narrowed. An update leaves the links to hidden use
 * cases as they are (setVisibleVendorProjects), so sending the narrowed list
 * back loses nothing.
 */
const vendorProjectIdsQuery = async (
  vendorId: number,
  organizationId: number,
  viewer?: ProjectViewer,
  transaction?: Transaction,
): Promise<number[]> => {
  const visibility = viewer ? projectVisibilitySql("p", viewer) : { sql: "", replacements: {} };
  const rows = await sequelize.query<{ project_id: number }>(
    `SELECT vp.project_id
       FROM vendors_projects vp
       JOIN projects p ON p.id = vp.project_id AND p.organization_id = :organizationId
      WHERE vp.organization_id = :organizationId AND vp.vendor_id = :vendor_id${visibility.sql}
      ORDER BY vp.project_id`,
    {
      replacements: { organizationId, vendor_id: vendorId, ...visibility.replacements },
      type: QueryTypes.SELECT,
      ...(transaction ? { transaction } : {}),
    },
  );
  return rows.map((row) => Number(row.project_id));
};

/**
 * vendorProjectIdsQuery for many vendors in one query: the same join, viewer
 * narrowing and project_id order, grouped by vendor. A vendor with no (visible)
 * use case has no entry.
 */
const vendorProjectIdsByVendorQuery = async (
  vendorIds: number[],
  organizationId: number,
  viewer?: ProjectViewer,
): Promise<Map<number, number[]>> => {
  const byVendor = new Map<number, number[]>();
  if (vendorIds.length === 0) return byVendor;
  const visibility = viewer ? projectVisibilitySql("p", viewer) : { sql: "", replacements: {} };
  const rows = await sequelize.query<{ vendor_id: number; project_id: number }>(
    `SELECT vp.vendor_id, vp.project_id
       FROM vendors_projects vp
       JOIN projects p ON p.id = vp.project_id AND p.organization_id = :organizationId
      WHERE vp.organization_id = :organizationId AND vp.vendor_id IN (:vendorIds)${visibility.sql}
      ORDER BY vp.vendor_id, vp.project_id`,
    {
      replacements: { organizationId, vendorIds, ...visibility.replacements },
      type: QueryTypes.SELECT,
    },
  );
  for (const row of rows) {
    const bucket = byVendor.get(Number(row.vendor_id));
    if (bucket) bucket.push(Number(row.project_id));
    else byVendor.set(Number(row.vendor_id), [Number(row.project_id)]);
  }
  return byVendor;
};

/**
 * @param viewer the reader, to narrow each vendor's `projects` to the use
 *   cases they can see. Omit for a caller that reads for the system.
 */
export const getAllVendorsQuery = async (
  organizationId: number,
  viewer?: ProjectViewer,
): Promise<IVendor[]> => {
  const vendors = await sequelize.query(
    `SELECT * FROM vendors WHERE organization_id = :organizationId ORDER BY created_at DESC, id ASC`,
    {
      replacements: { organizationId },
      mapToModel: true,
      model: VendorModel,
    },
  );

  const vendorIds = (vendors as VendorModel[])
    .map((v) => v.id)
    .filter((id): id is number => typeof id === "number");
  const customFieldsByVendor = await fetchCustomFieldsForEntities(
    "vendor",
    vendorIds,
    organizationId,
  );

  // Batched reads: one projects query (narrowed to the viewer) and one
  // reviewer-names query for all vendors
  const projectsByVendor = await vendorProjectIdsByVendorQuery(vendorIds, organizationId, viewer);

  // Reviewer names for all vendors in one read
  const reviewerIds = [
    ...new Set(
      (vendors as VendorModel[])
        .map((v) => v.reviewer)
        .filter((id): id is number => typeof id === "number"),
    ),
  ];
  const reviewerRows = (
    reviewerIds.length > 0
      ? await sequelize.query(
          `SELECT id, name || ' ' || surname AS full_name FROM users WHERE id IN (:reviewerIds)`,
          {
            replacements: { reviewerIds },
            type: QueryTypes.SELECT,
          },
        )
      : []
  ) as { id: number; full_name: string }[];
  const reviewerNameById = new Map(reviewerRows.map((r) => [Number(r.id), r.full_name]));

  const vendorsWithDetails = [];
  for (let vendor of vendors as VendorModel[]) {
    // Extract dataValues to include all database columns including scorecard fields
    vendorsWithDetails.push({
      ...vendor.dataValues,
      created_at: (vendor.createdAt ?? vendor.created_at)?.toISOString(),
      updated_at: (vendor.updatedAt ?? vendor.updated_at)?.toISOString(),
      projects: projectsByVendor.get(vendor.id!) ?? [],
      reviewer_name:
        typeof vendor.reviewer === "number" ? (reviewerNameById.get(vendor.reviewer) ?? "") : "",
      custom_fields: customFieldsByVendor.get(vendor.id!) ?? [],
    });
  }
  return vendorsWithDetails;
};

/**
 * @param options.transaction read on this transaction. When the caller holds a transaction, pass
 *   it: the query then runs on its connection instead of taking a second one from the pool.
 * @param options.forUpdate lock the vendor row (SELECT ... FOR UPDATE) until
 *   the transaction ends; requires options.transaction.
 * @param options.viewer the reader, to narrow `projects` to the use cases
 *   they can see. Omit for a caller that reads for the system.
 */
export const getVendorByIdQuery = async (
  id: number,
  organizationId: number,
  options: { transaction?: Transaction; forUpdate?: boolean; viewer?: ProjectViewer } = {},
): Promise<IVendor | null> => {
  const { transaction } = options;
  const lock = options.forUpdate && transaction ? " FOR UPDATE" : "";
  const result = await sequelize.query(
    `SELECT * FROM vendors WHERE organization_id = :organizationId AND id = :id${lock}`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: VendorModel,
      ...(transaction ? { transaction } : {}),
    },
  );
  if (!result.length) return null;
  const projects = await vendorProjectIdsQuery(id, organizationId, options.viewer, transaction);
  const vendor = result[0] as VendorModel;
  return {
    ...vendor.dataValues,
    created_at: (vendor.createdAt ?? vendor.created_at)?.toISOString(),
    updated_at: (vendor.updatedAt ?? vendor.updated_at)?.toISOString(),
    projects,
  };
};

export const getVendorByProjectIdQuery = async (
  project_id: number,
  organizationId: number,
): Promise<IVendor[] | null> => {
  const projectExists = await sequelize.query(
    `SELECT 1 AS exists FROM projects WHERE organization_id = :organizationId AND id = :project_id`,
    { replacements: { organizationId, project_id } },
  );
  if (!(projectExists[0].length > 0)) return null;
  const vendors_projects = await sequelize.query(
    `SELECT vendor_id FROM vendors_projects WHERE organization_id = :organizationId AND project_id = :project_id`,
    {
      replacements: { organizationId, project_id },
      mapToModel: true,
      model: VendorsProjectsModel,
    },
  );
  const vendorIds = (vendors_projects || [])
    .map((vp) => vp.vendor_id)
    .filter((id): id is number => typeof id === "number");
  const vendorRows =
    vendorIds.length > 0
      ? await sequelize.query(
          `SELECT * FROM vendors WHERE organization_id = :organizationId AND id IN (:vendorIds)`,
          {
            replacements: { organizationId, vendorIds },
            mapToModel: true,
            model: VendorModel,
          },
        )
      : [];
  // Preserve the vendors_projects row order of the old per-row loop
  const vendorById = new Map((vendorRows as VendorModel[]).map((v) => [v.id!, v]));
  const vendors: IVendor[] = [];
  for (let vendors_project of vendors_projects || []) {
    const v = vendorById.get(vendors_project.vendor_id!);
    if (!v) continue;
    // commenting as, for the current functionality, project and vendor have 1:1 mapping
    // const projects = await sequelize.query("SELECT project_id FROM vendors_projects WHERE vendor_id = $1", [vendors_project.vendor_id])
    // vendors.push({ ...vendor[0], projects: projects.map(p => p.project_id) })
    vendors.push({
      ...v.dataValues,
      created_at: (v.createdAt ?? v.created_at)?.toISOString(),
      updated_at: (v.updatedAt ?? v.updated_at)?.toISOString(),
      projects: [project_id],
    });
  }
  return vendors;
};

export const addVendorProjects = async (
  vendorId: number,
  projects: number[],
  organizationId: number,
  transaction: Transaction,
) => {
  if (projects.length === 0) return [];
  // Selecting the project rows rather than inserting bare values does three
  // things: it tags the link with the project's is_demo (the way
  // projects_frameworks and projects_members are tagged), it keeps the link
  // inside the organization, and it drops duplicate ids. A link that is
  // already there is left as it is.
  const vendors_projects = await sequelize.query(
    `INSERT INTO vendors_projects (organization_id, vendor_id, project_id, is_demo)
     SELECT :organizationId, :vendorId, p.id, p.is_demo
       FROM projects p
      WHERE p.organization_id = :organizationId AND p.id IN (:projects)
     ON CONFLICT (vendor_id, project_id) DO NOTHING
     RETURNING *`,
    {
      replacements: { organizationId, vendorId, projects },
      mapToModel: true,
      model: VendorsProjectsModel,
      transaction,
    },
  );
  return vendors_projects;
};

/**
 * Nullable vendor columns whose Postgres type (enum, integer, timestamp)
 * rejects ''. The vendor drawer sends '' for a cleared select or date, so ''
 * means "none" here, as NULL. review_result is VARCHAR and keeps ''.
 */
const VENDOR_EMPTY_MEANS_NULL: ReadonlySet<string> = new Set([
  "review_status",
  "reviewer",
  "review_date",
  "data_sensitivity",
  "business_criticality",
  "past_issues",
  "regulatory_exposure",
  "risk_score",
]);

/** The value to write to vendor column `column`: '' becomes NULL where the type needs it. */
export const vendorColumnValue = (column: string, value: unknown): unknown =>
  value === "" && VENDOR_EMPTY_MEANS_NULL.has(column) ? null : value;

/**
 * Tenant guard for a vendor's assignee and reviewer: a new or changed one must
 * be a member of the organization, or the assignment email would send the
 * vendor's name and description to another organization's user. Every vendor
 * write (REST, Advisor, AI app import, demo seed) goes through
 * createNewVendorQuery / updateVendorByIdQuery, which call this.
 *
 * @throws ValidationException naming the first offending field.
 */
export const assertVendorUsersInOrganization = async (
  vendor: Partial<IVendor>,
  organizationId: number,
  transaction: Transaction,
  stored?: Partial<IVendor> | null,
): Promise<void> => {
  const outside = await findUserFieldOutsideOrganization(
    [
      { field: "assignee", value: vendor.assignee, stored: stored ? stored.assignee : undefined },
      { field: "reviewer", value: vendor.reviewer, stored: stored ? stored.reviewer : undefined },
    ],
    organizationId,
    transaction,
  );
  if (!outside) return;
  const invalid = outside.reason === "invalid";
  if (outside.field === "assignee") {
    throw new ValidationException(
      invalid
        ? "The vendor assignee is not a valid user id"
        : "The vendor assignee must be a member of this organization",
      "assignee",
      outside.value,
    );
  }
  throw new ValidationException(
    invalid
      ? "The vendor reviewer is not a valid user id"
      : "The vendor reviewer must be a member of this organization",
    "reviewer",
    outside.value,
  );
};

export const createNewVendorQuery = async (
  vendor: IVendor,
  organizationId: number,
  transaction: Transaction,
  is_demo: boolean = false,
  /** Bulk loads turn this off: one automation per row is not what anyone configured. */
  options: { runAutomations: boolean } = { runAutomations: true },
): Promise<VendorModel> => {
  await assertVendorUsersInOrganization(vendor, organizationId, transaction);

  // Build dynamic query for optional fields
  const fields = [
    "organization_id",
    "order_no",
    "vendor_name",
    "vendor_provides",
    "assignee",
    "website",
    "vendor_contact_person",
    "is_demo",
  ];
  const values = [
    "organization_id",
    "order_no",
    "vendor_name",
    "vendor_provides",
    "assignee",
    "website",
    "vendor_contact_person",
    "is_demo",
  ];
  const replacements: any = {
    organization_id: organizationId,
    order_no: vendor.order_no || null,
    vendor_name: vendor.vendor_name,
    vendor_provides: vendor.vendor_provides,
    assignee: vendor.assignee,
    website: vendor.website,
    vendor_contact_person: vendor.vendor_contact_person,
    is_demo: is_demo,
  };

  // Add optional review fields only if provided
  if (vendor.review_result !== undefined) {
    fields.push("review_result");
    values.push("review_result");
    replacements.review_result = vendor.review_result;
  }
  if (vendor.review_status !== undefined) {
    fields.push("review_status");
    values.push("review_status");
    replacements.review_status = vendorColumnValue("review_status", vendor.review_status);
  }
  if (vendor.reviewer !== undefined) {
    fields.push("reviewer");
    values.push("reviewer");
    replacements.reviewer = vendorColumnValue("reviewer", vendor.reviewer);
  }
  if (vendor.review_date !== undefined) {
    fields.push("review_date");
    values.push("review_date");
    replacements.review_date = vendorColumnValue("review_date", vendor.review_date);
  }

  // Add optional scorecard fields only if provided
  if (vendor.data_sensitivity !== undefined) {
    fields.push("data_sensitivity");
    values.push("data_sensitivity");
    replacements.data_sensitivity = vendorColumnValue("data_sensitivity", vendor.data_sensitivity);
  }
  if (vendor.business_criticality !== undefined) {
    fields.push("business_criticality");
    values.push("business_criticality");
    replacements.business_criticality = vendorColumnValue(
      "business_criticality",
      vendor.business_criticality,
    );
  }
  if (vendor.past_issues !== undefined) {
    fields.push("past_issues");
    values.push("past_issues");
    replacements.past_issues = vendorColumnValue("past_issues", vendor.past_issues);
  }
  if (vendor.regulatory_exposure !== undefined) {
    fields.push("regulatory_exposure");
    values.push("regulatory_exposure");
    replacements.regulatory_exposure = vendorColumnValue(
      "regulatory_exposure",
      vendor.regulatory_exposure,
    );
  }
  // Computed from the scorecard answers; a sent risk_score is ignored.
  fields.push("risk_score");
  values.push("risk_score");
  replacements.risk_score = calculateVendorRiskScore({
    data_sensitivity: replacements.data_sensitivity,
    business_criticality: replacements.business_criticality,
    past_issues: replacements.past_issues,
    regulatory_exposure: replacements.regulatory_exposure,
  });
  // The other names and the identifiers are optional
  for (const field of [
    "other_names",
    "country",
    "registration_number",
    "lei",
    "sec_cik",
  ] as const) {
    if (vendor[field] !== undefined) {
      fields.push(field);
      values.push(field);
      replacements[field] = vendor[field];
    }
  }

  const fieldsList = fields.join(", ");
  const valuesList = values.map((v) => `:${v}`).join(", ");

  const result = await sequelize.query(
    `INSERT INTO vendors (${fieldsList}) VALUES (${valuesList}) RETURNING *`,
    {
      replacements,
      mapToModel: true,
      model: VendorModel,
      transaction,
    },
  );
  const createdVendor = result[0] as VendorModel & { projects: number[] };
  const vendorId = createdVendor.id!;

  createdVendor["projects"] = [];
  if (vendor.projects && vendor.projects.length > 0) {
    const vendors_projects = await addVendorProjects(
      vendorId,
      vendor.projects,
      organizationId,
      transaction,
    );
    createdVendor["projects"] = vendors_projects.map((p) => p.project_id);
  }
  await updateProjectUpdatedByIdQuery(vendorId, "vendors", organizationId, transaction);

  if (!options.runAutomations) return createdVendor;

  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. After commit: a rolled-back write must not send the email.
  await runEventAutomations(
    organizationId,
    "vendor_added",
    () => buildVendorReplacements(createdVendor),
    { transaction, logContext: `vendor_added, vendor ${vendorId}` },
  );
  return createdVendor;
};

export const updateVendorByIdQuery = async (
  {
    id,
    vendor,
    userId,
    role,
    transaction,
  }: {
    id: number;
    vendor: Partial<IVendor>;
    userId: number;
    role: string;
    transaction: Transaction;
  },
  organizationId: number,
): Promise<IVendor> => {
  // Read and lock the stored row on the caller's transaction: the "unchanged"
  // comparison below must see what this UPDATE will overwrite, or a
  // concurrent save could be overwritten with a non-member that is no
  // longer the stored value. The risk score is computed from it too.
  const oldVendor = await getVendorByIdQuery(id, organizationId, {
    transaction,
    forUpdate: true,
  });

  const updateVendor: Partial<Record<keyof IVendor, any>> & { organizationId?: number } = {};
  const columns = [
    "vendor_name",
    "vendor_provides",
    "assignee",
    "website",
    "vendor_contact_person",
    "review_result",
    "review_status",
    "reviewer",
    "review_date",
    "data_sensitivity",
    "business_criticality",
    "past_issues",
    "regulatory_exposure",
    "other_names",
    "country",
    "registration_number",
    "lei",
    "sec_cik",
  ].filter((f) => {
    // For review and scorecard fields, allow undefined or null to be updated (to clear the field)
    // For other required fields, only update if they have a value
    const isReviewField = ["review_result", "review_status", "reviewer", "review_date"].includes(f);
    const isScorecardField = [
      "data_sensitivity",
      "business_criticality",
      "past_issues",
      "regulatory_exposure",
      // Not scorecard answers, but a person clears them the same way: by sending them empty.
      "other_names",
      "country",
      "registration_number",
      "lei",
      "sec_cik",
    ].includes(f);
    const value = vendor[f as keyof IVendor];

    if (isReviewField || isScorecardField) {
      // Review and scorecard fields: include if explicitly provided (even if null/empty)
      if (value !== undefined) {
        updateVendor[f as keyof IVendor] = vendorColumnValue(f, value);
        return true;
      }
    } else {
      // Required fields: include only if they have a value
      if (value !== undefined && value) {
        updateVendor[f as keyof IVendor] = value;
        return true;
      }
    }
    return false;
  });

  // The risk score follows the scorecard answers as they will be stored: the
  // ones this request writes, else the stored ones. A sent risk_score is ignored.
  if (oldVendor) {
    const answer = (field: keyof IVendor) =>
      field in updateVendor ? updateVendor[field] : oldVendor[field];
    updateVendor.risk_score = calculateVendorRiskScore({
      data_sensitivity: answer("data_sensitivity"),
      business_criticality: answer("business_criticality"),
      past_issues: answer("past_issues"),
      regulatory_exposure: answer("regulatory_exposure"),
    });
    columns.push("risk_score");
  }
  const setClause = columns.map((f) => `${f} = :${f}`).join(", ");
  // Only a new or changed person is checked: one who has since left the
  // organization stays on the vendor and must not block every other edit.
  await assertVendorUsersInOrganization(vendor, organizationId, transaction, oldVendor);

  // A request that changes only links names no column: read the row back
  // instead of building an UPDATE with an empty SET.
  const query = setClause
    ? `UPDATE vendors SET ${setClause} WHERE organization_id = :organizationId AND id = :id RETURNING *;`
    : `SELECT * FROM vendors WHERE organization_id = :organizationId AND id = :id;`;

  updateVendor.organizationId = organizationId;

  updateVendor.id = id;

  const result: IVendor[] = await sequelize.query(query, {
    replacements: updateVendor,
    mapToModel: true,
    model: VendorModel,
    // type: QueryTypes.UPDATE,
    transaction,
  });

  if (!result[0]) return result[0];

  // `projects` absent: links unchanged. `projects: []` unlinks every use
  // case the user can see.
  if (Array.isArray(vendor.projects)) {
    await setVisibleVendorProjects(
      { vendorId: id, projectIds: vendor.projects, userId, role, transaction },
      organizationId,
    );
  }
  // Every stored link: the caller diffs them against the links before.
  result[0]["projects"] = await vendorProjectIdsQuery(id, organizationId, undefined, transaction);
  await updateProjectUpdatedByIdQuery(id, "vendors", organizationId, transaction);
  const updatedVendor = result[0];
  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. After commit: a rolled-back write must not send the email.
  await runEventAutomations(
    organizationId,
    "vendor_updated",
    () => buildVendorUpdateReplacements(oldVendor, updatedVendor),
    { transaction, logContext: `vendor_updated, vendor ${id}` },
  );
  return updatedVendor;
};

/** Rows that point at a vendor by type and id, with no foreign key to cascade. */
const VENDOR_LEFTOVERS = [
  `DELETE FROM custom_field_values WHERE organization_id = :organizationId AND entity_type = 'vendor' AND entity_id = :id`,
  `DELETE FROM notes WHERE organization_id = :organizationId AND attached_to = 'VENDOR' AND attached_to_id = :idText`,
  `DELETE FROM task_entity_links WHERE organization_id = :organizationId AND entity_type = 'vendor' AND entity_id = :id`,
  `DELETE FROM share_links WHERE organization_id = :organizationId AND resource_type = 'vendor' AND resource_id = :id`,
];

/**
 * Hard-deletes a vendor (decision 6 of the vendors audit) with everything
 * that points at it: its risks and their custom field values, its own custom
 * field values, notes, task links, share links and use case links. Pending
 * approval requests for it are withdrawn. The vendor and each risk still
 * active get a "deleted" history entry, as `deletedBy` or, without one (an
 * Advisor tool), as the system. Returns false, touching nothing, when the
 * organization has no such vendor.
 */
export const deleteVendorByIdQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
  deletedBy?: number,
): Promise<boolean> => {
  const [vendorRow] = await sequelize.query<{ id: number }>(
    `SELECT id FROM vendors WHERE organization_id = :organizationId AND id = :id FOR UPDATE`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  if (!vendorRow) return false;

  // Assessment data is never removed by default, so a vendor with assessments stays. The
  // foreign key (vendor_assessments.vendor_id, no ON DELETE action) would refuse the delete
  // anyway; this words the refusal. The vendor row is locked, and a new assessment needs a
  // lock on it too, so the count cannot change before the delete.
  const assessmentCount = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM vendor_assessments
      WHERE organization_id = :organizationId AND vendor_id = :id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  const assessments = assessmentCount[0]?.count ?? 0;
  if (assessments > 0) {
    throw new ConflictException(
      `This vendor has ${assessments} assessments and cannot be deleted`,
      "vendor",
      undefined,
      {
        i18nKey: "This vendor has {count} assessments and cannot be deleted",
        i18nVars: { count: assessments },
        metadata: { assessments },
      },
    );
  }

  await deleteVendorRisksForVendorQuery(id, organizationId, transaction, deletedBy);
  for (const sql of VENDOR_LEFTOVERS) {
    await sequelize.query(sql, {
      replacements: { organizationId, id, idText: String(id) },
      transaction,
    });
  }
  const pendingApprovals = await sequelize.query<{ id: number }>(
    `SELECT id FROM approval_requests
      WHERE organization_id = :organizationId AND entity_type = 'vendor' AND entity_id = :id AND status = :pending`,
    {
      replacements: { organizationId, id, pending: ApprovalRequestStatus.PENDING },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  for (const request of pendingApprovals) {
    await withdrawApprovalRequestQuery(request.id, organizationId, transaction, {
      changedBy: deletedBy ?? null,
    });
  }
  await recordEntityDeletion(
    "vendor",
    id,
    deletedBy ?? null,
    organizationId,
    transaction,
    deletedBy === undefined,
  );
  await updateProjectUpdatedByIdQuery(id, "vendors", organizationId, transaction);
  await sequelize.query(
    `DELETE FROM vendors_projects WHERE organization_id = :organizationId AND vendor_id = :id`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: VendorsProjectsModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  const result = await sequelize.query(
    `DELETE FROM vendors WHERE organization_id = :organizationId AND id = :id RETURNING *`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: VendorModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  const deletedVendor = result[0];
  // Nothing deleted (unknown id): no "vendor deleted" email.
  if (!deletedVendor) return false;
  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. After commit: a rolled-back write must not send the email.
  await runEventAutomations(
    organizationId,
    "vendor_deleted",
    () => buildVendorReplacements(deletedVendor),
    { transaction, logContext: `vendor_deleted, vendor ${id}` },
  );
  return result.length > 0;
};

/** The ids of the use cases the user can see (all of the organization's for an Admin). */
const visibleProjectIdSet = async (
  viewer: { userId: number; role: string; transaction?: Transaction },
  organizationId: number,
): Promise<Set<number>> =>
  new Set((await getUserProjects(viewer, organizationId)).map((p) => p.id!));

/**
 * The ids of `projectIds` the user can see, as numbers, without repeats. A
 * new vendor is linked only to these, as an update would link it
 * (setVisibleVendorProjects).
 */
export const visibleVendorProjectIds = async (
  projectIds: unknown[],
  viewer: { userId: number; role: string; transaction?: Transaction },
  organizationId: number,
): Promise<number[]> => {
  const visible = await visibleProjectIdSet(viewer, organizationId);
  return Array.from(new Set(projectIds.map(Number))).filter((id) => visible.has(id));
};

interface SetVisibleVendorProjectsParams {
  vendorId: number;
  /** The use cases the vendor should be linked to, among those the user can see. */
  projectIds: unknown[];
  userId: number;
  role: string;
  transaction: Transaction;
}

/**
 * Sets a vendor's links to the use cases the user can see, and leaves its
 * links to every other use case as they are. A non-Admin doesn't see every
 * use case, so the client's list can't speak for the others: an id the user
 * can't see is neither added nor removed.
 */
export const setVisibleVendorProjects = async (
  { vendorId, projectIds, userId, role, transaction }: SetVisibleVendorProjectsParams,
  organizationId: number,
): Promise<void> => {
  const visible = await visibleProjectIdSet({ userId, role, transaction }, organizationId);
  if (visible.size === 0) return;
  const wanted = Array.from(new Set(projectIds.map(Number))).filter((id) => visible.has(id));

  await sequelize.query(
    `DELETE FROM vendors_projects
      WHERE organization_id = :organizationId
        AND vendor_id = :vendorId
        AND project_id IN (:visible)
        ${wanted.length > 0 ? "AND project_id NOT IN (:wanted)" : ""}`,
    {
      replacements: { organizationId, vendorId, visible: Array.from(visible), wanted },
      transaction,
    },
  );
  await addVendorProjects(vendorId, wanted, organizationId, transaction);
};
