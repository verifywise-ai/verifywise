/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useRef } from "react";
import { Box, Stack, Typography, Button as MUIButton, CircularProgress } from "@mui/material";
import CustomizableSkeleton from "../../../components/Skeletons";
import Alert from "../../../components/Alert";
import { handleAlert } from "../../../../application/tools/alertUtils";
import { AlertProps } from "../../../types/alert.types";
import { useStyles } from "./styles";
import Field from "../../../components/Inputs/Field";
import { ButtonToggle } from "../../../components/button-toggle";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { Save as SaveIcon, AlertTriangle, RotateCcw } from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import {
  useAITrustCentreOverviewQuery,
  useAITrustCentreOverviewMutation,
} from "../../../../application/hooks/useAITrustCentreOverviewQuery";
import {
  uploadAITrustCentreLogo,
  deleteAITrustCentreLogo,
} from "../../../../application/repository/aiTrustCentre.repository";
import { useCan } from "../../../../application/hooks/useCan";
import { extractUserToken } from "../../../../application/tools/extractToken";
import { getAuthToken } from "../../../../application/redux/auth/getAuthToken";
import { useLogoFetch } from "../../../../application/hooks/useLogoFetch";
import { brand, text, background, palette as vwPalette, radiusPx } from "../../../themes/palette";

