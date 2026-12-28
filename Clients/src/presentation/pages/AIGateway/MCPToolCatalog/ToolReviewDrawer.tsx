import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Divider, Drawer, IconButton, Stack, Typography } from "@mui/material";
import { X } from "lucide-react";
import Chip from "../../../components/Chip";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill, pluralKey } from "../../../../i18n/fill";
import palette, { radiusPx } from "../../../themes/palette";
import type { ChipVariant } from "../../../types/interfaces/i.chip";
import { KEY_DISPLAY_BG } from "../shared";
import ReviewStateChip from "./ReviewStateChip";
import {
  asText,
  compareDefinitions,
  hasContentBeyondParams,
  isJsonObject,
  paramChanges,
  schemaChangedElsewhere,
  type FieldComparison,
  type FieldStatus,
} from "./definitionDiff";
import { showHidden } from "../showHidden";
import { RISK_LEVEL_ITEMS, staleToolNames, type MCPTool } from "./toolReview";

type Decision = "approve" | "reject";
type Translate = (key: string) => string;

interface ToolReviewDrawerProps {
  /** The tool as it was listed when the Admin opened it; null when closed. */
  tool: MCPTool | null;
  onClose: () => void;
  onDecided: (decision: Decision) => void;
  /** The server offers another definition than the one shown here. */
  onStale: (toolNames: string[]) => void;
}

const FIELD_LABELS = (t: Translate): Record<FieldComparison["field"], string> => ({
  name: t("Name"),
  title: t("Title"),
  description: t("Description"),
  inputSchema: t("Parameters"),
  outputSchema: t("Output"),
  annotations: t("Annotations"),
});

const statusChip = (
  t: Translate,
  status: FieldStatus,
): { label: string; variant: ChipVariant } | null => {
  switch (status) {
    case "changed":
      return { label: t("Changed"), variant: "warning" };
    case "added":
      return { label: t("Added"), variant: "info" };
    case "removed":
      return { label: t("Removed"), variant: "error" };
    case "unrecorded":
      return { label: t("Not recorded before"), variant: "default" };
    default:
      return null;
  }
};

/** Parameter changes shown one by one; the raw schema always has them all. */
const MAX_LISTED_PARAMS = 200;

// Fixed, so the height of a text box gives its number of lines.
const LINE_HEIGHT = 20;
const TEXT_PADDING_Y = 8;

const noteSx = { fontSize: 13, color: palette.text.tertiary };

/** Something the Admin has to read the raw text for. */
function WarningNote({ children }: { children: string }) {
  return (
    <Typography
      sx={{
        fontSize: 13,
        p: "8px 12px",
        color: palette.status.warning.text,
        backgroundColor: palette.status.warning.bg,
        border: `1px solid ${palette.status.warning.border}`,
        borderRadius: radiusPx.sm,
      }}
    >
      {children}
    </Typography>
  );
}

/**
 * Text from the MCP server: a plain text node, hidden characters as codes. The
 * page translator must not touch it, or the Admin would review another text.
 */
function DefinitionText({ value, label, code }: { value: unknown; label: string; code?: boolean }) {
  const { t } = useTranslation();
  const text = useMemo(() => showHidden(asText(value)), [value]);
  const box = useRef<HTMLDivElement>(null);
  // Lines as shown, wrapped ones included; 0 when the box shows them all.
  // Padding with blank lines must not push text out of sight unnoticed.
  const [hiddenLines, setHiddenLines] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => {
      const { scrollHeight, clientHeight } = element;
      setHiddenLines(
        scrollHeight > clientHeight
          ? Math.round((scrollHeight - 2 * TEXT_PADDING_Y) / LINE_HEIGHT)
          : 0,
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return (
    <>
      <Box
        ref={box}
        role="group"
        aria-label={label}
        tabIndex={0}
        data-vw-no-translate="true"
        sx={{
          fontSize: 13,
          ...(code && { fontFamily: "monospace", fontSize: 12 }),
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          overflow: "auto",
          maxHeight: "240px",
          minHeight: "34px",
          lineHeight: `${LINE_HEIGHT}px`,
          p: `${TEXT_PADDING_Y}px 12px`,
          backgroundColor: KEY_DISPLAY_BG,
          border: `1px solid ${palette.border.light}`,
          borderRadius: radiusPx.sm,
        }}
      >
        {text}
      </Box>
      {hiddenLines > 0 && (
        <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "4px" }}>
          {fill(t("{count} lines, scroll to read all"), { count: hiddenLines })}
        </Typography>
      )}
    </>
  );
}

