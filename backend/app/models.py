"""Skema kontrak API Pydantic (identik dengan src/engine/backendClient.ts)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    ok: bool
    service: str = "clipforge-ai-backend"
    version: str = "1.0.0"
    ffmpeg_available: bool
    ffmpeg_version: str | None = None
    disk_free_mb: int
    queue_length: int
    active_job_id: str | None = None
    max_source_mb: int
    max_ref_mb: int
    job_ttl_minutes: int


class ReferenceProfile(BaseModel):
    name: str = ""
    cutsPerMinute: float = 8.0
    avgWarmth: float = 0.0
    avgSaturation: float = 0.28
    avgContrast: float = 0.45
    avgBrightness: float = 0.5
    paceLabel: str = "Sedang"
    colorMood: str = "Netral"
    dominantColor: str = "#E85D3F"
    aspectLabel: str | None = None
    focusZone: str | None = None
    transitionHint: str | None = None
    subtitleStyleHint: str | None = None
    effectHint: str | None = None


class AnalyzeRequest(BaseModel):
    youtube_id: str | None = None
    title: str = ""
    author: str = ""
    description: str = ""
    duration_sec: float = 0.0
    start_sec: float = 0.0
    end_sec: float = 0.0
    target_duration: int = Field(default=75, ge=60, le=180)
    transcript_raw: str = ""
    references: list[ReferenceProfile] = Field(default_factory=list, max_length=5)


class ClipScores(BaseModel):
    hook: int
    contentValue: int
    context: int
    engagement: int
    total: int


class ClipCandidate(BaseModel):
    id: str
    title: str
    hook: str
    summary: str
    reason: str
    start: float
    end: float
    duration: float
    scores: ClipScores
    category: str


class AnalyzeResponse(BaseModel):
    source_type: str = "youtube-embed"
    detected_topic: str
    detected_category: str
    confidence: str
    detection_note: str
    moment_source: Literal["transcript-timed", "structural"]
    candidates: list[ClipCandidate]
    title_suggestions: list[str]
    hooks: list[dict[str, str | bool]]
    template_a: dict[str, object]
    template_b: dict[str, object]
    disclaimer: str


class EditSegment(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)


class SubtitleCueInput(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str


class EditPlan(BaseModel):
    title: str = "CLIPFORGE Short"
    resolution: Literal["720p", "1080p"] = "720p"
    reframe_mode: Literal["template", "cover", "fit-blur"] = "fit-blur"
    crop_x: float = Field(default=0.5, ge=0.0, le=1.0)
    transition: Literal["cut", "fade"] = "cut"
    source_volume: float = Field(default=1.0, ge=0.0, le=1.5)
    segments: list[EditSegment] = Field(default_factory=list)
    subtitles: list[SubtitleCueInput] = Field(default_factory=list)
    rights_confirmed: bool = False


class JobStatusResponse(BaseModel):
    job_id: str
    token: str | None = None
    status: Literal["queued", "processing", "completed", "failed", "cancelled", "expired"]
    stage: str
    percent: int = Field(ge=0, le=100)
    queue_position: int = 0
    eta_sec: int | None = None
    output_size_bytes: int | None = None
    output_filename: str | None = None
    width: int | None = None
    height: int | None = None
    duration_sec: float | None = None
    codec_info: str | None = None
    expires_at: float | None = None
    error: str | None = None
    created_at: float
    updated_at: float
