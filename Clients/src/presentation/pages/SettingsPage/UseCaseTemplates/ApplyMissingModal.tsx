import { useState } from "react";
import { CircularProgress, Stack, Typography, useTheme } from "@mui/material";
import StandardModal from "../../../components/Modals/StandardModal";
import Checkbox from "../../../components/Inputs/Checkbox";
import {
  useApplyTemplateMissingItems,
  useOrgUseCaseTemplateMissing,
} from "../../../../application/hooks/useOrgUseCaseTemplates";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getClientErrorReason } from "../../../../application/utils/apiErrorReason";
import type {
  ApplyMissingItem,
  ApplyMissingResult,
  ApplySkipReason,
  OrgUseCaseTemplate,
} from "../../../../domain/types/OrgUseCaseTemplate";
import { fill, pluralKey } from "../../../../i18n/fill";
import { radiusPx } from "../../../themes/palette";

const SKIP_REASONS: Record<ApplySkipReason, string> = {
  approval_pending: "Approval pending: frameworks not added",
  approval_rejected: "Approval rejected",
  approval_withdrawn: "Approval withdrawn",
  retired: "Retired",
  not_linked: "No longer uses this template",
  failed: "Could not be updated",
};

/**
 * The reason a use case was skipped, saying so when only its frameworks were
 * left out. When the server names the refused frameworks, they are listed,
 * and "some" says that the other frameworks sent were added.
 */
export const skipReasonText = (
  t: (key: string) => string,
  skip: ApplyMissingResult["skipped"][number],
  frameworkName: (id: number) => string = String,
  sentFrameworkIds: number[] = [],
): string => {
  const reason = t(SKIP_REASONS[skip.reason]);
  if (!skip.frameworks_only || skip.reason === "approval_pending") return reason;
  const refused = skip.framework_ids ?? [];
  if (refused.length === 0) return fill(t("{reason}: frameworks not added"), { reason });
  const names = refused.map(frameworkName).join(", ");
  const someAdded = sentFrameworkIds.some((id) => !refused.includes(id));
  return fill(
    t(someAdded ? "Some frameworks not added: {names}" : "Frameworks not added: {names}"),
    {
      names,
    },
  );
};

const itemKey = (projectId: number, kind: "framework" | "risk", id: number) =>
  `${projectId}:${kind}:${id}`;

interface ApplyMissingModalProps {
  template: OrgUseCaseTemplate;
  onClose: () => void;
}

