/**
 * Thin fetch wrapper for the /api surface (spec §6).
 * Every API failure uses the envelope `{ error: { code, message } }`; this
 * turns it into an ApiError so views can show `error.message` directly.
 */

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    // Network-level failure (offline, API down)
    throw new ApiError("network", "Could not reach the server.", 0);
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const envelope = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(
      envelope?.code ?? "unknown",
      envelope?.message ?? `Request failed (${res.status}).`,
      res.status,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};
