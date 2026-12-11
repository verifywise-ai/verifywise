/** A risk of a model or vendor linked to a use case, listed under the use case's own risks. */
export interface UseCaseLinkedEntityRisk {
  origin_type: "model" | "vendor";
  /** The model inventory or vendor id. */
  origin_id: number;
  origin_name: string;
  risk_id: number;
  risk_name: string;
  /** The entity's own scale: Low to Critical for a model, "… risk" labels for a vendor. */
  risk_level: string | null;
  owner_id: number | null;
  /** The risks of this use case that have this risk as their confirmed parent. */
  linked_risks: { id: number; risk_name: string }[];
}

export interface UseCaseLinkedEntityRisks {
  count: number;
  risks: UseCaseLinkedEntityRisk[];
}
