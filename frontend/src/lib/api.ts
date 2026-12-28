import type {
  CreateJobRequest,
  DownloadFoldersResponse,
  DownloadsResponse,
  GenerateSubtitlesRequest,
  GitHubDispatchInputs,
  GitHubWorkflowRun,
  GitHubWorkflowRunsResponse,
  HealthResponse,
  InspectRequest,
  InspectResponse,
  JobState,
} from '../types/api';

export const GITHUB_REPO = 'chanmyae-cpu/tubevault-mmsub';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
export const GITHUB_PAGES_URL = 'https://chanmyae-cpu.github.io/tubevault-mmsub/';
export const GITHUB_WORKFLOW_FILE = 'yt-download.yml';
export const GITHUB_ACTIONS_RUNNER_URL = `${GITHUB_REPO_URL}/actions/workflows/${GITHUB_WORKFLOW_FILE}`;

export const API_BASE_STORAGE_KEY = 'tubevault_api_base';
export const GH_TOKEN_STORAGE_KEY = 'tubevault_gh_token';

export function isLocalHostOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function getDefaultApiBase(): string {
  return isLocalHostOrigin() ? '' : 'http://127.0.0.1:8000';
}

export function normalizeApiBase(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function getApiBase(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (saved !== null) {
      return normalizeApiBase(saved);
    }
  } catch {
    // Ignore storage access failures in private/restricted contexts
  }
  return getDefaultApiBase();
}

export function setApiBase(value: string): string {
  const normalized = normalizeApiBase(value);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export function resetApiBase(): string {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return getDefaultApiBase();
}

export function apiUrl(path: string): string {
  const base = getApiBase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export function getStoredGitHubToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(GH_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredGitHubToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = token.trim();
    if (cleaned) {
      window.localStorage.setItem(GH_TOKEN_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(GH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const targetUrl = path.startsWith('http://') || path.startsWith('https://')
    ? path
    : apiUrl(path);

  const response = await fetch(targetUrl, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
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
    } else if (data && typeof data === 'object' && 'message' in data) {
      detail = String((data as { message: unknown }).message);
    } else if (typeof data === 'string' && data.trim()) {
      detail = data.trim().slice(0, 240);
    }
    throw new ApiError(detail, response.status);
  }

  return data as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', { method: 'GET' });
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

export function generateSubtitles(payload: GenerateSubtitlesRequest): Promise<JobState> {
  return requestJson<JobState>('/api/subtitles/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchJobs(): Promise<JobState[]> {
  return requestJson<JobState[]>('/api/jobs', { method: 'GET' });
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

export function fetchDownloadFolders(): Promise<DownloadFoldersResponse> {
  return requestJson<DownloadFoldersResponse>('/api/downloads/folders', {
    method: 'GET',
  });
}

export function getFileDownloadUrl(filePath: string): string {
  return apiUrl(`/api/files/download?path=${encodeURIComponent(filePath)}`);
}

export function getFileStreamUrl(filePath: string): string {
  return apiUrl(`/api/files/stream?path=${encodeURIComponent(filePath)}`);
}

export function getFileVttUrl(filePath: string): string {
  return apiUrl(`/api/files/vtt?path=${encodeURIComponent(filePath)}`);
}

export function getJobEventsUrl(jobId: string): string {
  return apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/events`);
}

export async function fetchGitHubWorkflowRuns(token?: string): Promise<GitHubWorkflowRun[]> {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW_FILE}/runs?per_page=8`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(
      text ? `GitHub API (${res.status}): ${text.slice(0, 180)}` : `GitHub API error (${res.status})`,
      res.status,
    );
  }
  const data = (await res.json()) as GitHubWorkflowRunsResponse;
  return data.workflow_runs ?? [];
}

export async function dispatchGitHubWorkflow(
  token: string,
  inputs: GitHubDispatchInputs,
): Promise<void> {
  const cleanedToken = token.trim();
  if (!cleanedToken) {
    throw new ApiError('Enter a GitHub Personal Access Token (actions:write) or use the zero-token runner button.', 401);
  }
  const url = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW_FILE}/dispatches`;
  const payloadInputs: Record<string, string> = {
    url: inputs.url.trim(),
    quality: inputs.quality,
    subtitle_lang: inputs.subtitle_lang,
    max_items: inputs.max_items.trim() || '10',
    embed_subtitles: inputs.embed_subtitles ? 'true' : 'false',
    use_ai_whisper: inputs.use_ai_whisper ? 'true' : 'false',
  };
  if (inputs.whisper_model) {
    payloadInputs.whisper_model = inputs.whisper_model;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanedToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: 'main',
      inputs: payloadInputs,
    }),
  });

  if (!res.ok) {
    let message = `GitHub dispatch failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status);
  }
}
