import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { APIError } from "../tools/error";
import {
  VendorAssessmentAction,
  archiveVendorQuestionnaireTemplate,
  createVendorAssessment,
  createVendorQuestionnaireTemplate,
  deleteVendorQuestionnaireTemplate,
  duplicateVendorQuestionnaireTemplate,
  getVendorAssessment,
  getVendorQuestionnaireTemplate,
  listVendorAssessments,
  listVendorQuestionnaireTemplates,
  runVendorAssessmentAction,
  updateVendorAssessment,
  updateVendorQuestionnaireTemplate,
} from "../repository/vendorAssessment.repository";
import {
  VendorAssessmentDetail,
  VendorAssessmentInput,
  VendorAssessmentSummary,
  VendorQuestionnaireTemplate,
  VendorQuestionnaireTemplateInput,
  VendorQuestionnaireTemplateSummary,
} from "../../domain/interfaces/i.vendorAssessment";

export const VENDOR_ASSESSMENTS_KEY = ["vendorAssessments"] as const;
const TEMPLATES_KEY = [...VENDOR_ASSESSMENTS_KEY, "templates"] as const;
const ASSESSMENTS_KEY = [...VENDOR_ASSESSMENTS_KEY, "assessments"] as const;

/** `enabled` is whether the extension is on: its routes answer 403 otherwise. */
export function useVendorQuestionnaireTemplates(enabled: boolean, includeArchived = false) {
  return useQuery<VendorQuestionnaireTemplateSummary[], APIError>({
    queryKey: [...TEMPLATES_KEY, "list", includeArchived],
    queryFn: () => listVendorQuestionnaireTemplates(includeArchived),
    enabled,
  });
}

export function useVendorQuestionnaireTemplate(id: number | null, enabled = true) {
  return useQuery<VendorQuestionnaireTemplate, APIError>({
    queryKey: [...TEMPLATES_KEY, "detail", id],
    queryFn: () => getVendorQuestionnaireTemplate(id as number),
    enabled: enabled && id !== null,
    // The builder keeps its own copy while it is edited; a refetch must not replace it.
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useVendorAssessments(enabled: boolean) {
  return useQuery<VendorAssessmentSummary[], APIError>({
    queryKey: [...ASSESSMENTS_KEY, "list"],
    queryFn: () => listVendorAssessments(),
    enabled,
  });
}

export function useVendorAssessment(id: number | null, enabled = true) {
  return useQuery<VendorAssessmentDetail, APIError>({
    queryKey: [...ASSESSMENTS_KEY, "detail", id],
    queryFn: () => getVendorAssessment(id as number),
    enabled: enabled && id !== null,
  });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: VENDOR_ASSESSMENTS_KEY });
}

export function useSaveVendorQuestionnaireTemplate() {
  const onSettled = useInvalidate();
  return useMutation<
    VendorQuestionnaireTemplate,
    APIError,
    { id: number | null; input: VendorQuestionnaireTemplateInput }
  >({
    mutationFn: ({ id, input }) =>
      id === null
        ? createVendorQuestionnaireTemplate(input)
        : updateVendorQuestionnaireTemplate(id, input),
    onSettled,
  });
}

export type TemplateRowAction =
  | { kind: "archive"; id: number; archived: boolean }
  | { kind: "duplicate"; id: number }
  | { kind: "delete"; id: number };

export function useVendorQuestionnaireTemplateAction() {
  const onSettled = useInvalidate();
  return useMutation<unknown, APIError, TemplateRowAction>({
    mutationFn: (action) => {
      if (action.kind === "archive") {
        return archiveVendorQuestionnaireTemplate(action.id, action.archived);
      }
      if (action.kind === "duplicate") return duplicateVendorQuestionnaireTemplate(action.id);
      return deleteVendorQuestionnaireTemplate(action.id);
    },
    onSettled,
  });
}

export function useSaveVendorAssessment() {
  const onSettled = useInvalidate();
  return useMutation<
    VendorAssessmentSummary,
    APIError,
    { id: number | null; input: VendorAssessmentInput }
  >({
    mutationFn: ({ id, input }) => {
      if (id === null) return createVendorAssessment(input);
      const { vendor_id: _vendor, ...rest } = input;
      return updateVendorAssessment(id, rest);
    },
    onSettled,
  });
}

export function useVendorAssessmentAction() {
  const onSettled = useInvalidate();
  return useMutation<
    VendorAssessmentSummary,
    APIError,
    { id: number; action: VendorAssessmentAction }
  >({
    mutationFn: ({ id, action }) => runVendorAssessmentAction(id, action),
    onSettled,
  });
}
