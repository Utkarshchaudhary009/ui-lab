import type {
  PreviewAssetInfo,
  PreviewRecord,
  PreviewRevisionSummary,
  PreviewSummary,
} from "./core";

export type LabAsset = PreviewAssetInfo;

export type LabPreview = Omit<PreviewRecord, "ownerId"> & {
  file: string;
  url: string;
  canManage: boolean;
};

export type LabSummary = Omit<PreviewSummary, "ownerId"> & {
  url: string;
  canManage: boolean;
};

export type LabConfig = {
  requiresAuth: boolean;
  authProvider?: "clerk" | "none";
};

type TokenGetter = () => Promise<string | null> | string | null;

let tokenGetter: TokenGetter | null = null;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function setAuthTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter;
}

async function resolveToken(): Promise<string> {
  if (!tokenGetter) {
    return "";
  }
  try {
    return (await tokenGetter())?.trim() ?? "";
  } catch {
    return "";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = await resolveToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (
    init?.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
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
          ? "Your session expired. Sign in again and retry."
          : "Sign in to create or change previews."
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

export async function fetchPreviewVersions(id: string): Promise<{
  previewId: string;
  currentVersion: number;
  versions: PreviewRevisionSummary[];
}> {
  return request(`/api/lab/previews/${encodeURIComponent(id)}/versions`);
}

export async function restorePreviewVersion(
  id: string,
  ref: string,
  message?: string,
): Promise<LabPreview> {
  const data = await request<{ preview: LabPreview }>(
    `/api/lab/previews/${encodeURIComponent(id)}/restore`,
    {
      method: "POST",
      body: JSON.stringify({ ref, message }),
    },
  );
  return data.preview;
}

export async function setPreviewSaved(
  id: string,
  saved: boolean,
): Promise<LabPreview> {
  const action = saved ? "save" : "unsave";
  const data = await request<{ preview: LabPreview }>(
    `/api/lab/previews/${encodeURIComponent(id)}/${action}`,
    { method: "POST" },
  );
  return data.preview;
}

export type LabAgentKey = {
  id: string;
  name: string;
  createdAt: string;
};

export async function fetchAgentKeys(cacheKey = 0): Promise<LabAgentKey[]> {
  const query = cacheKey > 0 ? `?v=${cacheKey}` : "";
  const data = await request<{ keys: LabAgentKey[] }>(`/api/lab/keys${query}`);
  return data.keys;
}

export async function createAgentKey(
  name: string,
): Promise<{ key: LabAgentKey; token: string }> {
  return request<{ key: LabAgentKey; token: string }>("/api/lab/keys", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function revokeAgentKey(id: string): Promise<LabAgentKey> {
  const data = await request<{ key: LabAgentKey }>(
    `/api/lab/keys/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.key;
}

export async function fetchPreviewAssets(id: string): Promise<LabAsset[]> {
  const data = await request<{ previewId: string; assets: LabAsset[] }>(
    `/api/lab/previews/${encodeURIComponent(id)}/assets`,
  );
  return data.assets;
}

export async function uploadPreviewAsset(
  id: string,
  file: File,
): Promise<LabAsset> {
  const form = new FormData();
  form.set("file", file);
  form.set("filename", file.name);
  if (file.type) {
    form.set("contentType", file.type);
  }
  const data = await request<{ asset: LabAsset }>(
    `/api/lab/previews/${encodeURIComponent(id)}/assets`,
    {
      method: "POST",
      body: form,
    },
  );
  return data.asset;
}

export async function deletePreviewAsset(
  id: string,
  assetId: string,
): Promise<LabAsset> {
  const data = await request<{ asset: LabAsset }>(
    `/api/lab/previews/${encodeURIComponent(id)}/assets/${encodeURIComponent(assetId)}`,
    { method: "DELETE" },
  );
  return data.asset;
}
