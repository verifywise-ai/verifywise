import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  listLLMKeyModels,
  listStoredLLMKeyModels,
  type LLMKeyModelList,
  type LLMKeyModelsBody,
} from "../repository/llmKeys.repository";
import { LLM_KEY_MODELS_QUERY_KEY } from "../constants/llmKeyQueries";

/** How long the form waits after the last change to the key or URL. */
export const LLM_KEY_MODELS_DEBOUNCE_MS = 600;

/**
 * What to list: a key typed into the form (`new`), or a saved key whose key
 * field was left empty (`stored`, listed with the key the server holds).
 */
export type LLMKeyModelsInput =
  { kind: "new"; body: LLMKeyModelsBody } | { kind: "stored"; id: string };

export type LLMKeyModelsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; list: LLMKeyModelList; resultId: number }
  | { status: "error"; error: unknown; resultId: number };

interface SettledInput {
  signature: string;
  input: LLMKeyModelsInput;
  id: number;
}

// One counter for every form on the page, so two forms never share a query.
let nextRequestId = 0;

/**
 * The chat models a key can use, for the LLM keys form.
 *
 * A typed key is listed 600 ms after it last changed; a saved key at once.
 * Each settled input gets its own query id, so the key itself is never part
 * of a query key, and a list is only returned while it still matches the
 * input it was asked for: a late answer for an earlier key or provider is
 * never shown.
 */
export function useLLMKeyModels(input: LLMKeyModelsInput | null): LLMKeyModelsState {
  const signature = input ? JSON.stringify(input) : null;
  const inputRef = useRef(input);
  const [settled, setSettled] = useState<SettledInput | null>(null);

  useEffect(() => {
    inputRef.current = input;
  });

  useEffect(() => {
    const current = inputRef.current;
    if (!signature || !current) {
      setSettled(null);
      return undefined;
    }
    const delay = current.kind === "stored" ? 0 : LLM_KEY_MODELS_DEBOUNCE_MS;
    const timeoutId = setTimeout(() => {
      nextRequestId += 1;
      setSettled({ signature, input: current, id: nextRequestId });
    }, delay);
    return () => clearTimeout(timeoutId);
  }, [signature]);

  const isCurrent = !!settled && settled.signature === signature;

  const query = useQuery({
    queryKey: [...LLM_KEY_MODELS_QUERY_KEY, settled?.id ?? 0],
    queryFn: ({ signal }) => {
      const asked = settled!.input;
      return asked.kind === "stored"
        ? listStoredLLMKeyModels({ id: asked.id, signal })
        : listLLMKeyModels({ body: asked.body, signal });
    },
    enabled: isCurrent,
    // A refusal or "could not reach" fails the same way again, and every
    // try calls the provider.
    retry: false,
    // The answer belongs to one input: never cached past the form using it.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (!signature) return { status: "idle" };
  if (!isCurrent) return { status: "loading" };
  if (query.isError) return { status: "error", error: query.error, resultId: settled.id };
  if (query.isSuccess) return { status: "ready", list: query.data, resultId: settled.id };
  return { status: "loading" };
}