interface SidesProps {
  label: string;
  before: unknown;
  after: unknown;
  /** One column: there is no approved definition to compare with. */
  single: boolean;
  code?: boolean;
}

/** Approved and offered next to each other, or only offered. */
function Sides({ label, before, after, single, code }: SidesProps) {
  const { t } = useTranslation();
  const sides = [
    ...(single ? [] : [{ heading: t("Approved"), value: before }]),
    { heading: t("Offered"), value: after },
  ];
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: single ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))",
        gap: "12px",
      }}
    >
      {sides.map(({ heading, value }) => (
        <Box key={heading}>
          {!single && (
            <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mb: "4px" }}>
              {heading}
            </Typography>
          )}
          {asText(value) === "" ? (
            <Typography sx={{ ...noteSx, py: "8px" }}>{t("Empty")}</Typography>
          ) : (
            <DefinitionText value={value} label={`${label}, ${heading}`} code={code} />
          )}
        </Box>
      ))}
    </Box>
  );
}

/** The input schema: its parameter changes, then the raw schema on request. */
function Parameters({
  label,
  before,
  after,
  single,
  openRaw,
}: Omit<SidesProps, "code"> & { openRaw: boolean }) {
  const { t, lang } = useTranslation();
  const changes = useMemo(() => paramChanges(before, after), [before, after]);
  // With no approved schema every parameter is listed, but nothing else would be
  // compared, so other content has to be read in the raw schema.
  const oneSided = single || before === null || before === undefined;
  const unlistedContent = oneSided && hasContentBeyondParams(after);
  const elsewhere = useMemo(
    () => !oneSided && schemaChangedElsewhere(before, after),
    [oneSided, before, after],
  );
  const unlisted = changes.length - MAX_LISTED_PARAMS;
  const [showRaw, setShowRaw] = useState(openRaw || unlistedContent || elsewhere || unlisted > 0);

  return (
    <Stack gap="12px">
      {changes.slice(0, MAX_LISTED_PARAMS).map(({ name, kind, before: old, after: offered }) => {
        const chip = statusChip(t, kind);
        const shownName = showHidden(name);
        return (
          <Box key={name}>
            <Stack direction="row" alignItems="center" gap="8px" sx={{ mb: "4px" }}>
              <Typography
                data-vw-no-translate="true"
                sx={{ fontSize: 13, fontFamily: "monospace", overflowWrap: "anywhere" }}
              >
                {shownName}
              </Typography>
              {chip && <Chip label={chip.label} variant={chip.variant} uppercase={false} />}
            </Stack>
            <Sides label={shownName} before={old} after={offered} single={single} code />
          </Box>
        );
      })}
      {unlisted > 0 && (
        <WarningNote>
          {fill(
            t(
              pluralKey(
                lang,
                unlisted,
                "and {count} more parameter, see the raw text",
                "and {count} more parameters, see the raw text",
              ),
            ),
            { count: unlisted },
          )}
        </WarningNote>
      )}
      {unlistedContent && (
        <WarningNote>
          {t("This schema has content outside the parameter list. Read the raw schema below.")}
        </WarningNote>
      )}
      {elsewhere && (
        <WarningNote>{t("The schema changed outside the list of parameters")}</WarningNote>
      )}
      <Box>
        <CustomizableButton
          variant="text"
          size="small"
          text={showRaw ? t("Hide raw schema") : t("Show raw schema")}
          onClick={() => setShowRaw((shown) => !shown)}
          testId="toggle-raw-schema"
        />
      </Box>
      {showRaw && <Sides label={label} before={before} after={after} single={single} code />}
    </Stack>
  );
}

