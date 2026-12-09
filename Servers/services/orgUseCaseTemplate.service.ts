import { Transaction } from "sequelize";
import {
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  OrgUseCaseTemplate,
  OrgUseCaseTemplateInput,
} from "../domain.layer/interfaces/i.orgUseCaseTemplate";
import {
  ParsedTemplateInput,
  parseOrgUseCaseTemplateInput,
} from "../middleware/validators/orgUseCaseTemplate.validator";
import { useCaseFrameworkName } from "../structures/use-case-templates";
import { beginOrganizationTransaction } from "../utils/aiDetectionDecisions.utils";
import logger from "../utils/logger/fileLogger";
import {
  deleteOrgUseCaseTemplateRow,
  deleteTemplateRisksExcept,
  existingFrameworkIds,
  insertOrgUseCaseTemplate,
  lockOrgUseCaseTemplate,
  orgUseCaseTemplateNameTaken,
  replaceTemplateFrameworks,
  saveTemplateRisk,
  selectOrgUseCaseTemplates,
  selectTemplateRiskIds,
  updateOrgUseCaseTemplateRow,
} from "../utils/orgUseCaseTemplate.utils";

export interface OrgUseCaseTemplateContext {
  organizationId: number;
  userId: number;
}

const DUPLICATE_NAME_MESSAGE = "A template with this name already exists.";

/** The organization's templates by name, with how many use cases each one is linked to. */
export async function listOrgUseCaseTemplates(
  organizationId: number,
): Promise<OrgUseCaseTemplate[]> {
  return selectOrgUseCaseTemplates(organizationId);
}

