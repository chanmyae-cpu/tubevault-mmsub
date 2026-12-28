import type {
  CreateJobRequest,
  DownloadsResponse,
  InspectResponse,
  JobItemState,
  JobState,
  StageName,
  StageStatus,
} from '../types/api';

export const REPO_SLUG = 'chanmyae-cpu/tubevault-mmsub';
export const REPO_URL = 'https://github.com/chanmyae-cpu/tubevault-mmsub';
export const LIVE_WEB_URL = 'https://chanmyae-cpu.github.io/tubevault-mmsub/';
export const GITHUB_ACTIONS_URL =
  'https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/yt-download.yml';
export const LOCAL_LAUNCH_CMD =
  'git clone https://github.com/chanmyae-cpu/tubevault-mmsub.git && cd tubevault-mmsub && start.bat';

function makeStudioThumb(
  accentA: string,
  accentB: string,
  tag: string,
  headline: string,
  sub: string,
): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070a14"/>
      <stop offset="55%" stop-color="#0f1526"/>
      <stop offset="100%" stop-color="#060810"/>
    </linearGradient>
    <radialGradient id="g1" cx="18%" cy="18%" r="65%">
      <stop offset="0%" stop-color="${accentA}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accentA}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="85%" cy="85%" r="60%">
      <stop offset="0%" stop-color="${accentB}" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="${accentB}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <rect width="640" height="360" fill="url(#g1)"/>
  <rect width="640" height="360" fill="url(#g2)"/>
  <g stroke="rgba(255,255,255,0.06)" stroke-width="1">
    <line x1="0" y1="90" x2="640" y2="90"/>
    <line x1="0" y1="180" x2="640" y2="180"/>
    <line x1="0" y1="270" x2="640" y2="270"/>
    <line x1="160" y1="0" x2="160" y2="360"/>
    <line x1="320" y1="0" x2="320" y2="360"/>
    <line x1="480" y1="0" x2="480" y2="360"/>
  </g>
  <rect x="34" y="34" width="170" height="32" rx="16" fill="rgba(255,255,255,0.08)" stroke="${accentA}" stroke-opacity="0.55"/>
  <text x="52" y="55" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="700" letter-spacing="1.2">${esc(tag)}</text>
  <text x="36" y="198" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="34" font-weight="800">${esc(headline)}</text>
  <text x="36" y="242" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="19" font-weight="500">${esc(sub)}</text>
  <rect x="36" y="286" width="188" height="32" rx="8" fill="rgba(16,185,129,0.18)" stroke="rgba(52,211,153,0.5)"/>
  <text x="52" y="307" fill="#6ee7b7" font-family="monospace" font-size="13" font-weight="700">MMSub · .my.srt Ready</text>
  <circle cx="554" cy="112" r="42" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.18)"/>
  <polygon points="544,94 574,112 544,130" fill="${accentA}"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const DEMO_CHANNEL_INSPECT: InspectResponse = {
  source_type: 'channel',
  title: 'TechSkyEH — Full-Stack, AI & Myanmar Tech Lab',
  channel: '@TechSkyEH',
  url: 'https://www.youtube.com/@TechSkyEH/videos',
  total_count: 8,
  items: [
    {
      id: 'k9W3HVe3PiI',
      title: 'Building Real-Time AI Video Pipelines with Python & FFmpeg (မြန်မာရှင်းလင်းချက်)',
      url: 'https://www.youtube.com/watch?v=k9W3HVe3PiI',
      duration: 1124,
      duration_string: '18:44',
      thumbnail: makeStudioThumb(
        '#ff3b5c',
        '#10b981',
        'TECHSKYEH · 4K',
        'AI Video Pipelines',
        'Python · FastAPI · FFmpeg · MMSub',
      ),
      upload_date: '20260318',
      availability: 'public',
      already_downloaded: false,
    },
    {
      id: 'tsEH_02mmsub',
      title: 'Auto-Generating Clean Burmese .my.srt Subtitles from YouTube Captions',
      url: 'https://www.youtube.com/watch?v=tsEH_02mmsub',
      duration: 842,
      duration_string: '14:02',
      thumbnail: makeStudioThumb(
        '#10b981',
        '#38bdf8',
        'MMSUB STUDIO',
        'Myanmar Subtitles',
        'UTF-8 .my.srt + MP4 Soft-Muxing',
      ),
      upload_date: '20260312',
      availability: 'public',
      already_downloaded: true,
    },
    {
      id: 'tsEH_03glass',
      title: 'Spatial Glassmorphism & 3D Depth in React + Framer Motion',
      url: 'https://www.youtube.com/watch?v=tsEH_03glass',
      duration: 1365,
      duration_string: '22:45',
      thumbnail: makeStudioThumb(
        '#38bdf8',
        '#a855f7',
        'UI ENGINEERING',
        'Antigravity Web UI',
        '3D Perspective · Parallax · Motion',
      ),
      upload_date: '20260304',
      availability: 'public',
      already_downloaded: false,
    },
    {
      id: 'tsEH_04sse01',
      title: 'Server-Sent Events (SSE) Live Telemetry for Background Download Queues',
      url: 'https://www.youtube.com/watch?v=tsEH_04sse01',
      duration: 978,
      duration_string: '16:18',
      thumbnail: makeStudioThumb(
        '#f59e0b',
        '#ff3b5c',
        'ARCHITECTURE',
        'Live SSE Telemetry',
        'Zero-Lag 5-Stage Job Pipelines',
      ),
      upload_date: '20260226',
      availability: 'public',
      already_downloaded: false,
    },
    {
      id: 'tsEH_05ytdlp',
      title: 'yt-dlp Pro Guide: Channel Archiving, Cookies & Resume Safety',
      url: 'https://www.youtube.com/watch?v=tsEH_05ytdlp',
      duration: 1510,
      duration_string: '25:10',
      thumbnail: makeStudioThumb(
        '#ec4899',
        '#6366f1',
        'AUTOMATION',
        'yt-dlp Masterclass',
        'Archive Resume · Browser Cookies',
      ),
      upload_date: '20260217',
      availability: 'public',
      already_downloaded: false,
    },
    {
      id: 'tsEH_06ghact',
      title: 'Cloud YouTube Downloads with GitHub Actions & Artifact Packaging',
      url: 'https://www.youtube.com/watch?v=tsEH_06ghact',
      duration: 735,
      duration_string: '12:15',
      thumbnail: makeStudioThumb(
        '#14b8a6',
        '#3b82f6',
        'CLOUD WORKFLOW',
        'GitHub Actions CI',
        'Run Downloads Directly in the Cloud',
      ),
      upload_date: '20260208',
      availability: 'public',
      already_downloaded: false,
    },
    {
      id: 'tsEH_07audio',
      title: 'High-Bitrate M4A Podcast Extraction & Burmese Transcript Workflow',
      url: 'https://www.youtube.com/watch?v=tsEH_07audio',
      duration: 654,
      duration_string: '10:54',
      thumbnail: makeStudioThumb(
        '#f97316',
        '#10b981',
        'AUDIO PIPELINE',
        'Studio M4A Extract',
        'Crisp AAC Audio + Subtitle Pairing',
      ),
      upload_date: '20260129',
      availability: 'public',
      already_downloaded: true,
    },
    {
      id: 'tsEH_08mem01',
      title: '[Members Lab] Private Production Deployment & Cookie Session Deep Dive',
      url: 'https://www.youtube.com/watch?v=tsEH_08mem01',
      duration: 1890,
      duration_string: '31:30',
      thumbnail: makeStudioThumb(
        '#eab308',
        '#ef4444',
        'MEMBERS ONLY',
        'Members Deep Dive',
        'Browser Cookie Auth Walkthrough',
      ),
      upload_date: '20260119',
      availability: 'members_only',
      already_downloaded: false,
    },
  ],
};

