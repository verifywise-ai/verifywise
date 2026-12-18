import { getAITrustCentrePublicResource } from "../repository/aiTrustCentre.repository";

export const downloadResource = async (resourceId: string, tenantHash: string): Promise<void> => {
  try {
    if (!tenantHash) {
      console.error("Tenant hash not found in token");
      return;
    }

    const blob = await getAITrustCentrePublicResource(tenantHash, resourceId);

    // Create a download link
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `resource-${resourceId}.pdf`; // Set the filename

    // Append to the document, click, and remove
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Clean up the URL object
    window.URL.revokeObjectURL(downloadUrl);
  } catch (error) {
    console.error("Error downloading resource:", error);
    // You might want to show a user-friendly error message here
  }
};
