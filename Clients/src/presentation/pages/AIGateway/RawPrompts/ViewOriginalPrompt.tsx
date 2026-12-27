/**
 * Reading one original prompt: the button and the dialog it opens.
 *
 * Every read is recorded in the audit ledger, and the text is the most sensitive
 * in the product. So one click makes one request, from the click itself, and the
 * text lives in the state of OriginalPromptViewer and nowhere else.
 */
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Box, Stack, Typography } from "@mui/material";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StandardModal from "../../../components/Modals/StandardModal";
import CustomizableSkeleton from "../../../components/Skeletons";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useCan } from "../../../../application/hooks/useCan";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  openOriginalPrompt,
  type OriginalPrompt,
} from "../../../../application/repository/rawPrompts.repository";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { StoredPrompt } from "../StoredPrompt";
import { originalPromptError } from "./errors";

type Viewing =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "shown"; prompt: OriginalPrompt };

const OpenOriginalContext = createContext<((ref: string, logId?: number) => void) | null>(null);

const textSx = { fontSize: 13 };
const subtleSx = { fontSize: 13, color: palette.text.tertiary };

/** The files the gateway left out of a stored prompt, each replaced by its type, size and hash. */
function omittedFiles(value: unknown): { type: string; size: number }[] {
  if (typeof value !== "object" || value === null) return [];
  const { omitted } = value as { omitted?: { type?: unknown; size?: unknown } };
  if (typeof omitted?.type === "string" && typeof omitted.size === "number") {
    return [{ type: omitted.type, size: omitted.size }];
  }
  return Object.values(value).flatMap(omittedFiles);
}

function PromptText({ prompt }: { prompt: OriginalPrompt }) {
  const { t, lang } = useTranslation();
  const { messages, template_values: values } = prompt;
  const omitted = prompt.incomplete ? omittedFiles([messages, values]) : [];
  return (
    <Stack sx={{ gap: "16px" }}>
      {prompt.incomplete && (
        <Box>
          <Typography sx={{ ...textSx, color: palette.status.warning.text }}>
            {t("Files were left out of the stored copy because the request was too large:")}
          </Typography>
          {omitted.map((file, i) => (
            <Typography key={i} sx={textSx} translate="no" data-vw-no-translate="true">
              {fill(t("{type}, {size} bytes"), {
                type: file.type,
                size: file.size.toLocaleString(lang),
              })}
            </Typography>
          ))}
        </Box>
      )}
      <StoredPrompt messages={messages} />
      {!!values && Object.keys(values).length > 0 && (
        <Box>
          <Typography sx={{ ...textSx, fontWeight: 600, mb: "4px" }}>
            {t("Template values")}
          </Typography>
          <StoredPrompt messages={values} />
        </Box>
      )}
    </Stack>
  );
}

/**
 * Holds the one prompt that is open, for the ViewOriginalPrompt buttons below
 * it. Unmounting drops the text, so give it a key that changes with the tab.
 * Another user or organization, or the end of the session, drops it too.
 */
export function OriginalPromptViewer({ children }: { children: ReactNode }) {
  const { userId, organizationId } = useAuth();
  return <Viewer key={`${userId}-${organizationId}`}>{children}</Viewer>;
}

function Viewer({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const canRead = useCan("gatewayRawPrompts.read");
  const formatDate = useFormattedDate();
  const [viewing, setViewing] = useState<Viewing | null>(null);
  // The number of the dialog that is open, 0 for none. An answer for another
  // one, closed in the meantime, is thrown away.
  const open = useRef(0);
  const opened = useRef(0);

  const show = (ref: string, logId?: number) => {
    if (open.current) return;
    const mine = ++opened.current;
    open.current = mine;
    setViewing({ status: "loading" });
    openOriginalPrompt(ref, logId).then(
      (prompt) => {
        if (open.current === mine) setViewing({ status: "shown", prompt });
      },
      (error) => {
        if (open.current !== mine) return;
        const message = originalPromptError(
          error,
          "The original could not be opened.",
          logId === undefined,
        );
        setViewing({ status: "error", message });
      },
    );
  };

  const close = () => {
    open.current = 0;
    setViewing(null);
  };

  // Drops the text, and an answer under way, with the permission, before the
  // browser paints. Neither is there if the permission returns.
  useLayoutEffect(() => {
    if (!canRead) close();
  }, [canRead]);

  const describe = () => {
    if (viewing?.status === "error") return t("The prompt was not opened.");
    if (viewing?.status !== "shown") return t("Opening the prompt.");
    const { endpoint_id: id, endpoint_name: name, requested_at: at } = viewing.prompt;
    const time = formatDate(at, { includeTime: true });
    if (name === null && id !== null)
      return fill(t("Endpoint deleted. Requested {time}."), { time });
    return fill(t("Endpoint: {endpoint}. Requested {time}."), { endpoint: name ?? "—", time });
  };

  return (
    <OpenOriginalContext.Provider value={show}>
      {children}
      {viewing && (
        <StandardModal
          isOpen
          onClose={close}
          title={t("Original prompt")}
          description={describe()}
          cancelButtonText={t("Close")}
          fitContent
        >
          {viewing.status === "loading" && (
            <CustomizableSkeleton variant="rectangular" width="100%" height={120} />
          )}
          {viewing.status === "error" && (
            <Typography role="alert" sx={{ ...textSx, color: palette.status.error.text }}>
              {t(viewing.message)}
            </Typography>
          )}
          {viewing.status === "shown" && <PromptText prompt={viewing.prompt} />}
        </StandardModal>
      )}
    </OpenOriginalContext.Provider>
  );
}

interface ViewOriginalPromptProps {
  promptRef: string;
  /** The call's row in the request log: tells why an original is missing. */
  logId?: number;
  /** Off where the page says it once for all its buttons. */
  withNote?: boolean;
}

export default function ViewOriginalPrompt({
  promptRef,
  logId,
  withNote = true,
}: ViewOriginalPromptProps) {
  const { t } = useTranslation();
  const show = useContext(OpenOriginalContext);
  const canRead = useCan("gatewayRawPrompts.read");
  if (!canRead || !show) return null;
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
      <CustomizableButton
        variant="outlined"
        text={t("View original prompt")}
        onClick={() => show(promptRef, logId)}
        testId="view-original-prompt"
      />
      {withNote && (
        <Typography sx={subtleSx}>{t("This is recorded in the audit ledger")}</Typography>
      )}
    </Stack>
  );
}
