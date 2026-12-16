import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  applyTemplateMissingItems,
  createOrgUseCaseTemplate,
  deleteOrgUseCaseTemplate,
  getOrgTemplatesForPicker,
  getTemplateMissingItems,
  listOrgUseCaseTemplates,
  updateOrgUseCaseTemplate,
} from "../repository/orgUseCaseTemplates.repository";
import type {
  ApplyMissingItem,
  OrgUseCaseTemplate,
  OrgUseCaseTemplateInput,
  UseCaseMissingItems,
} from "../../domain/types/OrgUseCaseTemplate";

/** Every organization template query starts with this key, so one invalidation refreshes all. */
export const ORG_USE_CASE_TEMPLATES_KEY = ["orgUseCaseTemplates"] as const;

/**
 * The organization's templates for the "Create use case" picker. Not retried:
 * a 403 (no useCase.edit) stays a 403, and the picker then offers the built-ins.
 */
export function useOrgTemplatesForPicker({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery<OrgUseCaseTemplate[]>({
    queryKey: [...ORG_USE_CASE_TEMPLATES_KEY, "picker"],
    queryFn: getOrgTemplatesForPicker,
    retry: false,
    enabled,
  });
}

/** The template library (Settings), for Admins. */
export function useOrgUseCaseTemplates() {
  return useQuery<OrgUseCaseTemplate[]>({
    queryKey: [...ORG_USE_CASE_TEMPLATES_KEY, "list"],
    queryFn: listOrgUseCaseTemplates,
  });
}

/** The use cases linked to a template that lack some of its items. */
export function useOrgUseCaseTemplateMissing(id: number | null) {
  return useQuery<UseCaseMissingItems[]>({
    queryKey: [...ORG_USE_CASE_TEMPLATES_KEY, "missing", id],
    queryFn: () => getTemplateMissingItems(id as number),
    enabled: id !== null,
  });
}

function useInvalidateOrgTemplates() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ORG_USE_CASE_TEMPLATES_KEY });
}

export function useCreateOrgUseCaseTemplate() {
  const invalidate = useInvalidateOrgTemplates();
  return useMutation({
    mutationFn: (input: OrgUseCaseTemplateInput) => createOrgUseCaseTemplate(input),
    onSuccess: invalidate,
  });
}

export function useUpdateOrgUseCaseTemplate() {
  const invalidate = useInvalidateOrgTemplates();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: OrgUseCaseTemplateInput }) =>
      updateOrgUseCaseTemplate(id, input),
    onSuccess: invalidate,
  });
}

export function useDeleteOrgUseCaseTemplate() {
  const invalidate = useInvalidateOrgTemplates();
  return useMutation({
    mutationFn: (id: number) => deleteOrgUseCaseTemplate(id),
    onSuccess: invalidate,
  });
}

export function useApplyTemplateMissingItems() {
  const invalidate = useInvalidateOrgTemplates();
  return useMutation({
    mutationFn: ({ id, items }: { id: number; items: ApplyMissingItem[] }) =>
      applyTemplateMissingItems(id, items),
    onSuccess: invalidate,
  });
}
