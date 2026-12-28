import type {
  CreateJobRequest,
  DownloadsResponse,
  HealthResponse,
  InspectRequest,
  InspectResponse,
  JobState,
} from '../types/api';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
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

export function getFileDownloadUrl(filePath: string): string {
  return `/api/files/download?path=${encodeURIComponent(filePath)}`;
}

export function getJobEventsUrl(jobId: string): string {
  return `/api/jobs/${encodeURIComponent(jobId)}/events`;
}
