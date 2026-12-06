"use client";
import { useEffect, useRef, useState } from "react";
import { type RunStatusResponse, runStatusResponseSchema } from "@/contract/run";
import { ACTIVE_RUN_STATUSES, type RunStatus } from "@/domain/runs";
import { ApiError, requestJson } from "./api-client";

const POLL_MS = 2_000;

export const isActive = (status: RunStatus): boolean => (ACTIVE_RUN_STATUSES as readonly RunStatus[]).includes(status);

/**
 * Polls GET /api/runs/:id every ~2s while the run is queued or running, and stops once it ends
 * (calling `onFinished` once). No run id → no polling. A failed poll is retried on the next tick.
 */
export function useRunStatus(runId: string | null, onFinished: (status: RunStatusResponse) => void): RunStatusResponse | null {
  const [status, setStatus] = useState<RunStatusResponse | null>(null);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  });

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const body = await requestJson(`/api/runs/${runId}`, runStatusResponseSchema);
        if (cancelled) return;
        setStatus(body);
        if (!isActive(body.run.status)) {
          onFinishedRef.current(body);
          return;
        }
      } catch (error) {
        // The run is gone (project deleted): stop. Anything else (network blip, restart): try again.
        if (error instanceof ApiError && error.status === 404) return;
      }
      if (!cancelled) timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [runId]);

  // A status from a previous run must not show for the new one.
  return status && status.run.id === runId ? status : null;
}
