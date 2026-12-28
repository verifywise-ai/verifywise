import { useMemo, useState } from "react";
import { Box, Stack } from "@mui/material";
import { Copy } from "lucide-react";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type { SkillDraftFields } from "../../../../domain/interfaces/i.agentSkill";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { VWLink } from "../../../components/Link";
import { palette, radiusPx } from "../../../themes/palette";
import { fontFamily } from "../../../themes/typography";
import { diffLines, type DiffLine } from "./lineDiff";
import { isWebAddress } from "./skillFormFields";
import { SkillField, SkillText } from "./SkillSection";

const blockStyle = {
  "margin": 0,
  "padding": "12px",
  "border": `1px solid ${palette.border.light}`,
  "borderRadius": radiusPx.sm,
  "backgroundColor": palette.background.alt,
  "color": palette.text.primary,
  "fontFamily": fontFamily.mono,
  "fontSize": "13px",
  "lineHeight": 1.5,
  "whiteSpace": "pre-wrap",
  "overflowWrap": "anywhere",
  "maxHeight": "480px",
  "overflowY": "auto",
  // Added and removed lines: an edge and a sign as well as a colour. The edge
  // runs along the whole element, so it stays in view when the sign scrolls out.
  "& ins, & del": {
    display: "block",
    position: "relative",
    paddingLeft: "20px",
    borderLeftWidth: "4px",
    minHeight: "1.5em",
    textDecoration: "none",
  },
  "& ins::before, & del::before": { position: "absolute", left: "4px" },
  "& ins": {
    backgroundColor: palette.status.success.bg,
    borderLeftStyle: "solid",
    borderLeftColor: palette.status.success.text,
  },
  "& ins::before": { content: '"+"' },
  "& del": {
    backgroundColor: palette.status.error.bg,
    borderLeftStyle: "dashed",
    borderLeftColor: palette.status.error.text,
  },
  "& del::before": { content: '"−"' },
};

/** The most changed lines that each get their own sign. Beyond it, a sign per block. */
const MAX_SIGNED_LINES = 2_000;

/**
 * Neighbouring lines of one type as one text, so a long text stays a few
 * elements. With `signEachLine`, only unchanged lines are joined.
 */
function toRuns(lines: DiffLine[], signEachLine: boolean): DiffLine[] {
  const runs: Array<{ type: DiffLine["type"]; texts: string[] }> = [];
  for (const { type, text } of lines) {
    const last = runs[runs.length - 1];
    if (last?.type === type && !(signEachLine && type !== "same")) last.texts.push(text);
    else runs.push({ type, texts: [text] });
  }
  return runs.map(({ type, texts }) => ({ type, text: texts.join("\n") }));
}

const RUN_TAG = { same: "div", added: "ins", removed: "del" } as const;

/** A text, in a scrolling box unless it is short; with `before`, also the lines that differ from it. */
function LinesField({
  label,
  text,
  before,
  copy = false,
  isShort = false,
}: {
  label: string;
  text: string;
  before?: string;
  copy?: boolean;
  isShort?: boolean;
}) {
  const { t } = useTranslation();
  const compared = useMemo(() => {
    if (before === undefined) return null;
    const lines = diffLines(before, text);
    const count = (type: DiffLine["type"]) => lines.filter((line) => line.type === type).length;
    const added = count("added");
    const removed = count("removed");
    return { runs: toRuns(lines, added + removed <= MAX_SIGNED_LINES), added, removed };
  }, [before, text]);
  const isChanged = compared !== null && compared.added + compared.removed > 0;

  let aside;
  if (copy) aside = <CopyButton text={text} />;
  else if (isChanged) {
    aside = fill(t("Lines added: {added}, removed: {removed}"), {
      added: compared.added,
      removed: compared.removed,
    });
  } else if (compared) aside = t("No changes");

  return (
    <SkillField label={label} aside={aside}>
      {!text && !isChanged ? (
        <SkillText muted>{t("None")}</SkillText>
      ) : isShort && !isChanged ? (
        <SkillText>{text}</SkillText>
      ) : (
        <Box role="region" aria-label={label} tabIndex={0} sx={blockStyle}>
          {isChanged
            ? compared.runs.map(({ type, text: run }, index) => {
                const Tag = RUN_TAG[type];
                return <Tag key={index}>{run}</Tag>;
              })
            : text}
        </Box>
      )}
    </SkillField>
  );
}

function SourceLink({ url }: { url: string }) {
  // Checked again here: only a web address may become a link.
  if (!isWebAddress(url)) return url;
  return (
    <VWLink url={url} openInNewTab showIcon={false} sx={{ overflowWrap: "anywhere" }}>
      {url}
    </VWLink>
  );
}

function SourceField({ url, before }: { url: string | null; before?: string | null }) {
  const { t } = useTranslation();
  const isChanged = before !== undefined && before !== url;
  let aside;
  if (before !== undefined && !isChanged && url) aside = t("No changes");
  if (!url && !isChanged) return null;
  return (
    <SkillField label={t("Source link")} aside={aside}>
      {isChanged ? (
        <Box sx={blockStyle}>
          {before && <del>{before}</del>}
          {url && (
            <ins>
              <SourceLink url={url} />
            </ins>
          )}
        </Box>
      ) : (
        url && (
          <SkillText>
            <SourceLink url={url} />
          </SkillText>
        )
      )}
    </SkillField>
  );
}

/**
 * What an author wrote in a version, all of it as plain text. With `comparedTo`
 * it marks what differs from that version, without it the text can be copied.
 */
export function SkillVersionContent({
  version,
  comparedTo,
}: {
  version: SkillDraftFields;
  comparedTo?: SkillDraftFields;
}) {
  const { t } = useTranslation();
  return (
    <Stack sx={{ gap: "16px" }} data-vw-no-translate="true">
      <LinesField
        label={t("Description")}
        text={version.description}
        before={comparedTo?.description}
        isShort
      />
      <LinesField
        label={t("Tools")}
        text={version.tools.join("\n")}
        before={comparedTo?.tools.join("\n")}
      />
      <SourceField url={version.source_url} before={comparedTo?.source_url} />
      <LinesField
        label={t("Skill text")}
        text={version.content}
        before={comparedTo?.content}
        copy={!comparedTo}
      />
    </Stack>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  // Belongs to the text it copied, which can change under the button.
  const [result, setResult] = useState<{ text: string; isCopied: boolean } | null>(null);
  const isCurrent = result?.text === text;

  const handleCopy = async () => {
    try {
      // Missing on a page that is not served over https.
      await navigator.clipboard.writeText(text);
      setResult({ text, isCopied: true });
    } catch {
      setResult({ text, isCopied: false });
    }
  };

  return (
    <>
      <CustomizableButton
        variant="outlined"
        text={isCurrent && result.isCopied ? t("Copied") : t("Copy")}
        icon={<Copy size={14} strokeWidth={1.5} />}
        onClick={() => void handleCopy()}
        testId="button-copy-skill-text"
      />
      {isCurrent && !result.isCopied && (
        <Box role="alert">
          <SkillText>{t("Could not copy the text. Select it and copy it.")}</SkillText>
        </Box>
      )}
    </>
  );
}
