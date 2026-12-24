import type { PreviewRecord, PreviewSummary } from "./core";

export type LabPreview = PreviewRecord & {
  file: string;
  url: string;
};

export type LabSummary = PreviewSummary & {
  url: string;
};

export type LabConfig = {
  requiresAuth: boolean;
};

const TOKEN_KEY = "ui-lab-write-token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getWriteToken(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setWriteToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (token.trim()) {
      window.localStorage.setItem(TOKEN_KEY, token.trim());
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    return;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = getWriteToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init?.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  if (!response.ok) {
    const message =
      response.status === 401
        ? token
          ? "That write token was rejected. Update or remove it in the gallery header."
          : "Write token required. Add your token in the gallery header."
        : (data.error ?? `Request failed (${response.status})`);
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export async function fetchConfig(): Promise<LabConfig> {
  return request<LabConfig>("/api/lab/config");
}

export async function fetchPreviews(cacheKey = 0): Promise<LabSummary[]> {
  const query = cacheKey > 0 ? `?v=${cacheKey}` : "";
  const data = await request<{ previews: LabSummary[] }>(
    `/api/lab/previews${query}`,
  );
  return data.previews;
}

export async function fetchPreview(id: string): Promise<LabPreview> {
  const data = await request<{ preview: LabPreview }>(
    `/api/lab/previews/${encodeURIComponent(id)}`,
  );
  return data.preview;
}

export async function createPreview(input: {
  id?: string;
  title?: string;
  description?: string;
  tags?: string | string[];
  source?: string;
}): Promise<LabPreview> {
  const data = await request<{ preview: LabPreview }>("/api/lab/previews", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.preview;
}

export async function updatePreview(
  id: string,
  input: {
    title?: string;
    description?: string | null;
    tags?: string | string[];
    source?: string;
  },
): Promise<LabPreview> {
  const data = await request<{ preview: LabPreview }>(
    `/api/lab/previews/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
  return data.preview;
}

export async function deletePreview(id: string): Promise<LabSummary> {
  const data = await request<{ preview: LabSummary }>(
    `/api/lab/previews/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.preview;
}
