export interface RequestParams {
  routeUrl: string;
  body?: unknown;
  signal?: AbortSignal;
  authToken?: string;
  headers?: Record<string, string | undefined>;
  /** Skip the global error toast; the caller shows its own message. */
  suppressGlobalErrorToast?: boolean;
}

export interface GetRequestParams extends RequestParams {
  responseType?: "json" | "blob";
}