export async function getOrgUseCaseTemplate(
  id: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<OrgUseCaseTemplate | null> {
  return (await selectOrgUseCaseTemplates(organizationId, id, transaction))[0] ?? null;
}

/** Frameworks a use case can take: EU AI Act or a bundled, non-organizational one that exists. */
async function assertFrameworksAllowed(ids: number[], transaction: Transaction): Promise<void> {
  const outOfScope = ids.filter((id) => useCaseFrameworkName(id) === null);
  if (outOfScope.length > 0) {
    const ids = outOfScope.join(", ");
    throw new ValidationException(
      `Framework ${ids} cannot be added to a use case template`,
      "framework_ids",
      outOfScope,
      { i18nKey: "Framework {ids} cannot be added to a use case template", i18nVars: { ids } },
    );
  }
  const existing = new Set(await existingFrameworkIds(ids, transaction));
  const missing = ids.filter((id) => !existing.has(id));
  if (missing.length > 0) {
    const ids = missing.join(", ");
    throw new ValidationException(`Unknown framework ${ids}`, "framework_ids", missing, {
      i18nKey: "Unknown framework {ids}",
      i18nVars: { ids },
    });
  }
}

async function assertNameFree(
  name: string,
  organizationId: number,
  excludeId: number | null,
  transaction: Transaction,
): Promise<void> {
  if (await orgUseCaseTemplateNameTaken(name, organizationId, excludeId, transaction)) {
    throw new ValidationException(DUPLICATE_NAME_MESSAGE, "name", name);
  }
}

/** A concurrent insert of the same name loses at the unique index; report it as a duplicate. */
const asDuplicateName = (error: unknown): unknown =>
  (error as { original?: { code?: string } })?.original?.code === "23505"
    ? new ValidationException(DUPLICATE_NAME_MESSAGE, "name")
    : error;

/**
 * Roll back unless the transaction already ended (a commit that failed), and
 * never let a rollback error replace the error being handled.
 */
export async function rollbackUnlessFinished(transaction: Transaction): Promise<void> {
  if ((transaction as Transaction & { finished?: string }).finished) return;
  try {
    await transaction.rollback();
  } catch (rollbackError) {
    logger.error("Use case template rollback failed:", rollbackError);
  }
}

export async function createOrgUseCaseTemplate(
  input: OrgUseCaseTemplateInput,
  ctx: OrgUseCaseTemplateContext,
): Promise<OrgUseCaseTemplate> {
  const parsed: ParsedTemplateInput = parseOrgUseCaseTemplateInput(input);
  if (parsed.risks.some((r) => r.id !== undefined)) {
    throw new ValidationException("A new template cannot reuse risk ids", "risks");
  }
  const transaction = await beginOrganizationTransaction(ctx.organizationId);
  try {
    await assertFrameworksAllowed(parsed.framework_ids, transaction);
    await assertNameFree(parsed.name, ctx.organizationId, null, transaction);
    const id = await insertOrgUseCaseTemplate(parsed, ctx.organizationId, ctx.userId, transaction);
    await replaceTemplateFrameworks(id, parsed.framework_ids, ctx.organizationId, transaction);
    for (const [index, risk] of parsed.risks.entries()) {
      await saveTemplateRisk(id, risk, index, ctx.organizationId, transaction);
    }
    const created = await getOrgUseCaseTemplate(id, ctx.organizationId, transaction);
    await transaction.commit();
    return created!;
  } catch (error) {
    await rollbackUnlessFinished(transaction);
    throw asDuplicateName(error);
  }
}

/**
 * Replaces the template's fields. Risks sent with an id are updated in place
 * (use cases keep tracking them), risks without an id are added and risks not
 * sent are removed. Frameworks are replaced.
 */
export async function updateOrgUseCaseTemplate(
  id: number,
  input: OrgUseCaseTemplateInput,
  ctx: OrgUseCaseTemplateContext,
): Promise<OrgUseCaseTemplate> {
  const parsed = parseOrgUseCaseTemplateInput(input);
  const transaction = await beginOrganizationTransaction(ctx.organizationId);
  try {
    if (!(await lockOrgUseCaseTemplate(id, ctx.organizationId, transaction))) {
      throw new NotFoundException("Use case template not found", "UseCaseTemplate", id);
    }
    await assertFrameworksAllowed(parsed.framework_ids, transaction);
    await assertNameFree(parsed.name, ctx.organizationId, id, transaction);

    const ownRiskIds = new Set(await selectTemplateRiskIds(id, ctx.organizationId, transaction));
    const foreign = parsed.risks.filter((r) => r.id !== undefined && !ownRiskIds.has(r.id));
    if (foreign.length > 0) {
      const ids = foreign.map((r) => r.id).join(", ");
      throw new ValidationException(
        `Risk ${ids} does not belong to this template`,
        "risks",
        undefined,
        { i18nKey: "Risk {ids} does not belong to this template", i18nVars: { ids } },
      );
    }

    await updateOrgUseCaseTemplateRow(id, parsed, ctx.organizationId, transaction);
    await replaceTemplateFrameworks(id, parsed.framework_ids, ctx.organizationId, transaction);
    const keep = parsed.risks.flatMap((r) => (r.id === undefined ? [] : [r.id]));
    await deleteTemplateRisksExcept(id, keep, ctx.organizationId, transaction);
    for (const [index, risk] of parsed.risks.entries()) {
      await saveTemplateRisk(id, risk, index, ctx.organizationId, transaction);
    }
    const updated = await getOrgUseCaseTemplate(id, ctx.organizationId, transaction);
    await transaction.commit();
    return updated!;
  } catch (error) {
    await rollbackUnlessFinished(transaction);
    throw asDuplicateName(error);
  }
}

/** Deletes the template; linked use cases and their risks stay, only the link clears. */
export async function deleteOrgUseCaseTemplate(
  id: number,
  organizationId: number,
): Promise<boolean> {
  const transaction = await beginOrganizationTransaction(organizationId);
  try {
    const deleted = await deleteOrgUseCaseTemplateRow(id, organizationId, transaction);
    await transaction.commit();
    return deleted;
  } catch (error) {
    await rollbackUnlessFinished(transaction);
    throw error;
  }
}
