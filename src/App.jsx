import { useEffect, useState } from 'react';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import StudioView from './components/StudioView';
import AnalysisView from './components/AnalysisView';
import PreviewView from './components/PreviewView';
import ExportView from './components/ExportView';
import { probeDeviceCapabilities } from './engine/deviceCheck';
import {
  analyzeAudioTrack,
  analyzeReferenceVideo,
  analyzeVisualFrames,
  readVideoMetadata,
} from './engine/videoAnalyzer';
import {
  autoDetectContentProfile,
  buildEditorialPackage,
  buildOutputSubtitleCues,
  checkOriginalityAndSimilarity,
  detectBestMoments,
  generateClipCandidates,
  parseTranscriptInput,
} from './engine/contentEngine';
import { recommendTemplates } from './engine/templates';
import {
  clearAllLocalData,
  deleteProjectRecord,
  deleteReferenceProfile,
  getPref,
  listProjects,
  listReferenceProfiles,
  savePref,
  saveProjectRecord,
  saveReferenceProfile,
} from './engine/storage';

const INITIAL_STEPS = [
  { id: 'analyze', label: 'Analisis video & audio', status: 'pending', note: '' },
  { id: 'detect', label: 'Deteksi topik & kategori otomatis', status: 'pending', note: '' },
  { id: 'moments', label: 'Identifikasi peran & momen terbaik', status: 'pending', note: '' },
  { id: 'select', label: 'Kandidat klip & guard 60–180s', status: 'pending', note: '' },
  { id: 'concept', label: 'Konsep, hook & skor 4 dimensi', status: 'pending', note: '' },
  { id: 'narration', label: 'Penyusunan naskah narasi', status: 'pending', note: '' },
  { id: 'subtitle', label: 'Pembuatan & sinkronisasi subtitle', status: 'pending', note: '' },
  { id: 'template', label: 'Rekomendasi 2 gaya editing', status: 'pending', note: '' },
  { id: 'timeline', label: 'Cek originalitas & timeline 9:16', status: 'pending', note: '' },
  { id: 'ready', label: 'Siap preview & rendering MP4', status: 'pending', note: '' },
];

const DEFAULT_REFRAME = {
  mode: 'template', // template | cover | fit-blur
  manualActive: false,
  cropX: 0.5,
  cropY: 0.45,
  zoom: 1.0,
  faceStatus: null,
};

const DEFAULT_SUBTITLE_SETTINGS = {
  fontFamily: 'body', // body | display | mono
  fontSize: 'md', // sm | md | lg
  position: 'bottom', // bottom | center | top
  style: 'box', // box | accent | outline
  emphasizeKeywords: true,
};

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_HISTORY = 25;

