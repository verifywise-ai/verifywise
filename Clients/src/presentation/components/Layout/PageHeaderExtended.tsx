import { Stack, Box } from "@mui/material";
import { PageBreadcrumbs } from "../breadcrumbs/PageBreadcrumbs";
import HelperIcon from "../HelperIcon";
import { PageHeader } from "./PageHeader";
import TipBox from "../TipBox";
import { pageHeaderSummaryCardsStyle } from "./style";
import { PageHeaderExtendedProps } from "src/presentation/types/interfaces/i.header";

export function PageHeaderExtended({
  title,
  description,
  helpArticlePath,
  warningBanner,
  tipBoxEntity,
  summaryCards,
  summaryCardsJoyrideId,
  children,
  alert,
  loadingToast,
  titleFontFamily,
  breadcrumbItems,
  actionButton = null,
  backButton,
}: PageHeaderExtendedProps) {
  return (
    <Stack
      className="vwhome"
      sx={{
        gap: 0,
      }}
    >
      <PageBreadcrumbs items={breadcrumbItems} sx={{ "mb": 0, "& > hr": { mb: 0 } }} />

      {backButton && (
        <Box sx={{ display: "flex", justifyContent: "flex-start", mt: "16px" }}>{backButton}</Box>
      )}

      <Box sx={{ mt: backButton ? "8px" : "16px" }}>
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <PageHeader
            title={title}
            description={description}
            titleFontFamily={titleFontFamily}
            rightContent={
              helpArticlePath ? (
                <HelperIcon articlePath={helpArticlePath} size="small" />
              ) : undefined
            }
          />
          {actionButton && <Box sx={{ flexShrink: 0 }}>{actionButton}</Box>}
        </Stack>
      </Box>

      {/* Alerts/toasts rendered outside the gap Stack so they don't affect layout */}
      {alert}
      {loadingToast}

      {warningBanner && <Box sx={{ mt: "18px" }}>{warningBanner}</Box>}

      {(tipBoxEntity || summaryCards) && (
        <Stack
          sx={{
            gap: "18px",
            mt: "18px",
          }}
        >
          {tipBoxEntity && <TipBox entityName={tipBoxEntity} />}
          {summaryCards && (
            <Box data-joyride-id={summaryCardsJoyrideId} sx={pageHeaderSummaryCardsStyle}>
              {summaryCards}
            </Box>
          )}
        </Stack>
      )}
      <Stack
        sx={{
          gap: "16px",
          mt: "16px",
        }}
      >
        {children}
      </Stack>
    </Stack>
  );
}
