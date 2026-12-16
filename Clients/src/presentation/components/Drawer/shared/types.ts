import { FileData } from "../../../../domain/types/File";

export type AlertVariant = "success" | "error" | "warning" | "info";

export interface DrawerAlertPayload {
  variant: AlertVariant;
  body: string;
}

export type OnAlert = (alert: DrawerAlertPayload) => void;

export interface DrawerTab {
  label: string;
  value: string;
  icon:
    | "FileText"
    | "FolderOpen"
    | "Link"
    | "MessageSquare"
    | "AlertTriangle"
    | "CheckSquare"
    | "History";
}

export interface StatusOption {
  id: string;
  name: string;
}

export interface MemberOption {
  _id: string | number;
  name: string;
  email?: string;
  surname?: string;
}

export interface LinkedRisk {
  id: number;
  risk_name: string;
  risk_level?: string;
}

export type { FileData };

/** A requirement of another framework related to the one in the drawer. */
export interface RelatedRequirement {
  framework: string;
  code: string;
  title: string;
  strength: "direct" | "partial";
  rationale: string;
}

/** Related requirements of a requirement, written for its group (principle). */
export interface RequirementRelations {
  group: string;
  items: RelatedRequirement[];
}
