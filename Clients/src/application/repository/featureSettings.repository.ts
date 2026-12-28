import type { AxiosRequestConfig } from "axios";
import CustomAxios from "../../infrastructure/api/customAxios";

export interface FeatureSettings {
  id: number;
  lifecycle_enabled: boolean;
  audit_ledger_enabled: boolean;
  /** Whoever created, last edited, last renamed or submitted a skill version may not approve it. */
  skill_second_approver_required: boolean;
  updated_at: string;
  updated_by: number | null;
}

export type FeatureSettingsUpdate = Partial<
  Pick<
    FeatureSettings,
    "lifecycle_enabled" | "audit_ledger_enabled" | "skill_second_approver_required"
  >
>;

export async function getFeatureSettings(): Promise<FeatureSettings> {
  const response = await CustomAxios.get("/feature-settings");
  return response.data.data;
}

export async function updateFeatureSettings(
  settings: FeatureSettingsUpdate,
  options?: AxiosRequestConfig,
): Promise<FeatureSettings> {
  const response = await CustomAxios.patch(
    "/feature-settings",
    settings,
    ...(options ? [options] : []),
  );
  return response.data.data;
}
