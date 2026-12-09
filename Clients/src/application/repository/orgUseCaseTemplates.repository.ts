import { apiServices } from "../../infrastructure/api/networkServices";
import type {
  ApplyMissingItem,
  ApplyMissingResult,
  OrgUseCaseTemplate,
  OrgUseCaseTemplateInput,
  UseCaseMissingItems,
} from "../../domain/types/OrgUseCaseTemplate";

/** The library, managed by Admins (organization.admin). */
const ROUTE = "/v1/organization-use-case-templates";
/** The same templates for the "Create use case" picker (useCase.edit). */
const PICKER_ROUTE = "/v1/use-case-templates/organization";

const unwrap = <T>(response: { data: unknown }): T => (response.data as { data: T }).data;

/**
 * The organization's templates for the "Create use case" picker. A failure
 * (a role without useCase.edit gets a 403) leaves the built-ins on offer, so
 * no global error toast is shown for it.
 */
export async function getOrgTemplatesForPicker(): Promise<OrgUseCaseTemplate[]> {
  return unwrap(await apiServices.get(PICKER_ROUTE, { suppressGlobalErrorToast: true }));
}

export async function listOrgUseCaseTemplates(): Promise<OrgUseCaseTemplate[]> {
  return unwrap(await apiServices.get(ROUTE));
}

export async function getOrgUseCaseTemplate(id: number): Promise<OrgUseCaseTemplate> {
  return unwrap(await apiServices.get(`${ROUTE}/${id}`));
}

/** The editor shows the reason for a refused save itself, so no global toast. */
const EDITOR_ERRORS_INLINE = { suppressGlobalErrorToast: true };

export async function createOrgUseCaseTemplate(
  input: OrgUseCaseTemplateInput,
): Promise<OrgUseCaseTemplate> {
  return unwrap(await apiServices.post(ROUTE, input, EDITOR_ERRORS_INLINE));
}

export async function updateOrgUseCaseTemplate(
  id: number,
  input: OrgUseCaseTemplateInput,
): Promise<OrgUseCaseTemplate> {
  return unwrap(await apiServices.put(`${ROUTE}/${id}`, input, EDITOR_ERRORS_INLINE));
}

export async function deleteOrgUseCaseTemplate(id: number): Promise<void> {
  await apiServices.delete(`${ROUTE}/${id}`);
}

/** Per linked use case, the template frameworks and risks it lacks. */
export async function getTemplateMissingItems(id: number): Promise<UseCaseMissingItems[]> {
  return unwrap(await apiServices.get(`${ROUTE}/${id}/missing`));
}

/** Adds the selected missing items to their use cases. */
export async function applyTemplateMissingItems(
  id: number,
  items: ApplyMissingItem[],
): Promise<ApplyMissingResult> {
  return unwrap(await apiServices.post(`${ROUTE}/${id}/apply`, { items }));
}
