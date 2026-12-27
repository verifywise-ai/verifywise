import { useQuery } from "@tanstack/react-query";
import { getRawPromptStoreStatus } from "../repository/rawPrompts.repository";

export const RAW_PROMPT_STORE_QUERY_KEY = ["raw-prompt-store-status"] as const;

/** The list of stored prompts, without their text: a prompt is never a query. */
export const ORIGINAL_PROMPTS_QUERY_KEY = ["original-prompts"] as const;

/** Whether the organization keeps original prompts. Read again on every visit. */
export const useRawPromptStoreStatus = () =>
  useQuery({
    queryKey: RAW_PROMPT_STORE_QUERY_KEY,
    queryFn: ({ signal }) => getRawPromptStoreStatus(signal),
    retry: false,
    staleTime: 0,
  });