export const DEMO_SINGLE_VIDEO_INSPECT: InspectResponse = {
  source_type: 'video',
  title: DEMO_CHANNEL_INSPECT.items[0].title,
  channel: '@TechSkyEH',
  url: DEMO_CHANNEL_INSPECT.items[0].url,
  total_count: 1,
  items: [DEMO_CHANNEL_INSPECT.items[0]],
};

export const DEMO_SAMPLE_MY_SRT = `1
00:00:00,400 --> 00:00:04,200
မင်္ဂလာပါ။ TubeVault MMSub စတူဒီယိုမှ ကြိုဆိုပါတယ်။

2
00:00:04,350 --> 00:00:08,900
ဒီဗီဒီယိုမှာ YouTube Channel နဲ့ Playlist တွေကို မြန်မာစာတန်းထိုးနဲ့ အလိုအလျောက် ဒေါင်းလုဒ်လုပ်နည်းကို ပြသသွားပါမယ်။

3
00:00:09,100 --> 00:00:13,800
အဆင့် ၅ ဆင့်ပါ Pipeline ဖြစ်တဲ့ Inspect, Download, Merge, MMSub နဲ့ Verify ကို တိုက်ရိုက်ကြည့်ရှုနိုင်ပါတယ်။
`;

export const DEMO_SAMPLE_EN_SRT = `1
00:00:00,400 --> 00:00:04,200
Welcome to TubeVault MMSub Spatial Studio.

2
00:00:04,350 --> 00:00:08,900
In this guide, we download YouTube channels and playlists with clean Burmese .my.srt subtitles.

3
00:00:09,100 --> 00:00:13,800
Track every clip live through Inspect, Download, FFmpeg Merge, MMSub, and Verify.
`;

