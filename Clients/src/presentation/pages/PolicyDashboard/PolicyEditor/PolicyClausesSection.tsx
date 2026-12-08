import { useMemo, useState } from "react";
import { Link as RouterLink } from "react-router";
import {
  Box,
  IconButton,
  Link,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import GroupedSelect from "../../../components/Inputs/Select/GroupedSelect";
import Alert from "../../../components/Alert";
import StatusBadge from "../../../components/StatusBadge";
import singleTheme from "../../../themes/v1SingleTheme";
import { radiusPx } from "../../../themes/palette";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useDeletePolicyClause,
  usePolicyClauseLinkOptions,
  usePolicyClauses,
  useSavePolicyClause,
} from "../../../../application/hooks/usePolicyClauses";
import { getApiErrorReason } from "../../../../application/utils/apiErrorReason";
import {
  carriedOutParts,
  CLAUSE_LINK_GROUP_LABELS,
  CLAUSE_LINK_KIND_LABELS,
  clauseTargetRoute,
  lastThirtyDaysText,
  WRITTEN_ONLY_TEXT,
} from "../../../../application/utils/policyClauseText";
import { fill } from "../../../../i18n/fill";
import type { PolicyClause, PolicyClauseLinkType } from "../../../../domain/interfaces/i.policy";

/** Server limit for a clause. */
export const MAX_CLAUSE_LENGTH = 1000;

const NO_LINK = "none";

export interface PolicyClausesSectionProps {
  policyId: number;
  /** The user may edit policies (policy.edit). */
  canEdit: boolean;
  /** The policy has a pending approval request: clauses are read-only. */
  locked: boolean;
}

const textSx = { fontSize: "13px", color: "text.secondary" } as const;

/** The server's reason for a failed write: a field error, the lock, or a generic line. */
function writeError(error: unknown, fallback: string): { field?: string; message: string } {
  const body = (error as { response?: { data?: unknown } } | null)?.response?.data as
    { errors?: Array<{ field?: string; message?: string }> } | undefined;
  const fieldError = body?.errors?.[0];
  if (fieldError?.message) return { field: fieldError.field, message: fieldError.message };
  return { message: getApiErrorReason(error) || fallback };
}

const linkValue = (type: PolicyClauseLinkType | null, id: number | null) =>
  type && id != null ? `${type}:${id}` : NO_LINK;

/**
 * The policy's clauses: each rule the policy states and what in VerifyWise
 * carries it out, read live from the linked item.
 */
