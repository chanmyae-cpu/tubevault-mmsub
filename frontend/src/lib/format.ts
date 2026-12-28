import type { JobStatus, StageName } from '../types/api';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatUploadDate(raw: string | null | undefined): string {
  if (!raw) return 'Date unavailable';
  const cleaned = raw.trim();
  if (/^\d{8}$/.test(cleaned)) {
    const year = Number(cleaned.slice(0, 4));
    const month = Number(cleaned.slice(4, 6)) - 1;
    const day = Number(cleaned.slice(6, 8));
    const dt = new Date(year, month, day);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
  }
  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  return cleaned;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatLogTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(11, 19) || iso;
  return dt.toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDuration(seconds: number | null | undefined, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback.trim();
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isTerminalJobStatus(status: JobStatus): boolean {
  return (
    status === 'completed' ||
    status === 'completed_with_errors' ||
    status === 'cancelled' ||
    status === 'failed'
  );
}

export const PIPELINE_STAGES: Array<{
  key: StageName;
  step: number;
  label: string;
  shortLabel: string;
}> = [
  { key: 'inspect', step: 1, label: 'Inspect', shortLabel: 'Inspect' },
  { key: 'download', step: 2, label: 'Download', shortLabel: 'Download' },
  { key: 'merge', step: 3, label: 'Merge (FFmpeg)', shortLabel: 'Merge' },
  { key: 'subtitles', step: 4, label: 'Myanmar Subs', shortLabel: 'MMSub' },
  { key: 'verify', step: 5, label: 'Verify', shortLabel: 'Verify' },
];
