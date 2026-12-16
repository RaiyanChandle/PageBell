export interface ApiErrorShape {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
}

export class ConsoleApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfter: string | null = null
  ) {
    super(message);
    this.name = "ConsoleApiError";
  }
}

export async function ownerFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH";
    csrfToken?: string;
    body?: unknown;
    formData?: FormData;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.csrfToken) {
    headers["X-CSRF-Token"] = options.csrfToken;
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  let reqBody: BodyInit | undefined;
  if (options.formData) {
    reqBody = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    reqBody = JSON.stringify(options.body);
  }

  const res = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers,
    body: reqBody,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = (data as ApiErrorShape | null)?.error;
    throw new ConsoleApiError(
      res.status,
      errObj?.code ?? "request_failed",
      errObj?.message ?? `Request failed (${res.status})`,
      res.headers.get("retry-after")
    );
  }

  return data as T;
}

export function newActionKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatLocalTime(iso: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}
