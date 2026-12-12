import { apiServices } from "../../infrastructure/api/networkServices";
import CustomException from "../../infrastructure/exceptions/customException";

export interface AITrustCentreOverview {
  info?: {
    company_description_visible: boolean;
    compliance_badges_visible: boolean;
    header_color: string;
    id: number;
    intro_visible: boolean;
    resources_visible: boolean;
    subprocessor_visible: boolean;
    terms_and_contact_visible: boolean;
    title: string;
    visible: boolean;
    logo_url?: string;
  };
  intro?: {
    our_mission_text: string;
    our_mission_visible: boolean;
    our_statement_text: string;
    our_statement_visible: boolean;
    purpose_text: string;
    purpose_visible: boolean;
  };
  compliance_badges?: {
    ccpa: boolean;
    eu_ai_act: boolean;
    gdpr: boolean;
    hipaa: boolean;
    iso_27001: boolean;
    iso_42001: boolean;
    soc2_type_i: boolean;
    soc2_type_ii: boolean;
  };
  company_description?: {
    background_text: string;
    background_visible: boolean;
    compliance_doc_text: string;
    compliance_doc_visible: boolean;
    core_benefits_text: string;
    core_benefits_visible: boolean;
  };
  terms_and_contact?: {
    email_text: string;
    email_visible: boolean;
    privacy_text: string;
    privacy_visible: boolean;
    terms_text: string;
    terms_visible: boolean;
  };
  [key: string]: unknown;
}

export interface AITrustCentreResource {
  id: number;
  name: string;
  description: string;
  visible: boolean;
  file_id: number;
  file_url?: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface AITrustCentreSubprocessor {
  id: number;
  name: string;
  purpose: string;
  location: string;
  url: string;
}

export interface AITrustCentreMutationResponse {
  message?: string;
  data?: { logo?: string; message?: string } & Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Fetches the AI Trust Center overview data.
 */
export async function getAITrustCentreOverview(): Promise<
  AITrustCentreOverview & {
    data?: { overview: AITrustCentreOverview };
    overview?: AITrustCentreOverview;
  }
> {
  const response = await apiServices.get<
    AITrustCentreOverview & {
      data?: { overview: AITrustCentreOverview };
      overview?: AITrustCentreOverview;
    }
  >("/aiTrustCentre/overview");
  return response.data;
}

/**
 * Updates the AI Trust Center overview.
 *
 * @param {any} data - The AI Trust Center overview data to be updated.
 * @returns {Promise<any>} The response from the API.
 */
export async function updateAITrustCentreOverview(
  data: Partial<AITrustCentreOverview>,
): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.put<AITrustCentreMutationResponse>(
    "/aiTrustCentre/overview",
    data,
  );
  return response.data;
}

/**
 * Uploads the AI Trust Center logo.
 *
 * @param {File} logoFile - The logo file to upload.
 * @returns {Promise<any>} The response from the API.
 */
export async function uploadAITrustCentreLogo(
  logoFile: File,
): Promise<AITrustCentreMutationResponse> {
  const formData = new FormData();
  formData.append("logo", logoFile);

  const response = await apiServices.post<AITrustCentreMutationResponse>(
    "/aiTrustCentre/logo",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
}

/**
 * Deletes the AI Trust Center logo.
 *
 * @returns {Promise<any>} The response from the API.
 */
export async function deleteAITrustCentreLogo(): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.delete<AITrustCentreMutationResponse>("/aiTrustCentre/logo");
  return response.data;
}

/**
 * Creates a new AI Trust Center resource with file upload.
 *
 * @param {File} file - The file to upload.
 * @param {string} name - The name of the resource.
 * @param {string} description - The description of the resource.
 * @param {boolean} [visible=true] - Whether the resource is visible (defaults to true).
 * @returns {Promise<any>} The response from the API.
 */
export async function createAITrustCentreResource(
  file: File,
  name: string,
  description: string,
  visible: boolean = true,
): Promise<AITrustCentreMutationResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("name", name);
  formData.append("description", description);
  formData.append("visible", visible.toString());

  const response = await apiServices.post<AITrustCentreMutationResponse>(
    "/aiTrustCentre/resources",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
}

/**
 * Fetches AI Trust Center resources.
 *
 * @returns {Promise<any>} The AI Trust Center resources.
 */
export async function getAITrustCentreResources(): Promise<{
  data: {
    data?: { resources: AITrustCentreResource[] };
    resources?: AITrustCentreResource[];
  };
  resources?: AITrustCentreResource[];
}> {
  const response = await apiServices.get<{
    data: {
      data?: { resources: AITrustCentreResource[] };
      resources?: AITrustCentreResource[];
    };
    resources?: AITrustCentreResource[];
  }>("/aiTrustCentre/resources");
  return response.data;
}

/**
 * Deletes an AI Trust Center resource.
 *
 * @param {number} resourceId - The ID of the resource to delete.
 * @returns {Promise<any>} The response from the API.
 */
export async function deleteAITrustCentreResource(
  resourceId: number,
): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.delete<AITrustCentreMutationResponse>(
    `/aiTrustCentre/resources/${resourceId}`,
  );
  return response.data;
}