export default function App() {
  const [activeTab, setActiveTab] = useState('studio');
  const [capabilities, setCapabilities] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);

  // Source video state
  const [sourceFile, setSourceFile] = useState(null);
  const [sourceUrl, setSourceUrl] = useState(null);
  const [sourceMeta, setSourceMeta] = useState(null);
  const [sourceError, setSourceError] = useState(null);

  // Pengaturan sederhana + konteks YouTube Link opsional
  const [targetDuration, setTargetDuration] = useState(75);
  const [transcriptRaw, setTranscriptRaw] = useState('');
  const [ytContext, setYtContext] = useState(null);

  // Reference video slots (max 5)
  const [references, setReferences] = useState([]);
  const [refBusy, setRefBusy] = useState(false);

  // Pipeline & analysis results
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineSteps, setPipelineSteps] = useState(INITIAL_STEPS);
  const [analysis, setAnalysis] = useState(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [originalityReport, setOriginalityReport] = useState(null);

  // Editable auto-edit state
  const [detectedTopic, setDetectedTopic] = useState('');
  const [detectedCategory, setDetectedCategory] = useState('Edukasi');
  const [segments, setSegments] = useState([]);
  const [subtitleCues, setSubtitleCues] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('dokumenter-bersih');
  const [selectedHookId, setSelectedHookId] = useState('hook-1');
  const [hookText, setHookText] = useState('');
  const [narrationScript, setNarrationScript] = useState('');
  const [reframeSettings, setReframeSettings] = useState(DEFAULT_REFRAME);
  const [subtitleSettings, setSubtitleSettings] = useState(DEFAULT_SUBTITLE_SETTINGS);
  const [transition, setTransition] = useState('cut');
  const [previewSpeed, setPreviewSpeed] = useState(1);

  // Real Undo / Redo History Stack
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);

  // Voiceover
  const [voiceoverBlob, setVoiceoverBlob] = useState(null);
  const [voiceoverUrl, setVoiceoverUrl] = useState(null);
  const [sourceVolume, setSourceVolume] = useState(1.0);
  const [voiceoverVolume, setVoiceoverVolume] = useState(1.0);

  // Approval gate
  const [isApproved, setIsApproved] = useState(false);
  const [copyrightConfirmed, setCopyrightConfirmed] = useState(false);

  // Saved projects & test checklist
  const [savedProjects, setSavedProjects] = useState([]);
  const [testChecklist, setTestChecklist] = useState({});

  const captureSnapshot = () => ({
    segments,
    subtitleCues,
    selectedTemplateId,
    hookText,
    reframeSettings,
    subtitleSettings,
    transition,
  });

  const pushHistory = () => {
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), captureSnapshot()]);
    setFuture([]);
    setIsApproved(false);
  };

  const applySnapshot = (snap) => {
    setSegments(snap.segments);
    setSubtitleCues(snap.subtitleCues);
    setSelectedTemplateId(snap.selectedTemplateId);
    setHookText(snap.hookText);
    setReframeSettings(snap.reframeSettings);
    setSubtitleSettings(snap.subtitleSettings);
    setTransition(snap.transition);
    setIsApproved(false);
  };

  const handleUndo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [captureSnapshot(), ...prev.slice(0, MAX_HISTORY - 1)]);
    applySnapshot(previous);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), captureSnapshot()]);
    applySnapshot(next);
  };

  useEffect(() => {
    probeDeviceCapabilities().then(setCapabilities);
    listReferenceProfiles().then(setReferences);
    listProjects().then(setSavedProjects);
    getPref('poco_x6_checklist', {}).then((saved) => {
      if (saved && typeof saved === 'object') setTestChecklist(saved);
    });

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
    };
  }, [sourceUrl, voiceoverUrl]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } finally {
      setInstallPrompt(null);
    }
  };

  const handleSelectSourceFile = async (file) => {
    setSourceError(null);
    try {
      const meta = await readVideoMetadata(file);
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      setSourceFile(file);
      setSourceUrl(URL.createObjectURL(file));
      setSourceMeta(meta);
      setAnalysis(null);
      setOriginalityReport(null);
      setSelectedCandidateId(null);
      setPipelineSteps(INITIAL_STEPS);
      setPast([]);
      setFuture([]);
      setIsApproved(false);
      setCopyrightConfirmed(false);
    } catch (err) {
      setSourceError(err.message || 'Video tidak dapat dibaca.');
    }
  };

  const handleClearSource = () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    setSourceFile(null);
    setSourceUrl(null);
    setSourceMeta(null);
    setSourceError(null);
    setAnalysis(null);
    setOriginalityReport(null);
    setSelectedCandidateId(null);
    setDetectedTopic('');
    setDetectedCategory('Edukasi');
    setSegments([]);
    setSubtitleCues([]);
    setPast([]);
    setFuture([]);
    setPipelineSteps(INITIAL_STEPS);
    setIsApproved(false);
    setCopyrightConfirmed(false);
  };

  const handleAddReference = async (file) => {
    if (references.length >= 5) return;
    setRefBusy(true);
    try {
      const profile = await analyzeReferenceVideo(file, references.length);
      await saveReferenceProfile(profile);
      setReferences((prev) => [...prev, profile].slice(0, 5));
    } catch (err) {
      setSourceError(`Gagal menganalisis video referensi: ${err.message}`);
    } finally {
      setRefBusy(false);
    }
  };

  const handleRemoveReference = async (id) => {
    await deleteReferenceProfile(id);
    setReferences((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSetVoiceover = (blob) => {
    if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
    setVoiceoverBlob(blob);
    setVoiceoverUrl(blob ? URL.createObjectURL(blob) : null);
  };

  const updateStep = (id, status, note = '') => {
    setPipelineSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, note } : s))
    );
  };

  const handleRunAutoPipeline = async () => {
    if (!sourceFile || !sourceMeta) return;
    setIsAnalyzing(true);
    setIsApproved(false);
    setPast([]);
    setFuture([]);
    setActiveTab('analysis');
    setPipelineSteps(INITIAL_STEPS.map((s) => ({ ...s, status: 'pending', note: '' })));

    try {
      updateStep('analyze', 'running', 'Memindai...');
      const [audio, visual] = await Promise.all([
        analyzeAudioTrack(sourceFile, sourceMeta.duration, () => {}),
        analyzeVisualFrames(sourceFile, sourceMeta.duration, {
          maxSamples: sourceMeta.duration > 180 ? 80 : 64,
          onProgress: (p) => updateStep('analyze', 'running', `${Math.round(p * 100)}%`),
        }),
      ]);
      updateStep('analyze', audio.available ? 'done' : 'warn', `${visual.frames.length} fr`);

      updateStep('detect', 'running', 'Mendeteksi');
      const parsedTranscript = parseTranscriptInput(transcriptRaw);
      const detected = autoDetectContentProfile({
        fileName: sourceFile.name,
        transcriptText: transcriptRaw,
        parsedTranscript,
        visual,
        audio,
        youtubeTitle: ytContext?.title || '',
        youtubeDescription: ytContext?.description || '',
        duration: sourceMeta.duration,
      });
      setDetectedTopic(detected.topic);
      setDetectedCategory(detected.category);
      await delay(80);
      updateStep('detect', detected.confidence === 'Rendah' ? 'warn' : 'done', detected.confidence);

      updateStep('moments', 'running', 'Skoring...');
      await delay(90);
      const moments = detectBestMoments({
        visual,
        audio,
        duration: sourceMeta.duration,
        targetDuration,
      });
      const { annotatedSegments, candidates } = generateClipCandidates({
        segments: moments.segments,
        parsedTranscript,
        detectedTopic: detected.topic,
        detectedCategory: detected.category,
        sourceDuration: sourceMeta.duration,
        targetDuration,
      });
      updateStep('moments', 'done', `${annotatedSegments.length} seg`);

      updateStep('select', 'running', 'Cek durasi');
      await delay(80);
      const guardWarn = moments.durationGuard.status === 'warning';
      updateStep('select', guardWarn ? 'warn' : 'done', `${candidates.length} kandidat`);

      updateStep('concept', 'running', 'Menyusun');
      await delay(80);
      const primaryCand = candidates[0] || null;
      const editorial = buildEditorialPackage({
        topic: primaryCand?.title || detected.topic,
        category: detected.category,
        originalAngle: detected.originalAngle,
        transcriptText: transcriptRaw,
        parsedTranscript,
        segments: annotatedSegments,
        selectedDuration: moments.selectedDuration,
        visual,
        audio,
      });
      updateStep('concept', 'done', primaryCand ? `Skor ${primaryCand.scores.total}` : `${editorial.hooks.length} hook`);

      updateStep('narration', 'running', '');
      await delay(60);
      updateStep('narration', 'done', 'Draft siap');

      updateStep('subtitle', 'running', '');
      await delay(60);
      updateStep('subtitle', parsedTranscript.mode === 'none' ? 'warn' : 'done', `${editorial.subtitleCues.length} cue`);

      updateStep('template', 'running', 'Mencocokkan');
      await delay(80);
      const templateRecs = recommendTemplates({
        visual,
        audio,
        category: detected.category,
        references,
      });
      updateStep('template', 'done', '2 gaya');

      updateStep('timeline', 'running', 'Originalitas');
      const originality = checkOriginalityAndSimilarity({
        topic: detected.topic,
        hook: editorial.hooks[0].text,
        candidates,
        savedProjects,
        subtitleCount: editorial.subtitleCues.length,
        hasVoiceover: Boolean(voiceoverBlob),
      });
      setOriginalityReport(originality);

      setSegments(annotatedSegments);
      setSubtitleCues(editorial.subtitleCues);
      setSelectedCandidateId(primaryCand?.id || null);
      setSelectedTemplateId(templateRecs.primary.template.id);
      setSelectedHookId(editorial.selectedHookId);
      setHookText(editorial.hooks[0].text);
      setNarrationScript(editorial.narrationScript);
      setReframeSettings(DEFAULT_REFRAME);
      await delay(70);
      updateStep('timeline', originality.warnings.length > 0 ? 'warn' : 'done', `Orig ${originality.score}`);

      updateStep('ready', 'done', 'Tinjau');

      const resultPkg = {
        id: `proj-${Date.now()}`,
        meta: sourceMeta,
        audio,
        visual,
        detected,
        segments: annotatedSegments,
        clipCandidates: candidates,
        selectedDuration: moments.selectedDuration,
        durationGuard: moments.durationGuard,
        editorial,
        templateRecs,
        parsedTranscript,
        createdAt: Date.now(),
      };
      setAnalysis(resultPkg);

      const saved = await saveProjectRecord({
        id: resultPkg.id,
        title: detected.topic || sourceFile.name,
        category: detected.category,
        duration: Math.round(moments.selectedDuration),
        templateId: templateRecs.primary.template.id,
        resolution: 'draf',
      });
      setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    } catch (err) {
      updateStep('analyze', 'warn', 'Gagal');
      setSourceError(`Analisis gagal: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectCandidate = (candId) => {
    const cand = analysis?.clipCandidates?.find((c) => c.id === candId);
    if (!cand) return;
    pushHistory();
    setSelectedCandidateId(candId);
    const idSet = new Set(cand.segmentIds);
    const nextSegs = (analysis.segments || []).map((s) => ({
      ...s,
      included: idSet.has(s.id),
    }));
    setSegments(nextSegs);
    setHookText(cand.hook);
    const remapped = buildOutputSubtitleCues({
      parsedTranscript: analysis.parsedTranscript,
      segments: nextSegs,
      selectedDuration: cand.duration,
      hookText: cand.hook,
      topic: cand.title,
    });
    setSubtitleCues(remapped);
  };

  const handleSelectHook = (hookId) => {
    const found = analysis?.editorial?.hooks?.find((h) => h.id === hookId);
    if (found) {
      pushHistory();
      setSelectedHookId(hookId);
      setHookText(found.text);
    }
  };

  const handleUpdateSegments = (nextSegments) => {
    pushHistory();
    setSegments(nextSegments);
    if (analysis) {
      const nextDur = nextSegments.filter((s) => s.included).reduce((a, s) => a + s.duration, 0);
      if (analysis.parsedTranscript?.mode === 'timed') {
        const remapped = buildOutputSubtitleCues({
          parsedTranscript: analysis.parsedTranscript,
          segments: nextSegments,
          selectedDuration: nextDur,
          hookText,
          topic: detectedTopic,
        });
        setSubtitleCues(remapped);
      }
    }
  };

  const handleExportComplete = async (result) => {
    if (!analysis) return;
    const saved = await saveProjectRecord({
      id: analysis.id,
      title: detectedTopic || sourceFile?.name || 'Short',
      category: detectedCategory,
      duration: Math.round(result.duration),
      templateId: selectedTemplateId,
      resolution: `${result.width}x${result.height} ${result.container}`,
    });
    setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
  };

  const handleDeleteProject = async (id) => {
    await deleteProjectRecord(id);
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
  };

  const handleClearAll = async () => {
    await clearAllLocalData();
    setSavedProjects([]);
    setReferences([]);
    setTestChecklist({});
  };

  const handleToggleTestCheck = async (id) => {
    const next = { ...testChecklist, [id]: !testChecklist[id] };
    setTestChecklist(next);
    await savePref('poco_x6_checklist', next);
  };

  return (
    <div className="app-shell">
      <TopBar
        capabilities={capabilities}
        online={online}
        installPrompt={installPrompt}
        onInstall={handleInstallPwa}
      />

      <main className="main-content">
        {activeTab === 'studio' && (
          <StudioView
            sourceFile={sourceFile}
            sourceUrl={sourceUrl}
            sourceMeta={sourceMeta}
            sourceError={sourceError}
            onSelectSourceFile={handleSelectSourceFile}
            onClearSource={handleClearSource}
            targetDuration={targetDuration}
            onChangeTargetDuration={setTargetDuration}
            transcriptRaw={transcriptRaw}
            onChangeTranscript={setTranscriptRaw}
            ytContext={ytContext}
            onChangeYtContext={setYtContext}
            references={references}
            onAddReference={handleAddReference}
            onRemoveReference={handleRemoveReference}
            refBusy={refBusy}
            isAnalyzing={isAnalyzing}
            onRunAutoPipeline={handleRunAutoPipeline}
            capabilities={capabilities}
          />
        )}

        {activeTab === 'analysis' && (
          <AnalysisView
            pipelineSteps={pipelineSteps}
            analysis={analysis}
            selectedCandidateId={selectedCandidateId}
            onSelectCandidate={handleSelectCandidate}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { pushHistory(); setSelectedTemplateId(id); }}
            selectedHookId={selectedHookId}
            onSelectHook={handleSelectHook}
            originalityReport={originalityReport}
            onGoPreview={() => setActiveTab('preview')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'preview' && (
          <PreviewView
            sourceUrl={sourceUrl}
            sourceMeta={sourceMeta}
            analysis={analysis}
            segments={segments}
            onUpdateSegments={handleUpdateSegments}
            subtitleCues={subtitleCues}
            onUpdateSubtitleCues={(next) => { pushHistory(); setSubtitleCues(next); }}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { pushHistory(); setSelectedTemplateId(id); }}
            hookText={hookText}
            onChangeHookText={(val) => { pushHistory(); setHookText(val); }}
            title={detectedTopic}
            category={detectedCategory}
            narrationScript={narrationScript}
            onChangeNarration={setNarrationScript}
            voiceoverBlob={voiceoverBlob}
            voiceoverUrl={voiceoverUrl}
            onSetVoiceover={handleSetVoiceover}
            sourceVolume={sourceVolume}
            onChangeSourceVolume={setSourceVolume}
            voiceoverVolume={voiceoverVolume}
            onChangeVoiceoverVolume={setVoiceoverVolume}
            reframeSettings={reframeSettings}
            onChangeReframe={(next) => { pushHistory(); setReframeSettings(next); }}
            subtitleSettings={subtitleSettings}
            onChangeSubtitleSettings={(next) => { pushHistory(); setSubtitleSettings(next); }}
            transition={transition}
            onChangeTransition={(next) => { pushHistory(); setTransition(next); }}
            previewSpeed={previewSpeed}
            onChangePreviewSpeed={setPreviewSpeed}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            isApproved={isApproved}
            onToggleApprove={setIsApproved}
            copyrightConfirmed={copyrightConfirmed}
            onToggleCopyright={setCopyrightConfirmed}
            onGoExport={() => setActiveTab('export')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            capabilities={capabilities}
            sourceFile={sourceFile}
            analysis={analysis}
            segments={segments}
            subtitleCues={subtitleCues}
            selectedTemplateId={selectedTemplateId}
            hookText={hookText}
            title={detectedTopic}
            category={detectedCategory}
            voiceoverBlob={voiceoverBlob}
            sourceVolume={sourceVolume}
            voiceoverVolume={voiceoverVolume}
            reframeSettings={reframeSettings}
            subtitleSettings={subtitleSettings}
            transition={transition}
            isApproved={isApproved}
            copyrightConfirmed={copyrightConfirmed}
            savedProjects={savedProjects}
            onDeleteProject={handleDeleteProject}
            onClearAllData={handleClearAll}
            testChecklist={testChecklist}
            onToggleTestCheck={handleToggleTestCheck}
            onExportComplete={handleExportComplete}
            onGoPreview={() => setActiveTab('preview')}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onChange={setActiveTab}
        hasAnalysis={Boolean(analysis)}
        hasWarning={analysis?.durationGuard?.status === 'warning'}
        isApproved={isApproved && copyrightConfirmed}
      />
    </div>
  );
}
