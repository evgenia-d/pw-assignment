/** Browser-side JSON calls: the API's error shape becomes a thrown ApiError with its message. */
import type { z } from "zod";
import { errorBodySchema } from "@/contract/run";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function requestJson<T>(url: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json");
  const res = await fetch(url, { ...init, headers });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorBodySchema.safeParse(body);
    throw new ApiError(res.status, parsed.success ? parsed.data.error.code : "http_error", parsed.success ? parsed.data.error.message : `Request failed (${res.status}).`);
  }
  return schema.parse(body);
}
