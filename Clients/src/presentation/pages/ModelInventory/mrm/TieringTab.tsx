import { useMemo, useState } from "react";
import { useCan } from "../../../../application/hooks/useCan";
import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Chip from "../../../components/Chip";
import Select from "../../../components/Inputs/Select";
import Field from "../../../components/Inputs/Field";
import StandardModal from "../../../components/Modals/StandardModal";
import { EmptyState } from "../../../components/EmptyState";
import CustomizableSkeleton from "../../../components/Skeletons";
import { SearchBox } from "../../../components/Search";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { MrmTier } from "../../../../domain/enums/mrm.enum";
import { IMrmFleetRow } from "../../../../domain/interfaces/i.mrm";
import { useAssignModelTier, useFleetTiering } from "../../../../application/hooks/useMrm";
import {
  fleetModelName,
  mrmErrorMessage,
  TIER_OPTIONS,
  tierChipVariant,
  tierLabel,
} from "./constants";
import {
  mrmSectionIntroStyle,
  mrmTableCellStyle,
  mrmTableContainerStyle,
  mrmTableHeadCellStyle,
  mrmToolbarStyle,
} from "./mrmStyles";

interface TieringTabProps {
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const TIER_LEGEND =
  "Tier 1: full independent validation with continuous monitoring, revalidated every 12 months. Tier 2: standard validation with periodic monitoring, every 18 months. Tier 3: a lighter review, every 24 months. See Settings → Tiering rules.";

const TieringTab = ({ onError, onSuccess }: TieringTabProps) => {
  const formatDate = useFormattedDate();
  const { data: fleet = [], isLoading } = useFleetTiering();
  const assignTier = useAssignModelTier();
  const canEdit = useCan("model.edit");

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedModel, setSelectedModel] = useState<IMrmFleetRow | null>(null);
  const [tier, setTier] = useState<MrmTier | "">("");
  const [drivers, setDrivers] = useState("");

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return fleet;
    return fleet.filter((row) => fleetModelName(row).toLowerCase().includes(term));
  }, [fleet, searchTerm]);

  const openAssign = (row: IMrmFleetRow) => {
    setSelectedModel(row);
    setTier(row.mrm_tier ?? "");
    setDrivers(row.mrm_materiality_drivers ?? "");
  };

  const closeAssign = () => {
    setSelectedModel(null);
    setTier("");
    setDrivers("");
  };

  const handleAssign = async () => {
    if (!selectedModel || !tier) {
      onError("Select a tier before saving.");
      return;
    }
    try {
      await assignTier.mutateAsync({
        modelId: selectedModel.id,
        payload: { tier, materiality_drivers: drivers.trim() || null },
      });
      onSuccess("Tier assigned");
      closeAssign();
    } catch (error) {
      onError(mrmErrorMessage(error, "Failed to assign tier"));
    }
  };

  return (
    <Box>
      <Typography sx={mrmSectionIntroStyle}>
        Give each model a risk tier based on how much harm it could cause if it were wrong. The tier
        sets the depth of its validation and how often it is revalidated. You set tiers by hand.
        Raising a model&apos;s tier opens a revalidation for it.
      </Typography>

      <Box sx={mrmToolbarStyle}>
        <SearchBox
          placeholder="Search models..."
          value={searchTerm}
          onChange={setSearchTerm}
          inputProps={{ "aria-label": "Search models" }}
          fullWidth={false}
        />
      </Box>

      {isLoading ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={200} />
      ) : filtered.length === 0 ? (
        <EmptyState message="No models to tier yet. Add models to your inventory first." />
      ) : (
        <TableContainer sx={mrmTableContainerStyle}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell sx={mrmTableHeadCellStyle}>Model</TableCell>
                <TableCell sx={mrmTableHeadCellStyle}>Type</TableCell>
                <TableCell sx={mrmTableHeadCellStyle}>Tier</TableCell>
                <TableCell sx={mrmTableHeadCellStyle}>Materiality drivers</TableCell>
                <TableCell sx={mrmTableHeadCellStyle}>Tiered on</TableCell>
                <TableCell sx={mrmTableHeadCellStyle}>Status</TableCell>
                <TableCell sx={mrmTableHeadCellStyle} align="right">
                  Action
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filtered.map((row) => (
                <TableRow key={row.id} hover>
                  <TableCell sx={mrmTableCellStyle}>{fleetModelName(row)}</TableCell>
                  <TableCell sx={mrmTableCellStyle}>{row.provider ?? "—"}</TableCell>
                  <TableCell sx={mrmTableCellStyle}>
                    <Chip
                      label={tierLabel(row.mrm_tier)}
                      variant={tierChipVariant(row.mrm_tier)}
                      uppercase={false}
                    />
                  </TableCell>
                  <TableCell sx={mrmTableCellStyle}>{row.mrm_materiality_drivers ?? "—"}</TableCell>
                  <TableCell sx={mrmTableCellStyle}>
                    {row.mrm_tiered_at ? formatDate(row.mrm_tiered_at) : "—"}
                  </TableCell>
                  <TableCell sx={mrmTableCellStyle}>
                    {row.status ? <Chip label={row.status} uppercase={false} /> : "—"}
                  </TableCell>
                  <TableCell sx={mrmTableCellStyle} align="right">
                    {canEdit && (
                      <CustomizableButton
                        variant="outlined"
                        size="small"
                        text="Assign tier"
                        onClick={() => openAssign(row)}
                        testId="mrm-assign-tier-btn"
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Typography
        sx={{ fontSize: "12px", color: "text.tertiary", marginTop: "12px", lineHeight: 1.6 }}
      >
        {TIER_LEGEND}
      </Typography>

      <StandardModal
        isOpen={!!selectedModel}
        onClose={closeAssign}
        title="Assign tier"
        description={
          selectedModel
            ? `Choose a tier for ${fleetModelName(selectedModel)} and note why. The tier sets how often the model is revalidated.`
            : ""
        }
        onSubmit={handleAssign}
        submitButtonText="Save"
        isSubmitting={assignTier.isPending}
        fitContent
      >
        <Stack sx={{ gap: "16px" }}>
          <Select
            id="mrm-assign-tier"
            label="Tier"
            placeholder="Select a tier"
            isRequired
            value={tier}
            items={TIER_OPTIONS.map((o) => ({ _id: o.value, name: o.label }))}
            onChange={(e) => setTier(e.target.value as MrmTier)}
          />
          <Field
            id="mrm-materiality-drivers"
            label="Materiality drivers"
            placeholder="Why this tier? e.g. capital impact, regulatory reporting, customer exposure"
            value={drivers}
            onChange={(e) => setDrivers(e.target.value)}
            multiline
            minRows={3}
            isOptional
          />
        </Stack>
      </StandardModal>
    </Box>
  );
};

export default TieringTab;