/**
 * Updates an AI Trust Center resource.
 *
 * @param {number} resourceId - The ID of the resource to update.
 * @param {string} name - The name of the resource.
 * @param {string} description - The description of the resource.
 * @param {boolean} visible - Whether the resource is visible.
 * @param {File} [file] - Optional file to replace the existing one.
 * @param {number} [oldFileId] - The ID of the old file to delete when replacing.
 * @returns {Promise<any>} The response from the API.
 */
export async function updateAITrustCentreResource(
  resourceId: number,
  name: string,
  description: string,
  visible: boolean,
  file?: File,
  oldFileId?: number,
): Promise<AITrustCentreMutationResponse> {
  const formData = new FormData();
  formData.append("name", name);
  formData.append("description", description);
  formData.append("visible", visible.toString());

  // Only append file if it's provided
  if (file) {
    formData.append("file", file);
  }

  // Append old file ID for deletion if provided
  if (oldFileId) {
    formData.append("delete", oldFileId.toString());
  }

  const response = await apiServices.put<AITrustCentreMutationResponse>(
    `/aiTrustCentre/resources/${resourceId}`,
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
}

/**
 * Fetches AI Trust Center subprocessors.
 *
 * @returns {Promise<any>} The AI Trust Center subprocessors.
 */
export async function getAITrustCentreSubprocessors(): Promise<{
  data: {
    data?: { subprocessors: AITrustCentreSubprocessor[] };
    subprocessors?: AITrustCentreSubprocessor[];
  };
  subprocessors?: AITrustCentreSubprocessor[];
}> {
  const response = await apiServices.get<{
    data: {
      data?: { subprocessors: AITrustCentreSubprocessor[] };
      subprocessors?: AITrustCentreSubprocessor[];
    };
    subprocessors?: AITrustCentreSubprocessor[];
  }>("/aiTrustCentre/subprocessors");
  return response.data;
}

/**
 * Creates a new AI Trust Center subprocessor.
 *
 * @param {string} name - The name of the subprocessor.
 * @param {string} purpose - The purpose of the subprocessor.
 * @param {string} location - The location of the subprocessor.
 * @param {string} url - The URL of the subprocessor.
 * @returns {Promise<any>} The response from the API.
 */
export async function createAITrustCentreSubprocessor(
  name: string,
  purpose: string,
  location: string,
  url: string,
): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.post<AITrustCentreMutationResponse>(
    "/aiTrustCentre/subprocessors",
    {
      name,
      purpose,
      location,
      url,
    },
    {
      headers: {
        "Content-Type": "application/json",
      },
    },
  );
  return response.data;
}

/**
 * Updates an AI Trust Center subprocessor.
 *
 * @param {number} subprocessorId - The ID of the subprocessor to update.
 * @param {string} name - The name of the subprocessor.
 * @param {string} purpose - The purpose of the subprocessor.
 * @param {string} location - The location of the subprocessor.
 * @param {string} url - The URL of the subprocessor.
 * @returns {Promise<any>} The response from the API.
 */
export async function updateAITrustCentreSubprocessor(
  subprocessorId: number,
  name: string,
  purpose: string,
  location: string,
  url: string,
): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.put<AITrustCentreMutationResponse>(
    `/aiTrustCentre/subprocessors/${subprocessorId}`,
    {
      name,
      purpose,
      location,
      url,
    },
    {
      headers: {
        "Content-Type": "application/json",
      },
    },
  );
  return response.data;
}

/**
 * Deletes an AI Trust Center subprocessor.
 *
 * @param {number} subprocessorId - The ID of the subprocessor to delete.
 * @returns {Promise<any>} The response from the API.
 */
export async function deleteAITrustCentreSubprocessor(
  subprocessorId: number,
): Promise<AITrustCentreMutationResponse> {
  const response = await apiServices.delete<AITrustCentreMutationResponse>(
    `/aiTrustCentre/subprocessors/${subprocessorId}`,
  );
  return response.data;
}

/**
 * Fetches the AI Trust Center logo for a specific tenant.
 *
 * @param {string} tenantId - The tenant ID to fetch the logo for.
 * @returns {Promise<any>} The logo data from the API.
 */
export interface AITrustCentreLogoResponse {
  data: {
    logo?: {
      content: ArrayBuffer | number[] | { data: number[] } | null;
      type?: string;
      mimeType?: string;
      contentType?: string;
    };
  };
}

export async function getAITrustCentreLogo(
  tenantId: string,
): Promise<AITrustCentreLogoResponse | null> {
  try {
    const response = await apiServices.get<AITrustCentreLogoResponse>(
      `/aiTrustCentre/${tenantId}/logo`,
      {
        responseType: "json",
      },
    );
    return response.data;
  } catch (error) {
    // 404 is expected when no logo has been uploaded - don't log as error
    if (
      (error instanceof CustomException &&
        ((error.response as { status?: number } | undefined)?.status === 404 ||
          error.status === 404)) ||
      (typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error as { status?: unknown }).status === 404)
    ) {
      return null;
    }
    throw error;
  }
}
