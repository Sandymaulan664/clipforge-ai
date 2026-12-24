"""Mesin analisis teks/transkrip sah, kandidat klip 4 dimensi, & rekomendasi Gaya A/B."""

from __future__ import annotations

import re

from .models import AnalyzeRequest, AnalyzeResponse, ClipCandidate, ClipScores, ReferenceProfile

CATEGORY_KEYWORDS: list[tuple[str, list[str]]] = [
    ("Sains dan teknologi", ["sains", "fisika", "kimia", "biologi", "cahaya", "langit", "rayleigh", "teknologi", "ai", "komputer", "hp", "android", "satelit", "gps", "energi", "planet"]),
    ("Sejarah yang terverifikasi", ["sejarah", "abad", "kerajaan", "nusantara", "majapahit", "sriwijaya", "perang", "kemerdekaan", "arsip", "kuno", "peradaban"]),
    ("Dokumenter informatif", ["dokumenter", "investigasi", "laporan", "ekspedisi", "ekosistem", "alam", "samudra", "hutan", "budaya", "industri"]),
    ("Cerita inspiratif", ["inspiratif", "kisah", "perjuangan", "semangat", "motivasi", "bangkit", "mimpi", "ketekunan", "pelajaran hidup"]),
    ("Fakta menarik", ["fakta", "tahukah", "unik", "menarik", "mengapa", "kenapa", "ternyata", "fenomena"]),
    ("Pengetahuan umum", ["ekonomi", "uang", "keuangan", "hukum", "bahasa", "geografi", "psikologi", "kesehatan", "otak"]),
    ("Edukasi", ["belajar", "edukasi", "penjelasan", "tutorial", "cara kerja", "panduan", "konsep", "prinsip", "materi", "ringkasan"]),
]

TEMPLATES = [
    {"id": "dokumenter-bersih", "name": "Dokumenter Bersih", "family": "editorial", "pace": "Tenang", "bestFor": ["Dokumenter informatif", "Sejarah yang terverifikasi", "Cerita inspiratif"]},
    {"id": "sains-dinamis", "name": "Sains Dinamis", "family": "modern", "pace": "Cepat", "bestFor": ["Sains dan teknologi", "Edukasi", "Fakta menarik"]},
    {"id": "arsip-sejarah", "name": "Arsip Sejarah", "family": "vintage", "pace": "Tenang", "bestFor": ["Sejarah yang terverifikasi", "Dokumenter informatif", "Pengetahuan umum"]},
    {"id": "editorial-minimalis", "name": "Editorial Minimalis", "family": "minimal", "pace": "Sedang", "bestFor": ["Pengetahuan umum", "Edukasi", "Sains dan teknologi"]},
    {"id": "fakta-cepat", "name": "Fakta Cepat", "family": "kinetic", "pace": "Cepat", "bestFor": ["Fakta menarik", "Edukasi", "Pengetahuan umum"]},
    {"id": "kisah-hangat", "name": "Kisah Hangat", "family": "story", "pace": "Sedang", "bestFor": ["Cerita inspiratif", "Dokumenter informatif", "Edukasi"]},
]

HOOK_SIGNALS = re.compile(
    r"\b(mengapa|kenapa|bagaimana|tahukah|fakta|intinya|kesimpulannya|prinsip|penting|contoh|artinya|sebenarnya)\b",
    re.IGNORECASE,
)


def _parse_ts(raw: str) -> float:
    clean = raw.strip().replace(",", ".")
    parts = [float(p) for p in clean.split(":") if p]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    return parts[0] if parts else 0.0


def parse_transcript(raw_text: str) -> tuple[str, list[dict[str, float | str]], str]:
    text = (raw_text or "").strip()
    if not text:
        return "none", [], ""

    if "-->" in text:
        cleaned = re.sub(r"^WEBVTT[^\n]*\n*", "", text, flags=re.IGNORECASE)
        blocks = re.split(r"\n\s*\n", cleaned)
        cues: list[dict[str, float | str]] = []
        for block in blocks:
            lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
            t_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), -1)
            if t_idx == -1:
                continue
            s_raw, e_raw = lines[t_idx].split("-->", 1)
            start = _parse_ts(s_raw)
            end = _parse_ts(e_raw.strip().split()[0])
            cue_text = re.sub(r"<[^>]+>", "", " ".join(lines[t_idx + 1 :])).strip()
            if cue_text and end > start:
                cues.append({"start": start, "end": end, "text": cue_text})
        if cues:
            plain = " ".join(str(c["text"]) for c in cues)
            return "timed", cues, plain

    return "plain", [], text


