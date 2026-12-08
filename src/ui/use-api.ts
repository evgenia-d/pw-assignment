"use client";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { requestJson } from "./api-client";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; data: T };

/**
 * GETs a tab's one API call. `refreshKey` changing (a run finished) refetches; data already shown stays
 * on screen meanwhile, so a refresh never flashes the loading state. A new `url` (the overlay's model
 * switcher) is another resource: it shows loading until its own response, never the previous one's data.
 */
export function useApi<T>(url: string, schema: z.ZodType<T>, refreshKey: unknown = 0): ApiState<T> & { retry: () => void } {
  const [state, setState] = useState<{ url: string; state: ApiState<T> }>({ url, state: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestJson(url, schema, { signal: controller.signal }).then(
      (data) => {
        setState({ url, state: { status: "ok", data } });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ url, state: { status: "error", message: error instanceof Error ? error.message : "Something went wrong." } });
      },
    );
    return () => {
      controller.abort();
    };
  }, [url, schema, refreshKey, attempt]);

  const retry = useCallback(() => {
    setState({ url, state: { status: "loading" } });
    setAttempt((n) => n + 1);
  }, [url]);

  const shown: ApiState<T> = state.url === url ? state.state : { status: "loading" };
  return { ...shown, retry };
}
