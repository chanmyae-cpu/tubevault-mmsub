import type {
  CreateJobRequest,
  DownloadsResponse,
  HealthResponse,
  InspectRequest,
  InspectResponse,
  JobState,
} from '../types/api';

export const API_BASE_STORAGE_KEY = 'tubevault_api_base';
export const DEFAULT_LOCAL_ENGINE_URL = 'http://127.0.0.1:8000';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isLocalHostOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function isGitHubPagesOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().endsWith('github.io');
}

export function getDefaultApiBase(): string {
  return isLocalHostOrigin() ? '' : DEFAULT_LOCAL_ENGINE_URL;
}

export function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export function getApiBase(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (stored !== null) {
      return normalizeApiBase(stored);
    }
  } catch {
    // Ignore storage access errors (private browsing)
  }
  return getDefaultApiBase();
}

export function setApiBase(nextBase: string): string {
  const normalized = normalizeApiBase(nextBase);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage access errors
    }
  }
  return normalized;
}

export function resetApiBase(): string {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
  return getDefaultApiBase();
}

export function buildApiUrl(path: string, baseOverride?: string): string {
  const base = baseOverride !== undefined ? normalizeApiBase(baseOverride) : getApiBase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function requestJson<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number; baseOverride?: string },
): Promise<T> {
  const { timeoutMs, baseOverride, ...fetchInit } = init ?? {};
  const controller = timeoutMs ? new AbortController() : null;
  const timer =
    controller && timeoutMs
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const response = await fetch(buildApiUrl(path, baseOverride), {
      headers: {
        'Content-Type': 'application/json',
        ...(fetchInit.headers ?? {}),
      },
      signal: controller?.signal ?? fetchInit.signal,
      ...fetchInit,
    });

    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      if (data && typeof data === 'object' && 'detail' in data) {
        const d = (data as { detail: unknown }).detail;
        if (typeof d === 'string') {
          detail = d;
        } else if (Array.isArray(d)) {
          detail = d
            .map((item) =>
              typeof item === 'object' && item && 'msg' in item
                ? String((item as { msg: unknown }).msg)
                : String(item),
            )
            .join('; ');
        }
      } else if (typeof data === 'string' && data.trim()) {
        detail = data.trim().slice(0, 240);
      }
      throw new ApiError(detail, response.status);
    }

    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Local engine connection timed out', 408);
    }
    throw err;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export function fetchHealth(baseOverride?: string): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', {
    method: 'GET',
    timeoutMs: 3200,
    baseOverride,
  });
}

export function inspectUrl(payload: InspectRequest): Promise<InspectResponse> {
  return requestJson<InspectResponse>('/api/inspect', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createJob(payload: CreateJobRequest): Promise<JobState> {
  return requestJson<JobState>('/api/jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchJobs(): Promise<JobState[]> {
  return requestJson<JobState[]>('/api/jobs', {
    method: 'GET',
    timeoutMs: 3200,
  });
}

export function fetchJob(jobId: string): Promise<JobState> {
  return requestJson<JobState>(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
  });
}

export function cancelJob(jobId: string): Promise<JobState> {
  return requestJson<JobState>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
}

export function fetchDownloads(outputDir?: string): Promise<DownloadsResponse> {
  const params = new URLSearchParams();
  if (outputDir && outputDir.trim()) {
    params.set('output_dir', outputDir.trim());
  }
  const qs = params.toString();
  return requestJson<DownloadsResponse>(`/api/downloads${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export function getFileDownloadUrl(filePath: string): string {
  return buildApiUrl(`/api/files/download?path=${encodeURIComponent(filePath)}`);
}

export function getJobEventsUrl(jobId: string): string {
  return buildApiUrl(`/api/jobs/${encodeURIComponent(jobId)}/events`);
}
