/**
 * Kontrak API TypeScript CLIPFORGE AI <-> Backend Python (FastAPI + FFmpeg).
 * Sinkron dengan `backend/app/models.py`.
 *
 * Catatan Kepatuhan:
 * - Backend ini TIDAK mengunduh atau mengekstrak video YouTube (tanpa yt-dlp).
 * - Render MP4 di backend hanya menerima file video sumber milik/berizin pengguna
 *   dengan konfirmasi `rights_confirmed: true`.
 */

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  ffmpeg_available: boolean;
  ffmpeg_version: string | null;
  disk_free_mb: number;
  queue_length: number;
  active_job_id: string | null;
  max_source_mb: number;
  max_ref_mb: number;
  job_ttl_minutes: number;
}

export interface ReferenceProfilePayload {
  name: string;
  cutsPerMinute: number;
  avgWarmth: number;
  avgSaturation: number;
  avgContrast: number;
  avgBrightness: number;
  paceLabel: string;
  colorMood: string;
  dominantColor: string;
  aspectLabel?: string | null;
  focusZone?: string | null;
  transitionHint?: string | null;
  subtitleStyleHint?: string | null;
  effectHint?: string | null;
}

export interface AnalyzeRequest {
  youtube_id?: string | null;
  title: string;
  author?: string;
  description?: string;
  duration_sec: number;
  start_sec?: number;
  end_sec?: number;
  target_duration: number;
  transcript_raw: string;
  references?: ReferenceProfilePayload[];
}

export interface ClipScores {
  hook: number;
  contentValue: number;
  context: number;
  engagement: number;
  total: number;
}

export interface ClipCandidate {
  id: string;
  title: string;
  hook: string;
  summary: string;
  reason: string;
  start: number;
  end: number;
  duration: number;
  scores: ClipScores;
  category: string;
}

export interface AnalyzeResponse {
  source_type: string;
  detected_topic: string;
  detected_category: string;
  confidence: string;
  detection_note: string;
  moment_source: 'transcript-timed' | 'structural';
  candidates: ClipCandidate[];
  title_suggestions: string[];
  hooks: Array<{ id: string; style: string; text: string; recommended: boolean }>;
  template_a: Record<string, unknown>;
  template_b: Record<string, unknown>;
  disclaimer: string;
}

export interface EditSegmentPayload {
  start: number;
  end: number;
}

export interface SubtitleCuePayload {
  start: number;
  end: number;
  text: string;
}

export interface EditPlanPayload {
  title: string;
  resolution: '720p' | '1080p';
  reframe_mode: 'template' | 'cover' | 'fit-blur';
  crop_x: number;
  transition: 'cut' | 'fade';
  source_volume: number;
  segments: EditSegmentPayload[];
  subtitles: SubtitleCuePayload[];
  rights_confirmed: boolean;
}

export type JobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export interface JobStatusResponse {
  job_id: string;
  token?: string | null;
  status: JobStatus;
  stage: string;
  percent: number;
  queue_position: number;
  eta_sec: number | null;
  output_size_bytes: number | null;
  output_filename: string | null;
  width: number | null;
  height: number | null;
  duration_sec: number | null;
  codec_info: string | null;
  expires_at: number | null;
  error: string | null;
  created_at: number;
  updated_at: number;
}

export function normalizeBackendUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: string; error?: string };
    if (data?.detail) return String(data.detail);
    if (data?.error) return String(data.error);
  } catch {
    // Abaikan error parsing JSON
  }
  return `HTTP ${res.status} (${res.statusText || 'Permintaan gagal'})`;
}

export async function checkBackendHealth(
  baseUrl: string,
  timeoutMs = 15000,
): Promise<HealthResponse> {
  const root = normalizeBackendUrl(baseUrl);
  if (!root) {
    throw new Error('URL backend belum diisi.');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${root}/api/health`, {
      method: 'GET',
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res));
    }
    return (await res.json()) as HealthResponse;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Server tidak merespons tepat waktu (kemungkinan sedang bangun dari mode sleep gratis ~1 menit). Coba tekan Cek lagi.',
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Tidak dapat terhubung ke server (periksa URL HTTPS, status server/cold start, atau konfigurasi ALLOWED_ORIGINS/CORS).',
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeViaBackend(
  baseUrl: string,
  req: AnalyzeRequest,
): Promise<AnalyzeResponse> {
  const root = normalizeBackendUrl(baseUrl);
  if (!root) throw new Error('URL backend belum diisi.');
  const res = await fetch(`${root}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(await parseErrorDetail(res));
  return (await res.json()) as AnalyzeResponse;
}

export async function analyzeReferenceViaBackend(
  baseUrl: string,
  file: File,
): Promise<ReferenceProfilePayload> {
  const root = normalizeBackendUrl(baseUrl);
  if (!root) throw new Error('URL backend belum diisi.');
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${root}/api/references/analyze`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) throw new Error(await parseErrorDetail(res));
  return (await res.json()) as ReferenceProfilePayload;
}

export async function createRenderJob(
  baseUrl: string,
  file: File,
  plan: EditPlanPayload,
): Promise<JobStatusResponse> {
  const root = normalizeBackendUrl(baseUrl);
  if (!root) throw new Error('URL backend belum diisi.');
  if (!plan.rights_confirmed) {
    throw new Error('Konfirmasi izin/hak pakai video sumber wajib dicentang.');
  }
  const form = new FormData();
  form.append('file', file);
  form.append('edit_plan', JSON.stringify(plan));
  const res = await fetch(`${root}/api/jobs`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) throw new Error(await parseErrorDetail(res));
  return (await res.json()) as JobStatusResponse;
}

export async function getJobStatus(
  baseUrl: string,
  jobId: string,
): Promise<JobStatusResponse> {
  const root = normalizeBackendUrl(baseUrl);
  const res = await fetch(`${root}/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
  });
  if (!res.ok) throw new Error(await parseErrorDetail(res));
  return (await res.json()) as JobStatusResponse;
}

export function getDownloadUrl(
  baseUrl: string,
  jobId: string,
  token: string,
): string {
  const root = normalizeBackendUrl(baseUrl);
  return `${root}/api/jobs/${encodeURIComponent(jobId)}/download?token=${encodeURIComponent(token)}`;
}

export async function cancelRenderJob(
  baseUrl: string,
  jobId: string,
  token?: string | null,
): Promise<boolean> {
  const root = normalizeBackendUrl(baseUrl);
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  const res = await fetch(`${root}/api/jobs/${encodeURIComponent(jobId)}${qs}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseErrorDetail(res));
  const data = (await res.json()) as { deleted?: boolean };
  return Boolean(data.deleted);
}
