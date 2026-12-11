import { Fragment } from "react";
import {
  Stack,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import { useNavigate } from "react-router";
import singleTheme from "../../../../themes/v1SingleTheme";
import Chip from "../../../../components/Chip";
import { VWLink } from "../../../../components/Link";
import CustomizableSkeleton from "../../../../components/Skeletons";
import { useTranslation } from "../../../../../application/hooks/useTranslation";
import useUsers from "../../../../../application/hooks/useUsers";
import { useUseCaseLinkedEntityRisks } from "../../../../../application/hooks/useUseCaseLinkedEntityRisks";
import type { UseCaseLinkedEntityRisk } from "../../../../../domain/types/useCaseLinkedEntityRisk";

const COLUMNS = ["Risk", "Origin", "Level", "Owner"];

/** Where the origin's record opens, and the label that names its kind. */
const ORIGINS: Record<
  UseCaseLinkedEntityRisk["origin_type"],
  { label: string; path: (id: number) => string }
> = {
  model: { label: "From model:", path: (id) => `/model-inventory?modelId=${id}` },
  vendor: { label: "From vendor:", path: (id) => `/vendors?vendorId=${id}` },
};

const noteSx = { fontSize: 13, color: "text.secondary" };

/**
 * Vendor risks store "High risk", model risks "High". Both are shown the
 * model way so the column reads one way; "No risk" stays, as "No" alone
 * says nothing. The level chip colours both spellings the same.
 */
const levelLabel = (level: string): string =>
  level === "No risk" ? level : level.replace(/ risk$/, "");

/** The server's names for a risk with none of its own; only these are translated. */
const UNTITLED = new Set(["Untitled model risk", "Untitled vendor risk"]);

/** A vendor risk is named by its description, which can run to paragraphs. */
const riskNameSx = {
  fontSize: 13,
  color: "text.primary",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
  overflowWrap: "anywhere",
};

/**
 * The risks of the models and vendors linked to this use case, under the use
 * case's own risks. Read-only: they are edited on the Model inventory and
 * Vendors pages. A risk that is already the confirmed parent of one of this
 * use case's risks names that risk, so the two lists can be read together.
 */
const LinkedEntityRisks = ({ projectId }: { projectId: number }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { users } = useUsers();
  const { data, isLoading, isError, isSuccess } = useUseCaseLinkedEntityRisks(projectId);
  const risks = data?.risks ?? [];

  const ownerName = (ownerId: number | null) => {
    const owner = users.find((user) => user.id === ownerId);
    return owner ? `${owner.name} ${owner.surname}`.trim() : "-";
  };

  return (
    <Stack sx={{ gap: "8px", mb: "40px" }} data-testid="linked-entity-risks">
      <Typography component="h2" sx={{ fontSize: 16, fontWeight: 600, color: "text.primary" }}>
        {t("Risks from linked models and vendors")}
      </Typography>
      <Typography sx={noteSx}>
        {t(
          "Shown because these models and vendors are linked to this use case. Edit them on the Model inventory and Vendors pages.",
        )}
      </Typography>

      {isLoading && <CustomizableSkeleton variant="rectangular" width="100%" height={120} />}

      {/* A failed refresh keeps the rows already read, so the error shows only without them. */}
      {isError && risks.length === 0 && (
        <Typography role="alert" sx={noteSx}>
          {t("The risks of linked models and vendors couldn't be loaded.")}
        </Typography>
      )}

      {isSuccess && risks.length === 0 && (
        <Typography sx={noteSx}>
          {t("No risks on the models and vendors linked to this use case.")}
        </Typography>
      )}

      {risks.length > 0 && (
        <TableContainer sx={{ overflowX: "auto", mt: "8px" }}>
          <Table sx={singleTheme.tableStyles.primary.frame}>
            <TableHead
              sx={{ backgroundColor: singleTheme.tableStyles.primary.header.backgroundColors }}
            >
              <TableRow sx={singleTheme.tableStyles.primary.header.row}>
                {COLUMNS.map((column) => (
                  <TableCell key={column} sx={singleTheme.tableStyles.primary.header.cell}>
                    {t(column)}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {risks.map((risk) => {
                const origin = ORIGINS[risk.origin_type];
                return (
                  <TableRow
                    key={`${risk.origin_type}-${risk.risk_id}`}
                    sx={singleTheme.tableStyles.primary.body.row}
                  >
                    <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                      <Typography sx={riskNameSx} title={risk.risk_name}>
                        {UNTITLED.has(risk.risk_name) ? t(risk.risk_name) : risk.risk_name}
                      </Typography>
                      {risk.linked_risks.length > 0 && (
                        <Typography sx={{ ...noteSx, mt: "4px" }}>
                          {t("Linked to:")}{" "}
                          {risk.linked_risks.map((linked, index) => (
                            <Fragment key={linked.id}>
                              {index > 0 && ", "}
                              <VWLink
                                onClick={() => navigate(`/risk-management?riskId=${linked.id}`)}
                              >
                                {linked.risk_name}
                              </VWLink>
                            </Fragment>
                          ))}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                      {t(origin.label)}{" "}
                      <VWLink onClick={() => navigate(origin.path(risk.origin_id))}>
                        {risk.origin_name}
                      </VWLink>
                    </TableCell>
                    <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                      {risk.risk_level ? <Chip label={levelLabel(risk.risk_level)} /> : "-"}
                    </TableCell>
                    <TableCell sx={singleTheme.tableStyles.primary.body.cell}>
                      {ownerName(risk.owner_id)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
};

export default LinkedEntityRisks;
