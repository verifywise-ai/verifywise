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

function ConversationView({ messages }: { messages: RequestMessage[] }) {
  const roleLabelColor: Record<string, string> = {
    system: palette.text.disabled,
    user: palette.brand.primary,
    assistant: palette.text.secondary,
  };

  return (
    <Stack gap="8px">
      {messages.map((msg, i) => (
        <Box key={`${msg.role}-${i}`}>
          <Typography
            component="span"
            sx={{
              fontSize: 11,
              fontWeight: 600,
              color: roleLabelColor[msg.role] ?? palette.text.secondary,
              textTransform: "capitalize",
              display: "block",
              mb: "4px",
            }}
          >
            {msg.role}
          </Typography>
          <Box
            sx={{
              fontFamily: "monospace",
              fontSize: 11,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              color: palette.text.primary,
              lineHeight: 1.6,
            }}
          >
            {typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content, null, 2)}
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

/** A stored prompt: role and text for a message array, indented JSON for anything else. */
export function StoredPrompt({ messages }: { messages: unknown }) {
  return isMessageArray(messages) ? (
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
  );
}