def _detect_topic_category(title: str, description: str, plain_transcript: str, duration: float) -> tuple[str, str, str, str]:
    corpus = " ".join(p for p in [title, description, plain_transcript] if p).lower()
    best_cat = "Edukasi"
    best_hits = 0
    matched: list[str] = []

    if corpus:
        for cat, words in CATEGORY_KEYWORDS:
            hits = 0
            found: list[str] = []
            for w in words:
                if w in corpus:
                    hits += 2 if " " in w else 1
                    found.append(w)
            if hits > best_hits:
                best_hits = hits
                best_cat = cat
                matched = found[:4]

    if title.strip():
        topic = title.strip()[:90]
        src = "Judul YouTube"
    elif plain_transcript:
        first = re.split(r"(?<=[.!?])\s+", plain_transcript.strip())[0]
        topic = first[:84]
        src = "Kalimat awal transkrip"
    else:
        topic = f"Ringkasan Video ({int(round(duration))} dtk)" if duration > 0 else "Ringkasan Video"
        src = "Label dasar"

    confidence = "Tinggi" if best_hits >= 3 else "Sedang" if best_hits >= 1 else "Rendah"
    note = (
        f"Otomatis dari {src} · kata kunci: {', '.join(matched)}."
        if matched
        else "Data kata kunci terbatas; memakai kategori default Edukasi tanpa mengarang topik."
    )
    return topic, best_cat, confidence, note


def _recommend_ab(category: str, references: list[ReferenceProfile]) -> tuple[dict[str, object], dict[str, object]]:
    ref_cpm = sum(r.cutsPerMinute for r in references) / len(references) if references else None
    scored = []
    for tpl in TEMPLATES:
        score = 50
        reasons: list[str] = []
        if category in tpl["bestFor"]:
            score += 22
            reasons.append(f'Selaras kategori "{category}"')
        if ref_cpm is not None:
            if ref_cpm >= 15 and tpl["pace"] == "Cepat":
                score += 18
                reasons.append(f"Ritme cepat ({ref_cpm:.1f} cut/mnt)")
            elif 6 <= ref_cpm < 15 and tpl["pace"] == "Sedang":
                score += 16
                reasons.append(f"Tempo sedang ({ref_cpm:.1f} cut/mnt)")
            elif ref_cpm < 6 and tpl["pace"] == "Tenang":
                score += 18
                reasons.append(f"Tempo tenang ({ref_cpm:.1f} cut/mnt)")
            reasons.append(f"Mengikuti {len(references)} video referensi")
        scored.append({"template": tpl, "score": min(99, score), "reason": " · ".join(reasons[:3]) or "Gaya serbaguna 9:16"})

    scored.sort(key=lambda item: int(item["score"]), reverse=True)
    primary = scored[0]
    alt = next((s for s in scored[1:] if s["template"]["family"] != primary["template"]["family"]), scored[1])

    tpl_a = {
        **primary,
        "label": "Gaya A — Mendekati Referensi" if references else "Gaya A — Paling Sesuai Konten",
    }
    tpl_b = {
        **alt,
        "label": "Gaya B — Alternatif Kreatif",
        "reason": f'Kontras visual dari "{primary["template"]["name"]}": {alt["reason"]}',
    }
    return tpl_a, tpl_b


