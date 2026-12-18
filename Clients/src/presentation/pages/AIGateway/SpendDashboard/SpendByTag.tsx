/**
 * Spend by tag (AI Gateway dashboard): cost, requests and tokens grouped by
 * the value of one tag, for the dashboard's period. The tag names offered are
 * the ones Admins set on virtual keys; the card is hidden when no key has one.
 */
import { useEffect, useMemo, useState } from "react";
import { Box, Stack, Typography, Tooltip as MuiTooltip } from "@mui/material";
import { Info } from "lucide-react";
import Select from "../../../components/Inputs/Select";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import palette, { radiusPx } from "../../../themes/palette";
import { sectionTitleSx, useCardSx } from "../shared";

interface TagSpendRow {
  tag_value: string;
  total_cost: number | string;
  total_requests: number | string;
  total_tokens: number | string;
}

export default function SpendByTag({ period, hidden }: { period: string; hidden?: boolean }) {
  const { t } = useTranslation();
  const cardSx = useCardSx();
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [tag, setTag] = useState("");
  const [rows, setRows] = useState<TagSpendRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiServices
      .get<{ data?: { name: string; value: string }[] }>("/ai-gateway/spend-limits/key-tags")
      .then((res) => {
        if (cancelled) return;
        const names = [...new Set((res?.data?.data || []).map((row) => row.name))].sort();
        setTagNames(names);
        setTag((current) => current || names[0] || "");
      })
      .catch(() => {
        if (!cancelled) setTagNames([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!tag) return;
    // Ignore a response that a newer tag or period choice replaced.
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    apiServices
      .get<{ data?: TagSpendRow[] }>(
        `/ai-gateway/spend/by-tag?tag=${encodeURIComponent(tag)}&period=${encodeURIComponent(period)}`,
      )
      .then((res) => {
        if (!cancelled) setRows(res?.data?.data || []);
      })
      .catch(() => {
        if (cancelled) return;
        setRows([]);
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tag, period]);

  const tagItems = useMemo(
    () => tagNames.map((name) => ({ _id: name, name, noTranslate: true })),
    [tagNames],
  );

  if (hidden || tagNames.length === 0) return null;

  return (
    <Box sx={cardSx}>
      <Stack gap="12px">
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Stack direction="row" alignItems="center" gap="6px">
            <Typography sx={sectionTitleSx}>{t("Spend by tag")}</Typography>
            <MuiTooltip
              title={t(
                "Spend grouped by the value of a tag. A call carries its key's tags and the metadata its app sends; the key's tags win.",
              )}
              arrow
              placement="top"
            >
              <Box sx={{ display: "flex", cursor: "help" }}>
                <Info size={14} color={palette.text.disabled} />
              </Box>
            </MuiTooltip>
          </Stack>
          <Select
            id="spend-by-tag-name"
            ariaLabel={t("Tag")}
            value={tag}
            items={tagItems}
            onChange={(e) => setTag(String(e.target.value))}
            getOptionValue={(item) => item._id}
            sx={{ width: 180 }}
          />
        </Stack>
        {!loading && rows.length === 0 && (
          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
            {failed
              ? t("Failed to load spend by tag.")
              : fill(t("No spend tagged {tag} in this period."), { tag })}
          </Typography>
        )}
        {rows.length > 0 && (
          <Stack gap="8px" sx={{ opacity: loading ? 0.6 : 1 }}>
            {rows.map((row) => (
              <Stack
                key={row.tag_value}
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{
                  p: "8px 12px",
                  borderRadius: radiusPx.sm,
                  border: `1px solid ${palette.border.light}`,
                }}
              >
                <Typography sx={{ fontSize: 13 }} data-vw-no-translate="true">
                  {row.tag_value}
                </Typography>
                <Stack direction="row" gap="16px" alignItems="center">
                  <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                    {fill(t("{count} req"), {
                      count: Number(row.total_requests).toLocaleString(),
                    })}
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                    {fill(t("{count} tokens"), {
                      count: Number(row.total_tokens).toLocaleString(),
                    })}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                    ${Number(row.total_cost).toFixed(4)}
                  </Typography>
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
