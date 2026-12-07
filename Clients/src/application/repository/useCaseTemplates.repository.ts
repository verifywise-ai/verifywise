import { apiServices } from "../../infrastructure/api/networkServices";
import type { HighRiskRole } from "../../domain/enums/highRiskRole.enum";

/** A built-in template for the "Create use case" form. Text is English; translate with t(). */
export interface UseCaseTemplate {
  id: string;
  name: string;
  description: string;
  goal: string;
  target_industry: string;
  /** A classification name, as a use case stores it ("High risk", ...). */
  ai_risk_classification: string;
  risk_classification_reason: string;
  high_risk_roles: HighRiskRole[];
  frameworks: Array<{ id: number; name: string }>;
  likely_risks: Array<{ source: "mit" | "ibm"; id: number; title: string }>;
}

const ROUTE = "/v1/use-case-templates";

export async function getUseCaseTemplates(): Promise<UseCaseTemplate[]> {
  const response = await apiServices.get(ROUTE);
  return (response.data as { data: UseCaseTemplate[] }).data;
}
