import { useEffect, useMemo, useState } from "react";
import { Box, Typography } from "@mui/material";
import SelectComponent from "../../../components/Inputs/Select";
import CustomizableMultiSelect from "../../../components/Inputs/Select/Multi";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Toggle from "../../../components/Inputs/Toggle";
import useFrameworks from "../../../../application/hooks/useFrameworks";
import {
  useUpdateUseCaseOrgSettings,
  useUseCaseOrgSettings,
} from "../../../../application/hooks/useUseCaseOrgSettings";
import { EUROPE_GEOGRAPHY_ID, GEOGRAPHY_ITEMS } from "../../../../application/constants/geography";

const EU_AI_ACT_FRAMEWORK_ID = 1;
// The house Select has no empty option, so "no default region" is an item of its own.
const NO_REGION = 0;
const REGION_ITEMS = [{ _id: NO_REGION, name: "No default" }, ...GEOGRAPHY_ITEMS];

export const SUGGEST_EVIDENCE_LABEL = "Suggest evidence when a framework is added";
export const SUGGEST_EVIDENCE_HELP =
  "Checks the use case's analyzed files against the new framework's requirements, using your organization's LLM key. When off, nothing runs until someone clicks Analyze and match.";

interface UseCaseDefaultsSectionProps {
  isDisabled?: boolean;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

/**
 * Region and frameworks a new use case starts with. People can still change
 * them on each use case; approved intake requests get them too. Also whether
 * adding a framework to a use case matches its files for evidence (off by
 * default, since it spends the organization's LLM key). Admins only.
 */
const UseCaseDefaultsSection = ({
  isDisabled,
  onError,
  onSuccess,
}: UseCaseDefaultsSectionProps) => {
  const { data: settings } = useUseCaseOrgSettings();
  const { mutateAsync: save, isPending: saving } = useUpdateUseCaseOrgSettings();
  const { allFrameworks } = useFrameworks({ listOfFrameworks: [] });

  const [region, setRegion] = useState<number>(NO_REGION);
  const [frameworkIds, setFrameworkIds] = useState<number[]>([]);
  const [suggestEvidence, setSuggestEvidence] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setRegion(settings.default_geography ?? NO_REGION);
    setFrameworkIds(settings.default_framework_ids);
    setSuggestEvidence(settings.suggest_evidence_on_add);
  }, [settings]);

  // Only frameworks that apply to a single use case can be defaults.
  const frameworkItems = useMemo(
    () =>
      (allFrameworks ?? [])
        .filter((fw) => fw.is_organizational === false)
        .map((fw) => ({ _id: Number(fw.id), name: fw.name })),
    [allFrameworks],
  );

  const onRegion = (event: { target: { value: unknown } }) => {
    const next = Number(event.target.value) || NO_REGION;
    setRegion(next);
    // Europe suggests the EU AI Act when nothing is picked yet; it can be removed.
    if (
      next === EUROPE_GEOGRAPHY_ID &&
      frameworkIds.length === 0 &&
      frameworkItems.some((fw) => fw._id === EU_AI_ACT_FRAMEWORK_ID)
    ) {
      setFrameworkIds([EU_AI_ACT_FRAMEWORK_ID]);
    }
  };

  const onFrameworks = (event: { target: { value: unknown } }) => {
    const value = event.target.value;
    // The placeholder is hidden, but never let its "0" through as a framework.
    setFrameworkIds((Array.isArray(value) ? value : [value]).map(Number).filter((id) => id > 0));
  };

  const handleSave = async () => {
    try {
      await save({
        default_geography: region === NO_REGION ? null : region,
        default_framework_ids: frameworkIds,
        suggest_evidence_on_add: suggestEvidence,
      });
      onSuccess("Use case defaults saved");
    } catch (error: any) {
      onError(error?.message || "Failed to save use case defaults");
    }
  };

  return (
    <Box sx={{ mt: "48px" }} data-testid="use-case-defaults-section">
      <Typography sx={{ fontSize: 15, fontWeight: 600, mb: "8px" }}>
        Defaults for new use cases
      </Typography>
      <Typography sx={{ fontSize: 13, color: "text.secondary", mb: "24px", maxWidth: 560 }}>
        New use cases start with this region and these frameworks. People can change them on each
        use case.
      </Typography>

      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          maxWidth: "360px",
          mb: "24px",
        }}
      >
        <SelectComponent
          id="use-case-default-region"
          label="Region"
          items={REGION_ITEMS}
          value={region}
          onChange={onRegion}
          placeholder="No default"
          disabled={isDisabled}
          sx={{ width: "100%" }}
        />
        <CustomizableMultiSelect
          label="Frameworks"
          value={frameworkIds}
          onChange={onFrameworks}
          items={frameworkItems}
          placeholder="No default frameworks"
          isHidden
          disabled={isDisabled}
        />
      </Box>

      <Box
        sx={{ display: "flex", alignItems: "flex-start", gap: "16px", maxWidth: 560, mb: "24px" }}
      >
        <Box sx={{ flexGrow: 1 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{SUGGEST_EVIDENCE_LABEL}</Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary", mt: "4px" }}>
            {SUGGEST_EVIDENCE_HELP}
          </Typography>
        </Box>
        <Toggle
          checked={suggestEvidence}
          onChange={(_event, checked) => setSuggestEvidence(checked)}
          disabled={isDisabled}
          ariaLabel={SUGGEST_EVIDENCE_LABEL}
          data-testid="toggle-suggest-evidence-on-add"
        />
      </Box>

      <CustomizableButton
        variant="contained"
        text="Save use case defaults"
        onClick={handleSave}
        isDisabled={isDisabled || saving || !settings}
        testId="use-case-defaults-save-btn"
      />
    </Box>
  );
};

export default UseCaseDefaultsSection;
