import { apiServices } from "../../infrastructure/api/networkServices";

export interface AuditLogFilters {
  state?: string;
  tool?: string;
  user?: number;
  actorType?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogRow {
  id: string | number;
  action: string;
  tool?: string;
  state?: string;
  actor_type?: string;
  created_at?: string;
  [key: string]: unknown;
}

export interface AuditLogPage {
  rows: AuditLogRow[];
  total: number;
}

export interface AuditAnalytics {
  summary: Record<string, number | undefined>;
  byState: Array<{ state: string; count: number }>;
  byCategory: Array<{ category: string; count: number }>;
  dailyVolume: Array<{ date: string; count: number }>;
}

export interface AuditTrailEntry {
  id: string | number;
  action?: string;
  step?: string;
  created_at?: string;
  [key: string]: unknown;
}

export async function getAuditLog(filters?: AuditLogFilters): Promise<AuditLogPage> {
  const params = new URLSearchParams();
  if (filters?.state) params.set("state", filters.state);
  if (filters?.tool) params.set("tool", filters.tool);
  if (filters?.user) params.set("user", String(filters.user));
  if (filters?.actorType) params.set("actorType", filters.actorType);
  if (filters?.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) params.set("dateTo", filters.dateTo);
  if (filters?.limit) params.set("limit", String(filters.limit));
  if (filters?.offset) params.set("offset", String(filters.offset));

  const response = await apiServices.get<AuditLogPage | { data: AuditLogPage }>(
    `/ai-audit/log?${params.toString()}`,
  );
  return (response.data as { data?: AuditLogPage })?.data || (response.data as AuditLogPage);
}

export async function getActionAuditTrail(actionId: string): Promise<AuditTrailEntry[]> {
  const response = await apiServices.get<AuditTrailEntry[] | { data: AuditTrailEntry[] }>(
    `/ai-audit/log/${actionId}`,
  );
  return (
    (response.data as { data?: AuditTrailEntry[] })?.data || (response.data as AuditTrailEntry[])
  );
}

export async function getAuditAnalytics(
  dateFrom?: string,
  dateTo?: string,
): Promise<Partial<AuditAnalytics>> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);

  const response = await apiServices.get<
    Partial<AuditAnalytics> | { data: Partial<AuditAnalytics> }
  >(`/ai-audit/analytics?${params.toString()}`);
  return (
    (response.data as { data?: Partial<AuditAnalytics> })?.data ||
    (response.data as Partial<AuditAnalytics>)
  );
}

export async function exportAuditLog(format: "csv" | "json", dateFrom?: string, dateTo?: string) {
  const params = new URLSearchParams();
  params.set("format", format);
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);

  if (format === "csv") {
    const response = await apiServices.get<Blob>(`/ai-audit/export?${params.toString()}`, {
      responseType: "blob",
    });
    const blob = new Blob([response.data], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-audit-log.csv";
    a.click();
    window.URL.revokeObjectURL(url);
    return;
  }

  const response = await apiServices.get<unknown>(`/ai-audit/export?${params.toString()}`);
  return (response.data as { data?: unknown })?.data || response.data;
}
