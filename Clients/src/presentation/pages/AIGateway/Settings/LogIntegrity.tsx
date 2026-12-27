/**
 * Log integrity card (AI Gateway → Settings → Guardrail settings).
 *
 * Shows what is sealed per log type and verifies the seals: the gateway
 * recomputes each sealed batch and the chain between batches. One verify call
 * stops after about 15 seconds with status "partial" and the next seal to
 * check, so this card calls again until the log type is done. Admins and
 * Auditors only: anyone else gets 403 and the card is not shown.
 *
 * When the deployment sets LOG_SEAL_ANCHOR_DATABASE_URL, every seal is also
 * copied to a second database and verification compares the two; "copy" says
 * whether that copy is off, working, writable by the gateway, or unreachable.
 *
 * "export" is the nightly locked copy in the customer's bucket (Helm
 * logExport), shown by LockedCopySection.
 */
import { useCallback, useEffect, useState } from "react";
import { Box, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { Copy } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StatusBadge from "../../../components/StatusBadge";
import CustomizableSkeleton from "../../../components/Skeletons";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { sectionTitleSx, useCardSx } from "../shared";
import MCPTable from "../MCPTable";
import LockedCopySection, { type LogExportStatus } from "./LockedCopySection";
import SiemExportSection, { type SiemStatus } from "./SiemExportSection";

export type LogType = "spend" | "guardrail" | "agent_control" | "raw_prompt";

export interface LogTypeStatus {
  log_type: LogType;
  seals: number;
  sealed_rows: number;
  sealed_through: string | null;
  last_sealed_at: string | null;
  latest_seal_hash: string | null;
  unsealed_rows: number;
  pruned_before: string | null;
  removed: { reason: string; count: number; last_removed_at: string | null }[];
  copied_seals: number;
  copied_through: string | null;
  copies_beyond: number;
}

export type CopyStatus = "off" | "ok" | "writable" | "unavailable";

export interface VerifyResult {
  log_type: LogType;
  status: "intact" | "compromised" | "empty" | "partial";
  next_seq?: number;
  rows_checked?: number;
  copy?: { status: CopyStatus; seals_compared: number };
  broken_seal?: {
    seq: number;
    reason: string;
    first_created_at: string | null;
    last_created_at: string | null;
  };
}

type VerifyState =
  | { state: "running"; rowsChecked: number }
  | {
      state: "done";
      result: VerifyResult;
      rowsChecked: number;
      sealsCompared: number;
      copyStatus: CopyStatus;
    }
  | { state: "error"; message: string };

// A verify run takes several calls; the card shows the worst copy status any
// of them reported.
const COPY_RANK: Record<CopyStatus, number> = { off: 0, ok: 1, writable: 2, unavailable: 3 };

// Guards against a gateway that keeps answering "partial" without moving on.
const MAX_VERIFY_CALLS = 200;

export default function LogIntegrity() {
  const { t } = useTranslation();
  const cardSx = useCardSx();
  const formatDate = useFormattedDate();
  const [status, setStatus] = useState<LogTypeStatus[] | null>(null);
  const [copy, setCopy] = useState<CopyStatus>("off");
  const [exportStatus, setExportStatus] = useState<LogExportStatus | null>(null);
  const [siemStatus, setSiemStatus] = useState<SiemStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [results, setResults] = useState<Partial<Record<LogType, VerifyState>>>({});
  const [copied, setCopied] = useState<LogType | null>(null);

  const labels: Record<LogType, string> = {
    spend: t("Spend logs (prompts and responses)"),
    guardrail: t("Guardrail logs"),
    agent_control: t("Agent Control logs"),
    raw_prompt: t("Original prompts (encrypted)"),
  };

  const load = useCallback(async () => {
    try {
      const res = await apiServices.get<{
        data: LogTypeStatus[];
        copy?: CopyStatus;
        export?: LogExportStatus;
        siem?: SiemStatus;
      }>("/ai-gateway/log-integrity");
      setStatus(Array.isArray(res.data?.data) ? res.data.data : []);
      setCopy(res.data?.copy ?? "off");
      setExportStatus(res.data?.export ?? null);
      setSiemStatus(res.data?.siem ?? null);
      setLoadError("");
    } catch (err: unknown) {
      const code = (err as { response?: { status?: number } })?.response?.status;
      if (code === 403) {
        setHidden(true);
        return;
      }
      setLoadError(getGatewayErrorText(err, t("Could not load log integrity")));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const verifyOne = async (logType: LogType) => {
    let fromSeq = 1;
    let rowsChecked = 0;
    let sealsCompared = 0;
    let copyStatus: CopyStatus = "off";
    setResults((r) => ({ ...r, [logType]: { state: "running", rowsChecked: 0 } }));
    try {
      for (let call = 0; call < MAX_VERIFY_CALLS; call += 1) {
        const res = await apiServices.post<{ data: VerifyResult }>(
          "/ai-gateway/log-integrity/verify",
          { log_type: logType, from_seq: fromSeq },
        );
        const result = res.data.data;
        rowsChecked += result.rows_checked ?? 0;
        sealsCompared += result.copy?.seals_compared ?? 0;
        const callCopy = result.copy?.status ?? "off";
        if (COPY_RANK[callCopy] > COPY_RANK[copyStatus]) copyStatus = callCopy;
        if (result.status !== "partial" || !result.next_seq) {
          setResults((r) => ({
            ...r,
            [logType]: { state: "done", result, rowsChecked, sealsCompared, copyStatus },
          }));
          return;
        }
        fromSeq = result.next_seq;
        setResults((r) => ({ ...r, [logType]: { state: "running", rowsChecked } }));
      }
      setResults((r) => ({
        ...r,
        [logType]: { state: "error", message: t("Verification did not finish. Try again.") },
      }));
    } catch (err) {
      setResults((r) => ({
        ...r,
        [logType]: { state: "error", message: getGatewayErrorText(err, t("Verification failed")) },
      }));
    }
  };

  const verifyAll = async () => {
    setVerifying(true);
    setResults({});
    for (const row of status ?? []) {
      await verifyOne(row.log_type);
    }
    setVerifying(false);
    load();
  };

  const copyHash = async (logType: LogType, hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(logType);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard can be unavailable (http, permissions); the full hash is
      // still in the tooltip.
    }
  };

  if (hidden) return null;

  const lineSx = { fontSize: 13 };
  const subtleSx = { fontSize: 13, color: palette.text.tertiary };

  const renderResult = (row: LogTypeStatus) => {
    const v = results[row.log_type];
    if (!v) return <Typography sx={subtleSx}>{t("Not verified")}</Typography>;
    if (v.state === "running") {
      return (
        <Typography sx={subtleSx}>
          {fill(t("Checking… {count} rows"), { count: v.rowsChecked.toLocaleString() })}
        </Typography>
      );
    }
    if (v.state === "error") {
      return (
        <Typography sx={{ ...lineSx, color: palette.status.error.text }}>{v.message}</Typography>
      );
    }
    const { result } = v;
    if (result.status === "compromised" && result.broken_seal) {
      const b = result.broken_seal;
      const range = {
        from: formatDate(b.first_created_at, { includeTime: true }),
        to: formatDate(b.last_created_at, { includeTime: true }),
      };
      const message =
        b.reason === "seals_missing"
          ? t("Sealed logs were deleted: seals kept in the second database are missing here.")
          : b.reason === "copy_mismatch"
            ? fill(
                t("Logs from {from} to {to} were rewritten: their seal differs from its copy."),
                range,
              )
            : fill(t("Logs from {from} to {to} no longer match their seal."), range);
      return (
        <Stack gap="4px">
          <StatusBadge label={t("Changed")} variant="error" size="small" uppercase={false} />
          <Typography sx={{ ...lineSx, color: palette.status.error.text }}>{message}</Typography>
        </Stack>
      );
    }
    if (result.status === "empty") {
      return <Typography sx={subtleSx}>{t("Nothing sealed yet")}</Typography>;
    }
    return (
      <Stack gap="4px">
        <StatusBadge label={t("Intact")} variant="success" size="small" uppercase={false} />
        <Typography sx={subtleSx}>
          {fill(t("{count} rows checked"), { count: v.rowsChecked.toLocaleString() })}
        </Typography>
        {v.copyStatus === "ok" && v.sealsCompared > 0 && (
          <Typography sx={subtleSx}>{t("Matches the copy in the second database")}</Typography>
        )}
        {v.copyStatus === "writable" && (
          <Typography sx={{ ...lineSx, color: palette.status.warning.text }}>
            {t("Compared with a copy the gateway could change.")}
          </Typography>
        )}
        {v.copyStatus === "unavailable" && (
          <Typography sx={{ ...lineSx, color: palette.status.warning.text }}>
            {t("Not compared with the copy: the second database could not be reached.")}
          </Typography>
        )}
      </Stack>
    );
  };

  const copyNotes: Record<CopyStatus, { text: string; color: string }> = {
    off: {
      text: t(
        "Seals are kept only in this database, so someone who can change it could rewrite logs and seals together. Set LOG_SEAL_ANCHOR_DATABASE_URL to keep a copy in a second database.",
      ),
      color: palette.text.tertiary,
    },
    ok: { text: t("Seals are copied to a second database."), color: palette.text.tertiary },
    writable: {
      text: t(
        "Seals are copied to a second database, but the gateway's role there can change them. Give it insert and read rights only.",
      ),
      color: palette.status.warning.text,
    },
    unavailable: {
      text: t("The second database that keeps copies of the seals cannot be reached."),
      color: palette.status.error.text,
    },
  };

  const columns = [
    { label: t("Logs"), width: 220 },
    { label: t("Sealed"), width: 240 },
    { label: t("Latest seal"), width: 160 },
    { label: t("Verification"), width: 220 },
  ];

  return (
    <Box sx={cardSx}>
      <Stack gap="12px">
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap="16px">
          <Box>
            <Typography sx={sectionTitleSx}>{t("Log integrity")}</Typography>
            <Typography sx={{ ...subtleSx, mt: "4px" }}>
              {t(
                "Logs are sealed in hash-chained batches once they settle. Verify to check that no sealed log was changed or deleted outside retention.",
              )}
            </Typography>
            <Typography sx={{ fontSize: 13, color: copyNotes[copy].color, mt: "4px" }}>
              {copyNotes[copy].text}
            </Typography>
          </Box>
          <CustomizableButton
            text={verifying ? t("Verifying…") : t("Verify logs")}
            variant="outlined"
            onClick={verifyAll}
            isDisabled={verifying || !status || status.length === 0}
            testId="verify-log-integrity"
          />
        </Stack>

        {loadError && (
          <Typography sx={{ ...lineSx, color: palette.status.error.text }}>{loadError}</Typography>
        )}

        {!status && !loadError ? (
          <CustomizableSkeleton variant="rectangular" height={120} />
        ) : (
          status && (
            <MCPTable
              id="log-integrity"
              columns={columns}
              rows={status}
              rowKey={(row) => row.log_type}
              renderRow={(row) => [
                <Typography sx={lineSx}>{labels[row.log_type] ?? row.log_type}</Typography>,
                <Stack gap="2px">
                  <Typography sx={lineSx}>
                    {row.sealed_through
                      ? fill(t("Through {date}"), {
                          date: formatDate(row.sealed_through, { includeTime: true }),
                        })
                      : t("Nothing sealed yet")}
                  </Typography>
                  <Typography sx={subtleSx}>
                    {fill(t("{sealed} rows sealed, {waiting} waiting"), {
                      sealed: row.sealed_rows.toLocaleString(),
                      waiting: row.unsealed_rows.toLocaleString(),
                    })}
                  </Typography>
                  {copy !== "off" && row.copied_through && (
                    <Typography sx={subtleSx}>
                      {fill(t("Copied through {date}"), {
                        date: formatDate(row.copied_through, { includeTime: true }),
                      })}
                    </Typography>
                  )}
                  {copy !== "off" && row.copies_beyond > 0 && (
                    <Typography sx={{ ...lineSx, color: palette.status.error.text }}>
                      {fill(t("{count} seals in the second database are missing here"), {
                        count: row.copies_beyond.toLocaleString(),
                      })}
                    </Typography>
                  )}
                  {row.pruned_before && (
                    <Typography sx={subtleSx}>
                      {fill(t("Removed by retention before {date}"), {
                        date: formatDate(row.pruned_before),
                      })}
                    </Typography>
                  )}
                  {row.removed.map((r) => (
                    <Typography key={r.reason} sx={subtleSx}>
                      {fill(
                        r.reason === "demo_data"
                          ? t("{count} rows removed with the demo data")
                          : t("{count} rows removed ({reason})"),
                        { count: r.count.toLocaleString(), reason: r.reason },
                      )}
                    </Typography>
                  ))}
                </Stack>,
                row.latest_seal_hash ? (
                  <Stack direction="row" alignItems="center" gap="4px">
                    <Tooltip title={row.latest_seal_hash}>
                      <Typography sx={lineSx}>{row.latest_seal_hash.slice(0, 12)}…</Typography>
                    </Tooltip>
                    <Tooltip title={copied === row.log_type ? t("Copied") : t("Copy seal hash")}>
                      <IconButton
                        size="small"
                        aria-label={t("Copy seal hash")}
                        onClick={() => copyHash(row.log_type, row.latest_seal_hash as string)}
                      >
                        <Copy size={14} strokeWidth={1.5} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                ) : (
                  <Typography sx={subtleSx}>—</Typography>
                ),
                renderResult(row),
              ]}
            />
          )
        )}

        {exportStatus && <LockedCopySection status={exportStatus} labels={labels} />}

        <SiemExportSection status={siemStatus} />
      </Stack>
    </Box>
  );
}