export const DEMO_DOWNLOADS: DownloadsResponse = {
  output_dir: 'Demo Vault · ~/Videos/TubeVault',
  total_size_bytes: 342_850_240,
  files: [
    {
      name: 'Auto-Generating Clean Burmese .my.srt Subtitles [tsEH_02mmsub].mp4',
      path: 'demo://tsEH_02mmsub.mp4',
      size_bytes: 164_416_716,
      modified_at: '2026-03-18T11:20:00Z',
      subtitles: [
        {
          name: 'Auto-Generating Clean Burmese .my.srt Subtitles [tsEH_02mmsub].my.srt',
          lang: 'my',
          path: 'demo://tsEH_02mmsub.my.srt',
        },
        {
          name: 'Auto-Generating Clean Burmese .my.srt Subtitles [tsEH_02mmsub].en.srt',
          lang: 'en',
          path: 'demo://tsEH_02mmsub.en.srt',
        },
      ],
    },
    {
      name: 'Building Real-Time AI Video Pipelines with Python & FFmpeg [k9W3HVe3PiI].mp4',
      path: 'demo://k9W3HVe3PiI.mp4',
      size_bytes: 149_946_368,
      modified_at: '2026-03-17T08:45:00Z',
      subtitles: [
        {
          name: 'Building Real-Time AI Video Pipelines with Python & FFmpeg [k9W3HVe3PiI].my.srt',
          lang: 'my',
          path: 'demo://k9W3HVe3PiI.my.srt',
        },
      ],
    },
    {
      name: 'High-Bitrate M4A Podcast Extraction [tsEH_07audio].m4a',
      path: 'demo://tsEH_07audio.m4a',
      size_bytes: 28_487_156,
      modified_at: '2026-03-14T16:10:00Z',
      subtitles: [
        {
          name: 'High-Bitrate M4A Podcast Extraction [tsEH_07audio].my.srt',
          lang: 'my',
          path: 'demo://tsEH_07audio.my.srt',
        },
      ],
    },
  ],
};

export function isDemoJobId(jobId: string): boolean {
  return jobId.startsWith('demo-');
}

function defaultStages(): Record<StageName, StageStatus> {
  return {
    inspect: 'pending',
    download: 'pending',
    merge: 'pending',
    subtitles: 'pending',
    verify: 'pending',
  };
}

export function createDemoJob(payload: CreateJobRequest): JobState {
  const now = new Date().toISOString();
  const id = `demo-${Math.random().toString(36).slice(2, 8)}`;

  const items: JobItemState[] = payload.items.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.url,
    thumbnail: item.thumbnail ?? '',
    status: 'pending',
    percent: 0,
    speed: '-',
    eta: '-',
    current_stage: 'inspect',
    stages: defaultStages(),
    subtitle_info: null,
    output_file: null,
    subtitle_files: [],
    error: null,
  }));

  return {
    id,
    source_title: `${payload.source_title} (Demo Pipeline)`,
    source_url: payload.source_url,
    status: 'running',
    created_at: now,
    updated_at: now,
    output_dir: payload.output_dir || 'Demo Vault · ~/Videos/TubeVault',
    options: {
      quality: payload.quality,
      subtitle_lang: payload.subtitle_lang,
      subtitle_mode: payload.subtitle_mode,
      embed_subtitles: payload.embed_subtitles,
      demo: true,
    },
    progress: {
      completed: 0,
      failed: 0,
      skipped: 0,
      total: items.length,
      percent: 0,
    },
    items,
    logs: [
      {
        ts: now,
        level: 'info',
        message: `[Demo Studio] Queued ${items.length} item(s) · Quality: ${payload.quality} · Subtitles: ${payload.subtitle_lang}`,
      },
    ],
  };
}

export function triggerDemoFileDownload(filename: string, isMyanmar: boolean, isSubtitle: boolean) {
  const content = isSubtitle
    ? isMyanmar
      ? DEMO_SAMPLE_MY_SRT
      : DEMO_SAMPLE_EN_SRT
    : `TubeVault MMSub Demo Placeholder\n\nTo download full MP4/M4A videos with embedded Myanmar subtitles:\n1) Run local engine: ${LOCAL_LAUNCH_CMD}\n2) Or run in GitHub Actions: ${GITHUB_ACTIONS_URL}\n`;

  const blob = new Blob([content], {
    type: isSubtitle ? 'text/plain;charset=utf-8' : 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = isSubtitle ? filename : `${filename}.demo-readme.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
