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
 * on screen meanwhile, so a refresh never flashes the loading state.
 */
export function useApi<T>(url: string, schema: z.ZodType<T>, refreshKey: unknown = 0): ApiState<T> & { retry: () => void } {
  const [state, setState] = useState<ApiState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestJson(url, schema, { signal: controller.signal }).then(
      (data) => {
        setState({ status: "ok", data });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", message: error instanceof Error ? error.message : "Something went wrong." });
      },
    );
    return () => {
      controller.abort();
    };
  }, [url, schema, refreshKey, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, retry };
}
