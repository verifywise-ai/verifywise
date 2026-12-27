import { useMemo, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { CustomizableButton } from "../../components/button/customizable-button";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import palette from "../../themes/palette";
import { withoutFiles } from "./storedFiles";

/** Characters of one text that are laid out at first, and added by each "Show more". */
const TEXT_STEP = 20_000;

interface RequestMessage {
  role: string;
  content: unknown;
}

function isMessageArray(value: unknown): value is RequestMessage[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    // Every item needs a role; content may be missing later on, as in a message that only calls tools.
    value.every(
      (item) => typeof item === "object" && item !== null && typeof item.role === "string",
    ) &&
    value[0].content !== undefined
  );
}

const textSx = {
  fontFamily: "monospace",
  fontSize: 13,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  color: palette.text.primary,
  lineHeight: 1.6,
} as const;

const jsonSx = {
  fontFamily: "monospace",
  fontSize: 13,
  whiteSpace: "pre-wrap",
  wordBreak: "break-all",
  maxHeight: 200,
  overflow: "auto",
} as const;

const roleLabelColor: Record<string, string> = {
  system: palette.text.disabled,
  user: palette.brand.primary,
  assistant: palette.text.secondary,
};

/** The start of a text and, when there is more, how much is shown and a button for the next step. */
function LimitedText({ text, sx }: { text: string; sx: typeof textSx | typeof jsonSx }) {
  const { t, lang } = useTranslation();
  const [limit, setLimit] = useState(TEXT_STEP);
  // Do not cut a character in two that takes two places in the string.
  const splitsPair = /[\uD800-\uDBFF]/.test(text.charAt(limit - 1));
  const shown = text.slice(0, splitsPair ? limit + 1 : limit);
  return (
    <>
      <Box sx={sx}>{shown}</Box>
      {shown.length < text.length && (
        <Stack direction="row" sx={{ alignItems: "center", gap: "12px", mt: "8px" }}>
          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
            {fill(t("First {shown} of {total} characters"), {
              shown: shown.length.toLocaleString(lang),
              total: text.length.toLocaleString(lang),
            })}
          </Typography>
          <CustomizableButton
            variant="outlined"
            text={t("Show more")}
            onClick={() => setLimit((current) => current + TEXT_STEP)}
          />
        </Stack>
      )}
    </>
  );
}

/**
 * A stored prompt: role and text for a message array, indented JSON for anything
 * else. Embedded files are shown as their type and size. The text is somebody's
 * own, so the page translator leaves it as it is, and `translate` keeps the
 * browser from sending it to its translation service.
 */
export function StoredPrompt({ messages }: { messages: unknown }) {
  const { t, lang } = useTranslation();

  // A prompt can be megabytes long, and the pages around it re-render often.
  const view = useMemo(() => {
    const json = (value: unknown) => JSON.stringify(value, null, 2) ?? "";
    const readable = withoutFiles(messages, (type, size) =>
      fill(t("{type}, {size} bytes, not shown"), { type, size: size.toLocaleString(lang) }),
    );
    if (!isMessageArray(readable)) return json(readable);
    return readable.map((message) => {
      // Tool calls and the like can hold as much of a prompt as the content does.
      const { role, content, ...rest } = message as RequestMessage & Record<string, unknown>;
      const hasRest = Object.keys(rest).length > 0;
      const texts = [];
      if (!(hasRest && content == null)) {
        texts.push(typeof content === "string" ? content : json(content));
      }
      if (hasRest) texts.push(json(rest));
      return { role, texts };
    });
  }, [messages, t, lang]);

  return (
    <Box translate="no" data-vw-no-translate="true">
      {typeof view === "string" ? (
        <LimitedText text={view} sx={jsonSx} />
      ) : (
        <Stack gap="8px">
          {view.map(({ role, texts }, i) => (
            <Box key={`${role}-${i}`}>
              <Typography
                component="span"
                sx={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: roleLabelColor[role] ?? palette.text.secondary,
                  textTransform: "capitalize",
                  display: "block",
                  mb: "4px",
                }}
              >
                {role}
              </Typography>
              {texts.map((text, part) => (
                <LimitedText key={part} text={text} sx={textSx} />
              ))}
            </Box>
          ))}
        </Stack>
      )}
    </Box>
  );
}
