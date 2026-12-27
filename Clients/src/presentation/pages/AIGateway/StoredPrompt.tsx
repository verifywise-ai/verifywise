import { Box, Stack, Typography } from "@mui/material";
import palette from "../../themes/palette";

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
  fontSize: 11,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  color: palette.text.primary,
  lineHeight: 1.6,
} as const;

function ConversationView({ messages }: { messages: RequestMessage[] }) {
  const roleLabelColor: Record<string, string> = {
    system: palette.text.disabled,
    user: palette.brand.primary,
    assistant: palette.text.secondary,
  };

  return (
    <Stack gap="8px">
      {messages.map((msg, i) => {
        // Tool calls and the like can hold as much of a prompt as the content does.
        const { role, content, ...rest } = msg as RequestMessage & Record<string, unknown>;
        const hasRest = Object.keys(rest).length > 0;
        return (
          <Box key={`${role}-${i}`}>
            <Typography
              component="span"
              sx={{
                fontSize: 11,
                fontWeight: 600,
                color: roleLabelColor[role] ?? palette.text.secondary,
                textTransform: "capitalize",
                display: "block",
                mb: "4px",
              }}
            >
              {role}
            </Typography>
            {!(hasRest && content == null) && (
              <Box sx={textSx}>
                {typeof content === "string" ? content : JSON.stringify(content, null, 2)}
              </Box>
            )}
            {hasRest && <Box sx={textSx}>{JSON.stringify(rest, null, 2)}</Box>}
          </Box>
        );
      })}
    </Stack>
  );
}

/**
 * A stored prompt: role and text for a message array, indented JSON for anything
 * else. The text is somebody's own, so the page translator leaves it as it is.
 */
export function StoredPrompt({ messages }: { messages: unknown }) {
  return (
    <Box data-vw-no-translate="true">
      {isMessageArray(messages) ? (
        <ConversationView messages={messages} />
      ) : (
        <Box
          sx={{
            fontFamily: "monospace",
            fontSize: 11,
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
            maxHeight: 200,
            overflow: "auto",
          }}
        >
          {JSON.stringify(messages, null, 2)}
        </Box>
      )}
    </Box>
  );
}
