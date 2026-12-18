import { useEffect, useState } from "react";
import { Stack, Typography } from "@mui/material";
import { Mail } from "lucide-react";
import Alert from "../../components/Alert";
import Field from "../../components/Inputs/Field";
import { CustomizableButton } from "../../components/button/customizable-button";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { VendorPortalError } from "../../../infrastructure/api/vendorPortalClient";
import { cardSx } from "./QuestionnaireForm";

export const RESEND_SECONDS = 60;

/** Whole sentences, so each one translates as a whole. */
const CODE_ERROR: Record<string, string> = {
  code_wrong: "This code is not correct.",
  code_locked: "Too many wrong codes. Ask for a new code.",
  code_expired: "This code no longer works. Ask for a new code.",
  too_many_codes: "Too many codes were sent. Try again in an hour.",
  email_not_sent: "The email could not be sent. Try again in a few minutes.",
};
const GENERIC_ERROR = "Something went wrong. Try again.";

export const signInErrorText = (failure: unknown): string => {
  if (failure instanceof VendorPortalError) {
    return (failure.code && CODE_ERROR[failure.code]) || failure.message || GENERIC_ERROR;
  }
  return GENERIC_ERROR;
};

interface SignInProps {
  maskedEmail: string;
  codeMinutes: number;
  /** Said above the form, for example after a session ended. */
  notice?: string | null;
  onRequestCode: () => Promise<void>;
  onVerify: (code: string) => Promise<void>;
}

/**
 * The two steps before the questionnaire: asking for a code at the address the invitation
 * went to, and entering it.
 */
export default function SignIn({
  maskedEmail,
  codeMinutes,
  notice,
  onRequestCode,
  onVerify,
}: SignInProps) {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const tick = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(tick);
  }, [wait]);

  const request = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRequestCode();
      setSent(true);
      setCode("");
      setWait(RESEND_SECONDS);
    } catch (failure) {
      setError(signInErrorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await onVerify(code);
    } catch (failure) {
      setError(signInErrorText(failure));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack sx={{ ...cardSx, gap: "16px", maxWidth: 480, mx: "auto", width: "100%" }}>
      {notice && (
        <Alert variant="info" hasIcon body={notice} sx={{ position: "static", width: "100%" }} />
      )}
      <Stack direction="row" sx={{ alignItems: "center", gap: "8px" }}>
        <Mail size={18} />
        <Typography component="h1" sx={{ fontSize: 18, fontWeight: 600 }}>
          {sent ? "Enter your code" : "Confirm it is you"}
        </Typography>
      </Stack>
      {!sent ? (
        <>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {fill(
              t(
                "To open the questionnaire, we send a 6-digit code to {email}, the address the invitation went to.",
              ),
              { email: maskedEmail },
            )}
          </Typography>
          <CustomizableButton variant="contained" isDisabled={busy} onClick={() => void request()}>
            {busy ? "Sending..." : "Send me a code"}
          </CustomizableButton>
        </>
      ) : (
        <>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {fill(t("We sent a code to {email}. It works for {minutes} minutes."), {
              email: maskedEmail,
              minutes: codeMinutes,
            })}
          </Typography>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void verify();
            }}
          >
            <Stack sx={{ gap: "16px" }}>
              <Field
                id="vendor-portal-code"
                label="6-digit code"
                value={code}
                autoFocus
                placeholder="000000"
                autoComplete="one-time-code"
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
              <CustomizableButton
                variant="contained"
                isDisabled={busy || code.length !== 6}
                onClick={() => void verify()}
              >
                {busy ? "Checking..." : "Continue"}
              </CustomizableButton>
            </Stack>
          </form>
          <Stack direction="row" sx={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <CustomizableButton
              variant="text"
              size="small"
              isDisabled={busy || wait > 0}
              onClick={() => void request()}
            >
              Send a new code
            </CustomizableButton>
            {wait > 0 && (
              <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
                {fill(t("You can ask for a new code in {seconds} seconds."), { seconds: wait })}
              </Typography>
            )}
          </Stack>
        </>
      )}
      {error && (
        <Alert variant="error" hasIcon body={error} sx={{ position: "static", width: "100%" }} />
      )}
      <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
        You need no account. The link in your invitation and the code are all you need.
      </Typography>
    </Stack>
  );
}
