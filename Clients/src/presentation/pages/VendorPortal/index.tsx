import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircularProgress, Stack, Typography } from "@mui/material";
import Alert from "../../components/Alert";
import useFormattedPortalDate from "./useFormattedPortalDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import {
  deletePortalFile,
  downloadPortalFile,
  getPortalAssessment,
  openPortalInvitation,
  requestPortalCode,
  savePortalAnswers,
  submitPortalAssessment,
  uploadPortalFile,
  verifyPortalCode,
} from "../../../application/repository/vendorPortal.repository";
import type {
  PortalAnswers,
  PortalAssessment,
  PortalFile,
  PortalInvitation,
} from "../../../domain/interfaces/i.vendorPortal";
import { VendorPortalError } from "../../../infrastructure/api/vendorPortalClient";
import { triggerBrowserDownload } from "../../utils/browserDownload.utils";
import PortalLayout from "./PortalLayout";
import QuestionnaireForm, { cardSx } from "./QuestionnaireForm";
import ReadOnlyAnswers from "./ReadOnlyAnswers";
import SignIn from "./SignIn";
import { clearStoredSession, readStoredSession, storeSession, tokenFromHash } from "./portalLogic";

type Stage =
  | { name: "loading" }
  | { name: "not_found" }
  | { name: "unreachable" }
  | { name: "sign_in"; invitation: PortalInvitation; notice: string | null }
  | { name: "assessment"; session: string; assessment: PortalAssessment };

const SESSION_ENDED = "Your session has ended. Ask for a new code to continue.";

/** Whole sentences per status, so each one translates as a whole. */
const STATUS_TITLE = {
  submitted: "Your answers were submitted",
  approved: "Your answers were approved",
  rejected: "Your answers were not accepted",
} as const;

/**
 * The vendor portal: a contact at a vendor opens the link of an invitation, signs in with a
 * code sent by email, and answers one questionnaire. No VerifyWise account is involved, and
 * this page shares no session, store or network client with the signed-in app.
 */