export function PolicyClausesSection({ policyId, canEdit, locked }: PolicyClausesSectionProps) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = usePolicyClauses(policyId);
  const saveMutation = useSavePolicyClause();
  const deleteMutation = useDeletePolicyClause();

  const [editing, setEditing] = useState<PolicyClause | "new" | null>(null);
  const [text, setText] = useState("");
  const [link, setLink] = useState<string>(NO_LINK);
  const [textError, setTextError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PolicyClause | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const {
    data: optionGroups,
    isLoading: optionsLoading,
    isError: optionsFailed,
  } = usePolicyClauseLinkOptions(editing !== null);

  const genericError = t("Something went wrong, please try again");
  const canChange = canEdit && !locked;

  const groups = useMemo(() => {
    const linked = (optionGroups ?? [])
      .filter((g) => g.available && g.options.length > 0)
      .map((g) => ({
        label: t(CLAUSE_LINK_GROUP_LABELS[g.type]),
        items: g.options.map((o) => ({ value: `${g.type}:${o.id}`, label: o.name })),
      }));
    const result = [
      { label: t("No link"), items: [{ value: NO_LINK, label: t("Not linked") }] },
      ...linked,
    ];
    // The clause's stored link when the options do not include it (the
    // options failed to load, its kind cannot be read, or it is beyond the
    // options limit): offered as its own entry so the picker shows it.
    const clause = editing !== null && editing !== "new" ? editing : null;
    const current = clause ? linkValue(clause.link_type, clause.link_id) : NO_LINK;
    if (clause?.link_type && current !== NO_LINK && clause.status.reason !== "missing") {
      const offered = linked.some((g) => g.items.some((i) => i.value === current));
      if (!offered) {
        const kind = t(CLAUSE_LINK_KIND_LABELS[clause.link_type]);
        result.push({
          label: t("Current link"),
          items: [
            {
              value: current,
              label: clause.status.target
                ? `${kind}: ${clause.status.target.name}`
                : fill(t("{kind} that cannot be read right now"), { kind }),
            },
          ],
        });
      }
    }
    return result;
  }, [optionGroups, editing, t]);

  const openDialog = (clause: PolicyClause | "new") => {
    saveMutation.reset();
    setEditing(clause);
    setText(clause === "new" ? "" : clause.text);
    // The stored link is kept unless the user changes the picker, also when
    // its item cannot be read right now. Only a link whose item was deleted
    // starts as "Not linked".
    setLink(
      clause === "new" || clause.status.reason === "missing"
        ? NO_LINK
        : linkValue(clause.link_type, clause.link_id),
    );
    setTextError(undefined);
    setFormError(null);
  };

  const closeDialog = () => {
    if (!saveMutation.isPending) setEditing(null);
  };

  const validateText = (value: string): string | undefined => {
    const trimmed = value.trim();
    if (!trimmed) return t("Clause is required");
    if (trimmed.length > MAX_CLAUSE_LENGTH) return t("Clause must be 1000 characters or fewer");
    return undefined;
  };

  const handleSave = () => {
    if (editing === null) return;
    const error = validateText(text);
    setTextError(error);
    if (error) return;
    const [type, id] = link === NO_LINK ? [null, null] : link.split(":");
    saveMutation.mutate(
      {
        policyId,
        clauseId: editing === "new" ? undefined : editing.id,
        input: {
          text: text.trim(),
          link_type: (type as PolicyClauseLinkType | null) ?? null,
          link_id: id == null ? null : Number(id),
        },
      },
      {
        onSuccess: () => setEditing(null),
        onError: (err) => {
          const reason = writeError(err, genericError);
          if (reason.field === "text") setTextError(reason.message);
          else setFormError(reason.message);
        },
      },
    );
  };

  const handleDelete = () => {
    if (!deleting) return;
    setDeleteError(null);
    deleteMutation.mutate(
      { policyId, clauseId: deleting.id },
      {
        onSuccess: () => setDeleting(null),
        onError: (err) => {
          setDeleting(null);
          setDeleteError(writeError(err, genericError).message);
        },
      },
    );
  };

  const renderCarriedOutBy = (clause: PolicyClause) => {
    const parts = carriedOutParts(clause.status, t);
    if (!parts || !clause.status.target) {
      return (
        <Box component="span" data-testid="policy-clause-written-only">
          <StatusBadge label={t(WRITTEN_ONLY_TEXT)} variant="warning" uppercase={false} />
        </Box>
      );
    }
    return (
      <Typography component="span" sx={{ fontSize: "13px", color: "text.primary" }}>
        {parts.before}
        <Link
          component={RouterLink}
          to={clauseTargetRoute(clause.status.target)}
          underline="hover"
          sx={{ color: "brand.primary", fontSize: "13px" }}
        >
          {parts.name}
        </Link>
        {parts.after}
      </Typography>
    );
  };

  const clauses = data?.clauses ?? [];
  const cellSx = { ...singleTheme.tableStyles.primary.body.cell, fontSize: "13px" };
  const headSx = singleTheme.tableStyles.primary.header.cell;

  return (
    <Box
      data-testid="policy-clauses-section"
      sx={{
        border: "1px solid",
        borderColor: "border.light",
        borderRadius: radiusPx.sm,
        p: "12px 16px",
        mb: "8px",
        flexShrink: 0,
      }}
    >
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap="8px">
        <Stack direction="row" alignItems="baseline" gap="8px">
          <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "text.primary" }}>
            {t("Clauses")}
          </Typography>
          {data && data.total > 0 && (
            <Typography sx={textSx} data-testid="policy-clauses-count">
              {fill(t("{linked} of {total} clauses linked to a rule"), {
                linked: data.linked,
                total: data.total,
              })}
            </Typography>
          )}
        </Stack>
        {canEdit && (
          <CustomizableButton
            variant="outlined"
            text={t("Add clause")}
            startIcon={<Plus size={14} strokeWidth={1.5} />}
            isDisabled={locked || isLoading || isError}
            onClick={() => openDialog("new")}
            testId="policy-clause-add"
          />
        )}
      </Stack>

      <Stack gap="8px" sx={{ mt: "8px" }}>
        {canEdit && locked && (
          <Typography sx={textSx} data-testid="policy-clauses-locked">
            {t("Waiting for approval. Withdraw the request to edit the clauses.")}
          </Typography>
        )}

        {isLoading && <Skeleton variant="rectangular" height={34} />}

        {isError && <Typography sx={textSx}>{t("Could not load the clauses.")}</Typography>}

        {data && clauses.length === 0 && (
          <Typography sx={textSx} data-testid="policy-clauses-empty">
            {t(
              "List the rules in this policy, then link each one to what carries it out in VerifyWise.",
            )}
          </Typography>
        )}

        {clauses.length > 0 && (
          <>
            <Table size="small" sx={{ border: "1px solid", borderColor: "border.light" }}>
              <TableHead>
                <TableRow sx={singleTheme.tableStyles.primary.header.row}>
                  <TableCell sx={headSx}>{t("Clause")}</TableCell>
                  <TableCell sx={headSx}>{t("Carried out by")}</TableCell>
                  <TableCell sx={headSx}>{t("Last 30 days")}</TableCell>
                  {canChange && <TableCell sx={{ ...headSx, width: "80px" }} />}
                </TableRow>
              </TableHead>
              <TableBody>
                {clauses.map((clause) => (
                  <TableRow key={clause.id} data-testid={`policy-clause-row-${clause.id}`}>
                    <TableCell sx={{ ...cellSx, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {clause.text}
                    </TableCell>
                    <TableCell sx={cellSx} data-testid={`policy-clause-carried-out-${clause.id}`}>
                      {renderCarriedOutBy(clause)}
                    </TableCell>
                    <TableCell sx={cellSx} data-testid={`policy-clause-activity-${clause.id}`}>
                      {lastThirtyDaysText(clause.status, t, fill)}
                    </TableCell>
                    {canChange && (
                      <TableCell sx={{ ...cellSx, whiteSpace: "nowrap" }}>
                        <Tooltip title={t("Edit clause")} arrow>
                          <IconButton
                            size="small"
                            aria-label={t("Edit clause")}
                            onClick={() => openDialog(clause)}
                            data-testid={`policy-clause-edit-${clause.id}`}
                          >
                            <Pencil size={14} strokeWidth={1.5} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={t("Delete clause")} arrow>
                          <IconButton
                            size="small"
                            aria-label={t("Delete clause")}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleting(clause);
                            }}
                            data-testid={`policy-clause-delete-${clause.id}`}
                          >
                            <Trash2 size={14} strokeWidth={1.5} />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Typography sx={textSx}>
              {t(
                "Written only means the clause is in the policy, but nothing in VerifyWise is linked to it yet.",
              )}
            </Typography>
          </>
        )}

        {deleteError && <Alert variant="error" body={deleteError} inline />}
      </Stack>

      <StandardModal
        isOpen={editing !== null}
        onClose={closeDialog}
        title={editing === "new" ? t("Add clause") : t("Edit clause")}
        description={t("Type or paste one rule from the policy.")}
        onSubmit={handleSave}
        submitButtonText={t("Save")}
        isSubmitting={saveMutation.isPending}
        maxWidth="560px"
        fitContent
      >
        <Stack gap="16px">
          <Field
            id="policy-clause-text"
            label={t("Clause")}
            isRequired
            multiline
            rows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (textError) setTextError(undefined);
            }}
            error={textError}
          />
          <GroupedSelect
            id="policy-clause-link"
            label={t("Linked to")}
            value={link}
            onChange={(value) => setLink(String(value))}
            groups={groups}
            loading={optionsLoading}
            loadingText={t("Loading...")}
            placeholder={t("Not linked")}
          />
          {optionsFailed && (
            <Typography sx={textSx} role="alert" data-testid="policy-clause-options-error">
              {t("Could not load the items to link.")}
            </Typography>
          )}
          {formError && <Alert variant="error" body={formError} inline />}
        </Stack>
      </StandardModal>

      <StandardModal
        isOpen={deleting !== null}
        onClose={() => !deleteMutation.isPending && setDeleting(null)}
        title={t("Delete this clause?")}
        description={t("The clause is removed from the policy. This cannot be undone.")}
        onSubmit={handleDelete}
        submitButtonText={t("Delete")}
        isSubmitting={deleteMutation.isPending}
        maxWidth="480px"
        fitContent
      />
    </Box>
  );
}
