import { useMemo, useState } from "react";
import { Stack } from "@mui/material";
import dayjs, { Dayjs } from "dayjs";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import DatePicker from "../../../components/Inputs/Datepicker";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useAiApps } from "../../../../application/hooks/useAiApps";
import {
  useSaveVendorAssessment,
  useVendorAssessmentAction,
  useVendorQuestionnaireTemplates,
} from "../../../../application/hooks/useVendorAssessments";
import { VendorAssessmentSummary } from "../../../../domain/interfaces/i.vendorAssessment";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NO_APP = "";

interface NewAssessmentModalProps {
  vendors: Array<{ id?: number; vendor_name: string }>;
  /** A draft to edit; absent for a new assessment. */
  draft?: VendorAssessmentSummary | null;
  /** Preselects the vendor of a new assessment. */
  defaultVendorId?: number;
  onClose: () => void;
  onDone: (message: string) => void;
}

type Errors = Partial<Record<"vendor" | "template" | "name" | "email" | "due", string>>;

/**
 * Creates an assessment, or edits a draft. "Save draft" keeps it for later; "Send" saves it
 * and emails the invitation in one step.
 */
export default function NewAssessmentModal({
  vendors,
  draft,
  defaultVendorId,
  onClose,
  onDone,
}: NewAssessmentModalProps) {
  const [vendorId, setVendorId] = useState<number | "">(draft?.vendor_id ?? defaultVendorId ?? "");
  const [templateId, setTemplateId] = useState<number | "">(draft?.template_id ?? "");
  const [aiAppId, setAiAppId] = useState<number | "">(draft?.ai_app_id ?? NO_APP);
  const [contactName, setContactName] = useState(draft?.contact_name ?? "");
  const [contactEmail, setContactEmail] = useState(draft?.contact_email ?? "");
  const [dueDate, setDueDate] = useState<Dayjs | null>(
    draft?.due_date ? dayjs(draft.due_date) : null,
  );
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);

  const templates = useVendorQuestionnaireTemplates(true);
  const aiApps = useAiApps(vendorId === "" ? {} : { vendorId, limit: 200 });
  const save = useSaveVendorAssessment();
  const send = useVendorAssessmentAction();
  const busy = save.isPending || send.isPending;

  const templateItems = useMemo(() => {
    const items = (templates.data ?? []).map((template) => ({
      _id: template.id,
      name: template.name,
      noTranslate: !template.is_system,
    }));
    // A draft keeps a questionnaire that was archived after it was chosen.
    if (draft?.template_id && !items.some((item) => item._id === draft.template_id)) {
      items.push({ _id: draft.template_id, name: draft.template_name, noTranslate: true });
    }
    return items;
  }, [templates.data, draft]);

  const appItems = useMemo(
    () =>
      vendorId === ""
        ? []
        : (aiApps.data?.ai_apps ?? [])
            .filter((app) => app.id !== undefined && app.vendor_id === vendorId)
            .map((app) => ({ _id: app.id as number, name: app.name, noTranslate: true })),
    [aiApps.data, vendorId],
  );

  const validate = (forSending: boolean): boolean => {
    const next: Errors = {};
    if (vendorId === "") next.vendor = "Choose a vendor.";
    if (templateId === "") next.template = "Choose a questionnaire.";
    const email = contactEmail.trim();
    if (email && !EMAIL_PATTERN.test(email)) next.email = "Enter a valid email address.";
    if (forSending) {
      if (!contactName.trim()) next.name = "Enter the contact's name.";
      if (!email) next.email = "Enter the contact's email address.";
      if (!dueDate) next.due = "Choose a due date.";
      else if (dueDate.isBefore(dayjs(), "day")) next.due = "Choose a date that has not passed.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (forSending: boolean) => {
    if (busy || !validate(forSending)) return;
    setFailure(null);
    let saved: VendorAssessmentSummary;
    try {
      saved = await save.mutateAsync({
        id: draft?.id ?? null,
        input: {
          vendor_id: vendorId as number,
          template_id: templateId as number,
          ai_app_id: aiAppId === "" ? null : aiAppId,
          contact_name: contactName.trim() || null,
          contact_email: contactEmail.trim() || null,
          due_date: dueDate ? dueDate.format("YYYY-MM-DD") : null,
        },
      });
    } catch (error) {
      setFailure((error as Error).message);
      return;
    }
    if (!forSending) {
      onDone("Draft saved.");
      return;
    }
    try {
      await send.mutateAsync({ id: saved.id, action: "send" });
      onDone("Assessment sent.");
    } catch {
      // The draft exists now; the list shows it, and it can be sent from there.
      onDone("The draft was saved, but it could not be sent.");
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={draft ? "Edit assessment" : "New assessment"}
      description="Choose the vendor, the questionnaire and the person at the vendor who answers it."
      maxWidth="560px"
      customFooter={
        <>
          <CustomizableButton variant="outlined" color="secondary" onClick={onClose}>
            Cancel
          </CustomizableButton>
          <Stack direction="row" sx={{ gap: "8px" }}>
            <CustomizableButton variant="outlined" isDisabled={busy} onClick={() => submit(false)}>
              Save draft
            </CustomizableButton>
            <CustomizableButton variant="contained" isDisabled={busy} onClick={() => submit(true)}>
              Send
            </CustomizableButton>
          </Stack>
        </>
      }
    >
      <Stack sx={{ gap: "16px" }}>
        {failure && (
          <Alert
            variant="error"
            body={failure}
            hasIcon
            sx={{ position: "static", width: "100%" }}
          />
        )}
        <Select
          id="vendor-assessment-vendor"
          label="Vendor"
          isRequired
          placeholder="Select a vendor"
          value={vendorId}
          disabled={Boolean(draft)}
          error={errors.vendor}
          items={vendors
            .filter((vendor) => vendor.id !== undefined)
            .map((vendor) => ({
              _id: vendor.id as number,
              name: vendor.vendor_name,
              noTranslate: true,
            }))}
          onChange={(event) => {
            setVendorId(Number(event.target.value));
            setAiAppId(NO_APP);
          }}
        />
        <Select
          id="vendor-assessment-template"
          label="Questionnaire"
          isRequired
          placeholder="Select a questionnaire"
          value={templateId}
          error={errors.template}
          items={templateItems}
          onChange={(event) => setTemplateId(Number(event.target.value))}
        />
        {appItems.length > 0 && (
          <Select
            id="vendor-assessment-ai-app"
            label="AI app"
            isOptional
            placeholder="Select an AI app"
            value={aiAppId}
            items={[{ _id: NO_APP, name: "The vendor as a whole" }, ...appItems]}
            onChange={(event) =>
              setAiAppId(event.target.value === NO_APP ? NO_APP : Number(event.target.value))
            }
          />
        )}
        <Field
          id="vendor-assessment-contact-name"
          label="Contact name"
          value={contactName}
          error={errors.name}
          onChange={(event) => setContactName(event.target.value)}
        />
        <Field
          id="vendor-assessment-contact-email"
          label="Contact email"
          type="email"
          value={contactEmail}
          error={errors.email}
          helperText="The invitation and the sign-in codes go to this address."
          onChange={(event) => setContactEmail(event.target.value)}
        />
        <DatePicker
          label="Due date"
          date={dueDate}
          handleDateChange={setDueDate}
          error={errors.due}
          minDate={dayjs()}
          isClearable
          sx={{ width: "100%" }}
        />
      </Stack>
    </StandardModal>
  );
}