const AITrustCenterSettings: React.FC = () => {
  // Every write under /aiTrustCentre needs organization.admin on the server.
  const canEdit = useCan("organization.admin");
  const styles = useStyles();
  const { fetchLogoAsBlobUrl } = useLogoFetch();
  const {
    data: overviewData,
    isLoading: loading,
    error,
    refetch,
  } = useAITrustCentreOverviewQuery();
  const updateOverviewMutation = useAITrustCentreOverviewMutation();
  const [alert, setAlert] = React.useState<AlertProps | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = React.useState(false);
  const [originalData, setOriginalData] = React.useState<any>(null);
  const [formData, setFormData] = React.useState<any>(null);
  const [logoUploading, setLogoUploading] = React.useState(false);
  const [logoLoading, setLogoLoading] = React.useState(false);
  const [logoRemoving, setLogoRemoving] = React.useState(false);
  const [logoLoadError, setLogoLoadError] = React.useState(false);
  const [isRemoveLogoModalOpen, setIsRemoveLogoModalOpen] = React.useState(false);
  const [selectedLogoPreview, setSelectedLogoPreview] = React.useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Handle logo load error
  const handleLogoError = React.useCallback(() => {
    setLogoLoadError(true);
    console.warn("Logo failed to load, displaying placeholder");
  }, []);

  // Handle logo load success
  const handleLogoLoad = React.useCallback(() => {
    setLogoLoadError(false);
  }, []);

  // Process overview data and fetch logo when data is available
  React.useEffect(() => {
    if (overviewData) {
      const processData = async () => {
        // Always check if a logo exists for this tenant
        const authToken = getAuthToken();
        const tokenData = extractUserToken(authToken);
        const tenantId = tokenData?.tenantId;

        if (tenantId) {
          setLogoLoading(true);
          setLogoLoadError(false); // Reset error state
          try {
            const logoBlobUrl = await fetchLogoAsBlobUrl(tenantId);
            if (logoBlobUrl) {
              // Logo exists, update the overview data
              const updatedData = {
                ...overviewData,
                info: {
                  ...overviewData.info,
                  logo_url: logoBlobUrl,
                },
              };
              setLogoLoadError(false); // Reset error state
              setFormData(updatedData);
              setOriginalData(updatedData);
            } else {
              // No logo found, use the original data (this is not an error)
              setLogoLoadError(false);
              setFormData(overviewData);
              setOriginalData(overviewData);
            }
          } catch (_error) {
            // Logo fetch failed - this could be a network error or no logo exists
            setLogoLoadError(false);
            // Use the original data even if logo fetch fails
            setFormData(overviewData);
            setOriginalData(overviewData);
          } finally {
            setLogoLoading(false);
          }
        } else {
          // No tenant ID, use the original data
          setFormData(overviewData);
          setOriginalData(overviewData);
        }
      };

      processData();
    }
  }, [overviewData]);

  React.useEffect(() => {
    if (formData && originalData) {
      // Create copies without logo_url to exclude logo changes from unsaved changes
      const formDataWithoutLogo = {
        ...formData,
        info: formData.info
          ? {
              ...formData.info,
              logo_url: undefined,
            }
          : undefined,
      };

      const originalDataWithoutLogo = {
        ...originalData,
        info: originalData.info
          ? {
              ...originalData.info,
              logo_url: undefined,
            }
          : undefined,
      };

      const hasChanges =
        JSON.stringify(formDataWithoutLogo) !== JSON.stringify(originalDataWithoutLogo);
      setHasUnsavedChanges(hasChanges);
    }
  }, [formData, originalData]);

  // Cleanup function to revoke object URLs when component unmounts
  React.useEffect(() => {
    return () => {
      if (selectedLogoPreview) {
        URL.revokeObjectURL(selectedLogoPreview);
      }
      // Also revoke the logo URL if it's a Blob URL
      if (formData?.info?.logo_url && formData.info.logo_url.startsWith("blob:")) {
        URL.revokeObjectURL(formData.info.logo_url);
      }
    };
  }, [selectedLogoPreview, formData?.info?.logo_url]);

  // Generic handler for form field changes
  const handleFieldChange = (section: string, field: string, value: boolean | string) => {
    setFormData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        [section]: {
          ...prev[section],
          [field]: value,
        },
      };
    });
  };

  const showToast = (variant: AlertProps["variant"], body: string, timeout = 4000) => {
    handleAlert({ variant, body, setAlert, alertTimeout: timeout });
  };

  const showLogoError = (body: string) => {
    showToast("error", body, 6000);
    if (selectedLogoPreview) {
      URL.revokeObjectURL(selectedLogoPreview);
      setSelectedLogoPreview(null);
    }
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validate file type first
      if (!file.type.startsWith("image/")) {
        showLogoError("Please select a valid image file");
        return;
      }

      // Validate file size (max 5MB)
      if (file.size > 5 * 1024 * 1024) {
        showLogoError("File size must be less than 5MB");
        return;
      }

      // Create preview URL for the selected file
      const previewUrl = URL.createObjectURL(file);
      setSelectedLogoPreview(previewUrl);
      setAlert(null);

      // Upload the file
      setLogoUploading(true);

      try {
        const response = await uploadAITrustCentreLogo(file);

        // Update the form data with the new logo URL if provided in response
        if (response?.data?.logo) {
          // Get tenant ID from JWT token
          const authToken = getAuthToken();
          const tokenData = extractUserToken(authToken);
          const tenantId = tokenData?.tenantId;

          if (tenantId) {
            // Clear any existing logo URL before setting new one
            if (formData?.info?.logo_url && formData.info.logo_url.startsWith("blob:")) {
              URL.revokeObjectURL(formData.info.logo_url);
            }

            // Add a small delay to ensure the upload is processed
            await new Promise((resolve) => setTimeout(resolve, 500));

            // Fetch the logo and convert to Blob URL
            const logoBlobUrl = await fetchLogoAsBlobUrl(tenantId);

            if (logoBlobUrl) {
              const updatedFormData = {
                ...formData,
                info: {
                  ...formData?.info,
                  logo_url: logoBlobUrl,
                },
              };
              setLogoLoadError(false); // Reset error state
              setFormData(updatedFormData);
              setOriginalData(updatedFormData);
            } else {
              showLogoError("Failed to load uploaded logo. Please try again.");
            }
          } else {
            console.error("Could not extract tenant ID from token");
            showLogoError("Failed to get tenant information");
          }
        }
        // else: Logo was returned directly in response, no additional fetch needed

        // Clear the preview since we now have the uploaded URL
        if (selectedLogoPreview) {
          URL.revokeObjectURL(selectedLogoPreview);
        }
        setSelectedLogoPreview(null);

        showToast("success", response?.data?.message || "Company logo uploaded successfully");
      } catch (error: any) {
        console.error("Error uploading logo:", error);
        showLogoError(error.message || "Failed to upload logo");
        // Clear the preview on error
        if (selectedLogoPreview) {
          URL.revokeObjectURL(selectedLogoPreview);
        }
        setSelectedLogoPreview(null);
      } finally {
        setLogoUploading(false);
        // Clear the file input
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    }
  };

  const handleRemoveLogo = async () => {
    setIsRemoveLogoModalOpen(true);
  };

  const handleRemoveLogoCancel = () => {
    setIsRemoveLogoModalOpen(false);
  };

  const handleRemoveLogoConfirm = async () => {
    setLogoRemoving(true);
    try {
      // Call the delete logo API
      await deleteAITrustCentreLogo();

      // Clear the logo URL from form data
      const updatedFormData = {
        ...formData,
        info: {
          ...formData?.info,
          logo_url: null,
        },
      };

      setFormData(updatedFormData);
      setOriginalData(updatedFormData);
      setLogoLoadError(false); // Reset error state

      // Clear any preview
      if (selectedLogoPreview) {
        URL.revokeObjectURL(selectedLogoPreview);
        setSelectedLogoPreview(null);
      }

      // Also revoke the current logo URL if it's a Blob URL
      if (formData?.info?.logo_url && formData.info.logo_url.startsWith("blob:")) {
        URL.revokeObjectURL(formData.info.logo_url);
      }

      setIsRemoveLogoModalOpen(false);
      showToast("success", "Logo removed successfully");
    } catch (error) {
      console.error("Error removing logo:", error);
      showLogoError("Failed to remove logo. Please try again.");
    } finally {
      setLogoRemoving(false);
    }
  };

  const handleSave = async () => {
    if (!formData) return;

    // Check if logo exists
    if (!formData?.info?.logo_url) {
      showLogoError("Company logo is required before saving");
      return;
    }

    try {
      const dataToSave = {
        intro: formData.intro,
        compliance_badges: formData.compliance_badges,
        company_description: formData.company_description,
        terms_and_contact: formData.terms_and_contact,
        info: formData.info,
      };
      await updateOverviewMutation.mutateAsync(dataToSave);

      setOriginalData({ ...formData });
      setHasUnsavedChanges(false);
      showToast("success", "Settings saved successfully");
    } catch (error) {
      console.error("Save failed:", error);
    }
  };

  // Show loading state while data is being fetched
  if (loading || !formData) {
    return <CustomizableSkeleton variant="rectangular" width="100%" height={400} />;
  }

  // Show error state if there's an error
  if (error) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          py: 8,
        }}
      >
        <EmptyState
          icon={AlertTriangle}
          message="Error loading AI Trust Center settings. Please try again."
        >
          <CustomizableButton
            variant="contained"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={() => refetch()}
          />
        </EmptyState>
      </Box>
    );
  }

  return (
    <Box sx={styles.root}>
      <Box component="fieldset" disabled={!canEdit} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
        {/* Appearance Card */}
        <Box sx={styles.card}>
          <Typography sx={styles.sectionTitle}>Appearance</Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "220px 1fr",
              rowGap: "25px",
              columnGap: "250px",
              alignItems: "center",
              mt: 2,
            }}
          >
            {/* Company Logo Row */}
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>Company logo</Typography>
              <Typography sx={{ fontSize: 12, color: vwPalette.text.accent, whiteSpace: "nowrap" }}>
                This logo will be shown in the AI Trust Center page
              </Typography>
            </Box>
            <Stack>
              <Box
                sx={{
                  gap: 1,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Box
                  sx={{
                    "width": 120,
                    "height": 60,
                    "display": "flex",
                    "alignItems": "center",
                    "justifyContent": "center",
                    "borderRadius": radiusPx.sm,
                    "border": `2px dashed ${vwPalette.border.light}`,
                    "backgroundColor": vwPalette.background.alt,
                    "position": "relative",
                    "overflow": "hidden",
                    "&:hover": {
                      borderColor: vwPalette.border.dark,
                      backgroundColor: `${background.surface}`,
                    },
                  }}
                >
                  {logoUploading || logoLoading ? (
                    <CircularProgress size={24} />
                  ) : selectedLogoPreview ? (
                    <Box
                      component="img"
                      src={selectedLogoPreview}
                      alt="Selected Logo Preview"
                      onError={handleLogoError}
                      onLoad={handleLogoLoad}
                      sx={{
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain",
                        borderRadius: 1,
                        display: logoLoadError ? "none" : "block",
                      }}
                    />
                  ) : formData?.info?.logo_url && !logoLoadError ? (
                    <Box
                      component="img"
                      src={formData.info.logo_url}
                      alt="Company Logo"
                      onError={handleLogoError}
                      onLoad={handleLogoLoad}
                      sx={{
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain",
                        borderRadius: 1,
                      }}
                    />
                  ) : (
                    <Box
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 1,
                      }}
                    >
                      <Box
                        sx={{
                          width: 24,
                          height: 24,
                          borderRadius: "50%",
                          backgroundColor: vwPalette.border.light,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Typography
                          sx={{ fontSize: 12, color: vwPalette.text.tertiary, fontWeight: 600 }}
                        >
                          L
                        </Typography>
                      </Box>
                      <Typography
                        sx={{ fontSize: 10, color: vwPalette.text.accent, textAlign: "center" }}
                      >
                        {logoLoadError ? "Failed to load logo" : "Logo"}
                      </Typography>
                    </Box>
                  )}
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <MUIButton
                    variant="outlined"
                    component="label"
                    sx={styles.replaceButton}
                    disabled={logoUploading || logoLoading}
                  >
                    {logoUploading ? (
                      <>
                        <CircularProgress size={16} sx={{ mr: 1 }} />
                        Uploading...
                      </>
                    ) : logoLoading ? (
                      <>
                        <CircularProgress size={16} sx={{ mr: 1 }} />
                        Loading...
                      </>
                    ) : (
                      "Replace"
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/gif,image/svg+xml"
                      hidden
                      ref={fileInputRef}
                      onChange={handleLogoChange}
                    />
                  </MUIButton>
                  <MUIButton
                    variant="outlined"
                    sx={styles.removeButton}
                    onClick={handleRemoveLogo}
                    disabled={
                      logoRemoving ||
                      logoUploading ||
                      logoLoading ||
                      (!selectedLogoPreview && !formData?.info?.logo_url)
                    }
                  >
                    {logoRemoving ? (
                      <>
                        <CircularProgress size={16} sx={{ mr: 1 }} />
                        Removing...
                      </>
                    ) : (
                      "Remove"
                    )}
                  </MUIButton>
                </Box>
              </Box>
              <Stack direction="row" sx={{ display: "flex", alignItems: "center", gap: 2, mt: 1 }}>
                <Typography
                  sx={{
                    fontSize: 11,
                    color: vwPalette.text.tertiary,
                    textAlign: "left",
                    lineHeight: 1.4,
                  }}
                >
                  Recommended: 240×120px • Max size: 5MB • Formats: PNG, JPG, GIF, SVG
                </Typography>
              </Stack>
            </Stack>

            {/* Header Color Row */}
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>Header color</Typography>
              <Typography sx={{ fontSize: 12, color: vwPalette.text.accent, whiteSpace: "nowrap" }}>
                Select or customize your top header color
              </Typography>
            </Box>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                position: "relative",
              }}
            >
              <Typography sx={styles.customColorLabel}>Custom color:</Typography>
              <input
                type="text"
                value={formData?.info?.header_color}
                onChange={(e) => handleFieldChange("info", "header_color", e.target.value)}
                style={styles.customColorInput}
              />
              {/* Color picker input positioned to the right and down */}
              <input
                type="color"
                value={formData?.info?.header_color || `${text.black}`}
                onChange={(e) => handleFieldChange("info", "header_color", e.target.value)}
                style={{
                  position: "absolute",
                  top: "40px",
                  left: "200px",
                  opacity: 0,
                  width: "1px",
                  height: "1px",
                  border: "none",
                  padding: 0,
                  margin: 0,
                  overflow: "hidden",
                  clip: "rect(0, 0, 0, 0)",
                  whiteSpace: "nowrap",
                }}
                id="color-picker"
              />
              {/* Clickable color circle that triggers color picker */}
              <Box
                sx={{
                  ...styles.customColorCircle(formData?.info?.header_color),
                  "cursor": "pointer",
                  "&:hover": {
                    transform: "scale(1.05)",
                    transition: "transform 0.2s ease",
                  },
                }}
                onClick={() => document.getElementById("color-picker")?.click()}
              />
            </Box>

            {/* Trust Center Title Row */}
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>Trust center title</Typography>
              <Typography sx={{ fontSize: 12, color: vwPalette.text.accent, whiteSpace: "nowrap" }}>
                This title will be shown in the AI Trust Center page
              </Typography>
            </Box>
            <Field
              placeholder="Company's AI Trust Center"
              value={formData?.info?.title}
              onChange={(e) => handleFieldChange("info", "title", e.target.value)}
              width={340}
            />
          </Box>
        </Box>

        {/* Visibility Card */}
        <Box sx={styles.card}>
          <Box sx={{ mb: 3 }}>
            <Typography sx={styles.sectionTitle}>Visibility</Typography>
          </Box>
          <ButtonToggle
            options={[
              { label: "Published", value: "published" },
              { label: "Unpublished", value: "unpublished" },
            ]}
            value={formData?.info?.visible ? "published" : "unpublished"}
            onChange={(value) => handleFieldChange("info", "visible", value === "published")}
          />
        </Box>
      </Box>

      {/* Save Button Row */}
      {canEdit && (
        <Stack>
          <CustomizableButton
            sx={{
              ...styles.saveButton,
              backgroundColor: hasUnsavedChanges ? `${brand.primary}` : vwPalette.border.dark,
              border: `1px solid ${hasUnsavedChanges ? vwPalette.brand.primary : vwPalette.border.dark}`,
            }}
            icon={<SaveIcon size={16} />}
            variant="contained"
            onClick={handleSave}
            isDisabled={!hasUnsavedChanges}
            text="Save"
          />
        </Stack>
      )}

      {alert && (
        <Alert
          variant={alert.variant}
          title={alert.title}
          body={alert.body}
          isToast={true}
          onClick={() => setAlert(null)}
        />
      )}

      {/* Remove Logo Confirmation Modal */}
      {isRemoveLogoModalOpen && (
        <ConfirmationModal
          title="Confirm logo removal"
          body={
            <Typography
              sx={{
                fontSize: 13,
              }}
            >
              Are you sure you want to remove the company logo? This action cannot be undone.
            </Typography>
          }
          cancelText="Cancel"
          proceedText={logoRemoving ? "Removing..." : "Remove"}
          onCancel={handleRemoveLogoCancel}
          onProceed={handleRemoveLogoConfirm}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          TitleFontSize={0}
        />
      )}
    </Box>
  );
};

export default AITrustCenterSettings;