export default function ApplyMissingModal({ template, onClose }: ApplyMissingModalProps) {
  const theme = useTheme();
  const { t, lang } = useTranslation();
  const { data: missing, isLoading, isError } = useOrgUseCaseTemplateMissing(template.id);
  const applyItems = useApplyTemplateMissingItems();
  // Everything starts ticked, so only what the Admin unticks is kept.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<ApplyMissingResult | null>(null);
  // What was sent, so the result can tell "some frameworks" from all of them.
  const [sent, setSent] = useState<ApplyMissingItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const plural = (count: number, one: string, other: string) =>
    fill(t(pluralKey(lang, count, one, other)), { n: count });

  const frameworkName = (id: number) =>
    template.frameworks.find((framework) => framework.id === id)?.name ??
    fill(t("Framework {id}"), { id });
  const riskName = (id: number) =>
    template.risks.find((risk) => risk.id === id)?.risk_name ?? fill(t("Risk {id}"), { id });

  const toggle = (key: string) =>
    setUnticked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const selection: ApplyMissingItem[] = (missing ?? [])
    .map((useCase) => ({
      project_id: useCase.project_id,
      framework_ids: useCase.framework_ids.filter(
        (id) => !unticked.has(itemKey(useCase.project_id, "framework", id)),
      ),
      template_risk_ids: useCase.template_risk_ids.filter(
        (id) => !unticked.has(itemKey(useCase.project_id, "risk", id)),
      ),
    }))
    .filter((item) => item.framework_ids.length > 0 || item.template_risk_ids.length > 0);

  const handleApply = async () => {
    if (applyItems.isPending || selection.length === 0) return;
    setError(null);
    try {
      const applied = await applyItems.mutateAsync({ id: template.id, items: selection });
      setSent(selection);
      setResult(applied);
    } catch (err) {
      setError(getClientErrorReason(err) ?? t("The items could not be added."));
    }
  };

  const title = fill(t("Missing items: {name}"), { name: template.name });
  const description = t(
    "Use cases made from this template that lack some of its frameworks or risks. Ticked items are added.",
  );

  if (result) {
    return (
      <StandardModal
        isOpen
        onClose={onClose}
        title={title}
        description={description}
        onSubmit={onClose}
        submitButtonText={t("Close")}
        showCancelButton={false}
        fitContent
      >
        <Stack sx={{ gap: "12px" }}>
          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
            {plural(result.updated, "{n} use case updated", "{n} use cases updated")}
          </Typography>
          {result.skipped.length > 0 && (
            <Stack sx={{ gap: "8px" }} data-testid="apply-skipped-list">
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{t("Skipped")}</Typography>
              {result.skipped.map((skip) => (
                <Stack
                  key={skip.project_id}
                  direction="row"
                  sx={{ gap: "8px", justifyContent: "space-between" }}
                >
                  <Typography sx={{ fontSize: 13 }} data-vw-no-translate="true">
                    {skip.project_title ?? fill(t("Use case {id}"), { id: skip.project_id })}
                  </Typography>
                  <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
                    {skipReasonText(
                      t,
                      skip,
                      frameworkName,
                      sent.find((item) => item.project_id === skip.project_id)?.framework_ids,
                    )}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      </StandardModal>
    );
  }

  const nothingMissing = !isLoading && !isError && (missing ?? []).length === 0;

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={title}
      description={description}
      onSubmit={handleApply}
      submitButtonText={t("Add selected")}
      isSubmitting={applyItems.isPending}
      isSubmitDisabled={selection.length === 0}
      hideSubmitButton={isLoading || isError || nothingMissing}
      cancelButtonText={nothingMissing || isError ? t("Close") : t("Cancel")}
      fitContent
    >
      {isLoading ? (
        <Stack sx={{ alignItems: "center", py: "24px" }}>
          <CircularProgress size={20} />
        </Stack>
      ) : isError ? (
        <Typography sx={{ fontSize: 13, color: theme.palette.error.main }}>
          {t("The missing items could not be loaded.")}
        </Typography>
      ) : nothingMissing ? (
        <Typography sx={{ fontSize: 13 }}>
          {t("Every use case from this template has all its items.")}
        </Typography>
      ) : (
        <Stack sx={{ gap: "12px" }}>
          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
            {plural(
              missing?.length ?? 0,
              "{n} use case is missing items",
              "{n} use cases are missing items",
            )}
          </Typography>
          {error && (
            <Typography role="alert" sx={{ fontSize: 13, color: theme.palette.error.main }}>
              {error}
            </Typography>
          )}
          {(missing ?? []).map((useCase) => (
            <Stack
              key={useCase.project_id}
              data-testid={`missing-use-case-${useCase.project_id}`}
              // Titles, owners and risk names are the organization's own text.
              data-vw-no-translate="true"
              sx={{
                gap: "4px",
                p: "12px",
                border: `1px solid ${theme.palette.border.light}`,
                borderRadius: radiusPx.sm,
              }}
            >
              <Stack direction="row" sx={{ gap: "8px", alignItems: "baseline" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                  {useCase.project_title}
                </Typography>
                {useCase.owner_name && (
                  <Typography sx={{ fontSize: 12, color: theme.palette.text.secondary }}>
                    {useCase.owner_name}
                  </Typography>
                )}
              </Stack>
              {useCase.framework_ids.map((id) => {
                const key = itemKey(useCase.project_id, "framework", id);
                return (
                  <Checkbox
                    key={key}
                    id={`missing-${key}`}
                    label={frameworkName(id)}
                    size="small"
                    value={key}
                    isChecked={!unticked.has(key)}
                    onChange={() => toggle(key)}
                  />
                );
              })}
              {useCase.template_risk_ids.map((id) => {
                const key = itemKey(useCase.project_id, "risk", id);
                return (
                  <Checkbox
                    key={key}
                    id={`missing-${key}`}
                    label={riskName(id)}
                    size="small"
                    value={key}
                    isChecked={!unticked.has(key)}
                    onChange={() => toggle(key)}
                  />
                );
              })}
            </Stack>
          ))}
        </Stack>
      )}
    </StandardModal>
  );
}