function ReviewContent({
  tool,
  onClose,
  onDecided,
  onStale,
  submitting,
  setSubmitting,
}: ToolReviewDrawerProps & {
  tool: MCPTool;
  submitting: Decision | null;
  setSubmitting: (decision: Decision | null) => void;
}) {
  const { t } = useTranslation();
  const [riskLevel, setRiskLevel] = useState<string>(tool.risk_level || "low");
  const [requiresApproval, setRequiresApproval] = useState(!!tool.requires_approval);
  const [error, setError] = useState<{ title: string; reason: string } | null>(null);

  const approved = isJsonObject(tool.approved_definition) ? tool.approved_definition : null;
  const offered = isJsonObject(tool.offered_definition) ? tool.offered_definition : null;
  // Never approved, so nothing to compare with and no risk level set by a person yet.
  const neverApproved = approved === null;
  const isRejected = tool.review_state === "rejected";
  const canDecide = !!tool.offered_hash && offered !== null && submitting === null;

  const fields = useMemo(
    () => (offered ? compareDefinitions(approved ?? {}, offered) : []),
    [approved, offered],
  );
  const labels = FIELD_LABELS(t);
  // The gateway compares hashes of the exact text, so it can tell 1 from 1.0 or
  // two very large numbers apart. Parsed here, they are the same value.
  const invisibleChange =
    approved !== null &&
    offered !== null &&
    (tool.review_state === "changed" || isRejected) &&
    fields.every(({ status }) => status === "same" || status === "unrecorded");
  const toolName = showHidden(tool.tool_name);

  const decide = async (decision: Decision) => {
    setSubmitting(decision);
    setError(null);
    try {
      await apiServices.post(`/ai-gateway/mcp/tools/${tool.id}/${decision}-definition`, {
        offered_hash: tool.offered_hash,
        ...(decision === "approve" &&
          neverApproved && { risk_level: riskLevel, requires_approval: requiresApproval }),
      });
      onDecided(decision);
    } catch (err) {
      const stale = staleToolNames(err);
      if (stale) {
        onStale(stale);
        return;
      }
      setError({
        title: fill(
          decision === "approve" ? t("Could not approve {tool}") : t("Could not reject {tool}"),
          { tool: toolName },
        ),
        reason: getGatewayErrorText(err, ""),
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="flex-start"
        gap="8px"
        sx={{ p: "20px 16px 16px" }}
      >
        <Stack gap="6px" sx={{ minWidth: 0 }}>
          <Stack direction="row" alignItems="center" gap="8px" flexWrap="wrap">
            <Typography
              data-vw-no-translate="true"
              sx={{ fontSize: 16, fontWeight: 600, overflowWrap: "anywhere" }}
            >
              {toolName}
            </Typography>
            <ReviewStateChip tool={tool} />
          </Stack>
          {tool.server_name && (
            <Typography data-vw-no-translate="true" sx={noteSx}>
              {tool.server_name}
            </Typography>
          )}
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={submitting !== null}
          aria-label={t("Close")}
          sx={{ flexShrink: 0 }}
        >
          <X size={16} />
        </IconButton>
      </Stack>
      <Divider />

      <Stack gap="20px" sx={{ flex: 1, minHeight: 0, overflow: "auto", p: "16px" }}>
        {isRejected && (
          <Typography sx={{ fontSize: 13 }}>{t("This definition was rejected")}</Typography>
        )}
        {tool.review_state === "changed" && tool.available && (
          <Typography sx={{ fontSize: 13 }}>
            {t("Agents still get the approved version")}
          </Typography>
        )}
        {!offered && (
          <Typography sx={{ fontSize: 13 }}>
            {t("The offered definition is not available. Reload the page.")}
          </Typography>
        )}

        {invisibleChange && (
          <WarningNote>
            {t(
              "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.",
            )}
          </WarningNote>
        )}

        {fields.map(({ field, status, before, after }) => {
          const chip = neverApproved ? null : statusChip(t, status);
          const sides = { label: labels[field], before, after, single: neverApproved };
          return (
            <Box key={field} data-testid={`field-${field}`}>
              <Stack direction="row" alignItems="center" gap="8px" sx={{ mb: "8px" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{labels[field]}</Typography>
                {chip && <Chip label={chip.label} variant={chip.variant} uppercase={false} />}
              </Stack>
              {field === "inputSchema" ? (
                <Parameters {...sides} openRaw={invisibleChange} />
              ) : (
                <Sides {...sides} code={typeof after === "object" && after !== null} />
              )}
            </Box>
          );
        })}

        {neverApproved && offered && (
          <>
            <Divider />
            <Box sx={{ maxWidth: "320px" }}>
              <Select
                id="review-risk-level"
                label={t("Risk level")}
                placeholder={t("Select risk level")}
                value={riskLevel}
                items={RISK_LEVEL_ITEMS}
                onChange={(e) => setRiskLevel(e.target.value as string)}
                getOptionValue={(item) => item._id}
              />
            </Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography sx={{ fontSize: 13 }}>{t("Requires approval")}</Typography>
                <Typography sx={noteSx}>
                  {t("When enabled, tool invocations must be approved before execution.")}
                </Typography>
              </Box>
              <Toggle
                ariaLabel={t("Requires approval")}
                checked={requiresApproval}
                onChange={() => setRequiresApproval((value) => !value)}
              />
            </Stack>
          </>
        )}
      </Stack>

      <Divider />
      <Stack
        direction="row"
        justifyContent="flex-end"
        alignItems="center"
        gap="8px"
        sx={{ p: "12px 16px" }}
      >
        {error && (
          <Box role="alert" data-vw-no-translate="true" sx={{ mr: "auto", minWidth: 0 }}>
            <Typography
              sx={{ fontSize: 13, color: palette.status.error.text, overflowWrap: "anywhere" }}
            >
              {error.title}
            </Typography>
            {error.reason && (
              <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
                {error.reason}
              </Typography>
            )}
          </Box>
        )}
        {!isRejected && (
          <CustomizableButton
            variant="outlined"
            text={t("Reject")}
            onClick={() => decide("reject")}
            isDisabled={!canDecide}
            loading={submitting === "reject"}
            testId="reject-definition"
          />
        )}
        <CustomizableButton
          text={isRejected ? t("Approve anyway") : t("Approve")}
          onClick={() => decide("approve")}
          isDisabled={!canDecide}
          loading={submitting === "approve"}
          testId="approve-definition"
        />
      </Stack>
    </>
  );
}

/** An Admin's review of the definition an MCP server offers for a tool. */
export default function ToolReviewDrawer({ tool, onClose, ...handlers }: ToolReviewDrawerProps) {
  // Held here because the drawer must stay open until the answer is in.
  const [submitting, setSubmitting] = useState<Decision | null>(null);
  return (
    <Drawer
      anchor="right"
      open={tool !== null}
      onClose={submitting ? undefined : onClose}
      data-testid="tool-review-drawer"
      sx={{ "& .MuiDrawer-paper": { width: 880, maxWidth: "100vw", overflow: "hidden" } }}
    >
      {tool && (
        <ReviewContent
          key={`${tool.id}-${tool.offered_hash}`}
          tool={tool}
          onClose={onClose}
          submitting={submitting}
          setSubmitting={setSubmitting}
          {...handlers}
        />
      )}
    </Drawer>
  );
}