def run_analysis(req: AnalyzeRequest) -> AnalyzeResponse:
    mode, cues, plain = parse_transcript(req.transcript_raw)
    topic, category, confidence, note = _detect_topic_category(
        req.title, req.description, plain, req.duration_sec
    )
    target = max(60, min(180, req.target_duration))
    safe_dur = max(0.0, req.duration_sec)
    candidates: list[ClipCandidate] = []
    moment_source = "structural"

    if mode == "timed" and cues:
        moment_source = "transcript-timed"
        max_t = safe_dur if safe_dur > 0 else max(float(c["end"]) for c in cues)
        win = min(target, max(60.0, max_t))
        step = max(20.0, win / 2.0)
        s = 0.0
        while s < max_t and len(candidates) < 5:
            e = min(max_t, s + win)
            if e - s < min(30.0, max_t):
                break
            in_win = [c for c in cues if float(c["end"]) > s and float(c["start"]) < e]
            if in_win:
                joined = " ".join(str(c["text"]) for c in in_win)
                words = joined.split()
                hits = len(HOOK_SIGNALS.findall(joined))
                has_q = "?" in str(in_win[0]["text"])
                hook_s = min(97, 60 + (12 if has_q else 0) + min(18, hits * 4))
                content_s = min(97, 58 + min(22, len(words) // 6) + min(12, hits * 3))
                context_s = 86 if 60 <= (e - s) <= 180 else 58
                engage_s = min(95, 58 + (8 if has_q else 0) + min(16, hits * 4))
                total = round(0.3 * hook_s + 0.3 * content_s + 0.2 * context_s + 0.2 * engage_s)
                candidates.append(
                    ClipCandidate(
                        id=f"cand-{len(candidates) + 1}",
                        title=f"{topic} (Kandidat #{len(candidates) + 1})",
                        hook=str(in_win[0]["text"])[:110],
                        summary=joined[:140] + ("..." if len(joined) > 140 else ""),
                        reason=f"Terdeteksi {hits} penanda penjelasan & {len(words)} kata transkrip.",
                        start=round(s, 1),
                        end=round(e, 1),
                        duration=round(e - s, 1),
                        scores=ClipScores(
                            hook=hook_s,
                            contentValue=content_s,
                            context=context_s,
                            engagement=engage_s,
                            total=total,
                        ),
                        category=category,
                    )
                )
            s += step
        candidates.sort(key=lambda c: c.scores.total, reverse=True)
    else:
        win = min(float(target), safe_dur) if safe_dur > 0 else float(target)
        starts = [0.0]
        if safe_dur > win + 20:
            starts.append(round((safe_dur - win) / 2.0, 1))
        if safe_dur > win * 1.6:
            starts.append(round(safe_dur - win, 1))
        labels = ["Pembuka", "Tengah (Inti)", "Akhir (Ringkasan)"]
        for idx, s in enumerate(starts):
            e = min(safe_dur, s + win) if safe_dur > 0 else s + win
            dur = max(1.0, e - s)
            ctx_s = 82 if 60 <= dur <= 180 else 54
            total = round(0.3 * 64 + 0.3 * 58 + 0.2 * ctx_s + 0.2 * 62)
            candidates.append(
                ClipCandidate(
                    id=f"cand-{idx + 1}",
                    title=f"{topic} — {labels[idx]}",
                    hook=f"Poin utama tentang {topic.lower()} yang perlu diketahui.",
                    summary=f"Jendela waktu struktural {int(s)}–{int(e)} dtk (tanpa transkrip bertimestamp).",
                    reason="Saran jendela waktu struktural tanpa mengarang isi audio YouTube.",
                    start=round(s, 1),
                    end=round(e, 1),
                    duration=round(dur, 1),
                    scores=ClipScores(hook=64, contentValue=58, context=ctx_s, engagement=62, total=total),
                    category=category,
                )
            )

    clean_topic = re.sub(r"[.?!]+$", "", topic).strip()
    hooks = [
        {"id": "hook-1", "style": "Pertanyaan Edukatif", "text": f"Pernah penasaran tentang {clean_topic.lower()}? Ini ringkasan intinya.", "recommended": True},
        {"id": "hook-2", "style": "Konteks Langsung", "text": f"Dalam {target} detik, kita bahas inti dari {clean_topic}.", "recommended": False},
        {"id": "hook-3", "style": "Sudut Pandang Orisinal", "text": f"Hal penting yang sering terlewat dari {clean_topic} ada pada konsep dasarnya.", "recommended": False},
    ]
    title_suggestions = [
        clean_topic,
        f"Intisari {clean_topic} ({target} dtk)",
        f"{category}: {clean_topic}",
    ]

    tpl_a, tpl_b = _recommend_ab(category, req.references)
    return AnalyzeResponse(
        detected_topic=topic,
        detected_category=category,
        confidence=confidence,
        detection_note=note,
        moment_source=moment_source,
        candidates=candidates,
        title_suggestions=title_suggestions,
        hooks=hooks,
        template_a=tpl_a,
        template_b=tpl_b,
        disclaimer="Skor kandidat merupakan estimasi internal berbasis metadata/transkrip yang tersedia — bukan jaminan viral.",
    )