export default function VendorPortal() {
  const { t } = useTranslation();
  const formatDate = useFormattedPortalDate();
  // Read once: the token stays in the address bar, after `#`, and goes to the server in
  // request bodies only.
  const token = useMemo(() => tokenFromHash(window.location.hash), []);
  const [stage, setStage] = useState<Stage>({ name: "loading" });
  const started = useRef(false);

  const showSignIn = useCallback(
    async (notice: string | null) => {
      if (!token) return setStage({ name: "not_found" });
      try {
        const invitation = await openPortalInvitation(token);
        setStage({ name: "sign_in", invitation, notice });
      } catch (failure) {
        const gone = failure instanceof VendorPortalError && failure.status === 404;
        setStage(gone ? { name: "not_found" } : { name: "unreachable" });
      }
    },
    [token],
  );

  const endSession = useCallback(() => {
    clearStoredSession();
    void showSignIn(SESSION_ENDED);
  }, [showSignIn]);

  const openAssessment = useCallback(
    async (session: string) => {
      try {
        const assessment = await getPortalAssessment(session);
        setStage({ name: "assessment", session, assessment });
      } catch (failure) {
        if (failure instanceof VendorPortalError && failure.status === 401) {
          clearStoredSession();
          await showSignIn(null);
        } else {
          setStage({ name: "unreachable" });
        }
      }
    },
    [showSignIn],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const session = token ? readStoredSession(token) : null;
    if (session) void openAssessment(session);
    else void showSignIn(null);
  }, [token, openAssessment, showSignIn]);

  /** Runs a call of the signed-in portal; a session that ended sends the contact back to the code. */
  const guarded = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (failure) {
        if (failure instanceof VendorPortalError && failure.status === 401) endSession();
        throw failure;
      }
    },
    [endSession],
  );

  const session = stage.name === "assessment" ? stage.session : null;

  const patchAssessment = useCallback((change: (current: PortalAssessment) => PortalAssessment) => {
    setStage((current) =>
      current.name === "assessment"
        ? { ...current, assessment: change(current.assessment) }
        : current,
    );
  }, []);

  const handlers = useMemo(() => {
    if (!session) return null;
    return {
      save: async (answers: PortalAnswers) => {
        await guarded(() => savePortalAnswers(session, answers));
      },
      submit: async () => {
        await guarded(() => submitPortalAssessment(session));
        await openAssessment(session);
      },
      evidence: {
        onUpload: async (questionId: string, file: File) => {
          const uploaded = await guarded(() => uploadPortalFile(session, questionId, file));
          patchAssessment((current) => ({ ...current, files: [...current.files, uploaded] }));
        },
        onDelete: async (fileId: number) => {
          await guarded(() => deletePortalFile(session, fileId));
          patchAssessment((current) => ({
            ...current,
            files: current.files.filter((file) => file.id !== fileId),
          }));
        },
        onDownload: async (file: PortalFile) => {
          const blob = await guarded(() => downloadPortalFile(session, file.id));
          triggerBrowserDownload(blob, file.filename);
        },
      },
    };
  }, [session, guarded, openAssessment, patchAssessment]);

  if (stage.name === "loading") {
    return (
      <PortalLayout>
        <Stack sx={{ alignItems: "center", py: "64px" }}>
          <CircularProgress aria-label="Loading" />
        </Stack>
      </PortalLayout>
    );
  }

  if (stage.name === "not_found" || stage.name === "unreachable") {
    return (
      <PortalLayout>
        <Stack sx={{ ...cardSx, gap: "8px", maxWidth: 480, mx: "auto" }}>
          <Typography component="h1" sx={{ fontSize: 18, fontWeight: 600 }}>
            {stage.name === "not_found"
              ? "This link does not work"
              : "The portal cannot be reached"}
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {stage.name === "not_found"
              ? "The link may be incomplete, expired or replaced by a newer one. Open the link from your latest invitation email, or ask the organization that invited you to send a new one."
              : "Check your connection and reload the page."}
          </Typography>
        </Stack>
      </PortalLayout>
    );
  }

  if (stage.name === "sign_in") {
    return (
      <PortalLayout>
        <SignIn
          maskedEmail={stage.invitation.masked_email}
          codeMinutes={stage.invitation.code_minutes}
          notice={stage.notice}
          onRequestCode={async () => {
            try {
              await requestPortalCode(token as string);
            } catch (failure) {
              if (failure instanceof VendorPortalError && failure.status === 404) {
                setStage({ name: "not_found" });
              }
              throw failure;
            }
          }}
          onVerify={async (code) => {
            try {
              const grant = await verifyPortalCode(token as string, code);
              storeSession(token as string, grant.session_token, grant.expires_in_seconds);
              await openAssessment(grant.session_token);
            } catch (failure) {
              if (failure instanceof VendorPortalError && failure.status === 404) {
                setStage({ name: "not_found" });
              }
              throw failure;
            }
          }}
        />
      </PortalLayout>
    );
  }

  const { assessment } = stage;
  const decided = assessment.status === "approved" || assessment.status === "rejected";

  return (
    <PortalLayout organizationName={assessment.organization_name}>
      <Stack sx={{ gap: "16px" }}>
        <Stack sx={{ gap: "4px" }}>
          <Typography
            component="h1"
            data-vw-no-translate="true"
            sx={{ fontSize: 20, fontWeight: 600, overflowWrap: "anywhere" }}
          >
            {assessment.questionnaire_name}
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {fill(t("{organization} asks {vendor} to answer this questionnaire."), {
              organization: assessment.organization_name,
              vendor: assessment.vendor_name,
            })}
            {assessment.writable && assessment.due_date
              ? ` ${fill(t("Due {date}."), { date: formatDate(assessment.due_date) })}`
              : ""}
          </Typography>
          {assessment.ai_processing === true && (
            <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
              {fill(
                t(
                  "{organization} may use an AI system to help review your answers. A person makes every decision.",
                ),
                { organization: assessment.organization_name },
              )}
            </Typography>
          )}
        </Stack>

        {assessment.writable && handlers ? (
          <QuestionnaireForm
            // A new round starts from its own answers.
            key={assessment.round}
            questions={assessment.questions}
            answers={assessment.answers}
            files={assessment.files}
            round={assessment.round}
            clarifications={assessment.clarifications}
            onSave={handlers.save}
            onSubmit={handlers.submit}
            evidence={handlers.evidence}
          />
        ) : (
          <>
            <Alert
              variant={
                assessment.status === "approved"
                  ? "success"
                  : assessment.status === "rejected"
                    ? "warning"
                    : "info"
              }
              hasIcon
              title={STATUS_TITLE[assessment.status === "open" ? "submitted" : assessment.status]}
              body={
                decided
                  ? fill(t("{organization} reviewed your answers on {date}."), {
                      organization: assessment.organization_name,
                      date: formatDate(assessment.decided_at),
                    })
                  : fill(
                      t(
                        "They were sent to {organization} on {date}. You will get an email if something needs clarifying.",
                      ),
                      {
                        organization: assessment.organization_name,
                        date: formatDate(assessment.submitted_at),
                      },
                    )
              }
              sx={{ position: "static", width: "100%" }}
            />
            {decided && assessment.shared_note && (
              <Stack sx={{ ...cardSx, gap: "4px" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                  Note from the reviewer
                </Typography>
                <Typography
                  data-vw-no-translate="true"
                  sx={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {assessment.shared_note}
                </Typography>
              </Stack>
            )}
            <ReadOnlyAnswers
              questions={assessment.questions}
              answers={assessment.answers}
              files={assessment.files}
              round={assessment.round}
              onDownload={handlers?.evidence.onDownload ?? (async () => undefined)}
            />
          </>
        )}
      </Stack>
    </PortalLayout>
  );
}
