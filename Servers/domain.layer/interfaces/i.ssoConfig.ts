export type SSOProvider = "AzureAD" | "OIDC";

export type SsoRoleName = "Admin" | "Reviewer" | "Editor" | "Auditor";

export interface AzureADConfigData {
  client_id: string;
  client_secret: string;
  tenant_id: string;
  cloud_environment?: "AzurePublic" | "AzureGovernment";
}

export interface OidcConfigData {
  issuer_url: string;
  client_id: string;
  client_secret: string;
  display_name?: string;
  scopes?: string;
  groups_claim?: string;
  role_mappings?: Array<{ group: string; role: SsoRoleName }>;
  default_role: SsoRoleName;
}

export type SSOConfigData = AzureADConfigData | OidcConfigData;

export interface ISSOConfiguration {
  id?: number;
  organization_id: number;
  provider: SSOProvider;
  is_enabled: boolean;
  config_data: SSOConfigData;
  created_at?: Date;
  updated_at?: Date;
}
