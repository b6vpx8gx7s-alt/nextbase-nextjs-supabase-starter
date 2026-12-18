'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Upload, Square, RefreshCw, X, Loader2, CheckCircle2, ShieldAlert, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { TechniqueEngine, type Landmark, type PoseFrame } from '@/lib/technique/engine';
import type { AnalysisSummary, ClientLimit, EffectiveSpec, Measures } from '@/lib/technique/types';
import { JOINT_LABEL, limitHuman } from '@/lib/technique/types';

const MP_VERSION = '0.10.14';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const CON: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];
const JIDX: Record<string, [number, number]> = {
  knee: [25, 26], hip: [23, 24], elbow: [13, 14], shoulder: [11, 12], body: [23, 24], torso: [11, 12], arm: [13, 14],
};
const STATUS_TXT = ['Bien', 'Revisar', 'Corregir'];
const STATUS_CLS = ['text-green-600', 'text-amber-600', 'text-red-600'];
const DOT_CLS = ['bg-green-500', 'bg-amber-500', 'bg-red-500'];

type Landmarker = {
  detectForVideo: (v: HTMLVideoElement, ts: number) => { landmarks: Landmark[][]; worldLandmarks?: Landmark[][] };
  close: () => void;
};

let landmarkerPromise: Promise<Landmarker> | null = null;
function loadLandmarker(): Promise<Landmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { PoseLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const fs = await FilesetResolver.forVisionTasks(WASM_URL);
      const opt = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO' as const,
        numPoses: 4,
      });
      try {
        return (await PoseLandmarker.createFromOptions(fs, opt('GPU'))) as unknown as Landmarker;
      } catch {
        return (await PoseLandmarker.createFromOptions(fs, opt('CPU'))) as unknown as Landmarker;
      }
    })().catch((e) => {
      landmarkerPromise = null;
      throw e;
    });
  }
  return landmarkerPromise;
}

interface Props {
  exerciseId: string;
  exerciseName: string;
  /** Solo cuando graba el entrenador */
  clientId?: string;
  /** Entrenador probando la ficha: no guarda nada ni aplica límites de clientes. */
  testMode?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function TechniqueAnalyzer({ exerciseId, exerciseName, clientId, testMode = false, onClose, onSaved }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sampleRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<TechniqueEngine | null>(null);
  const lmkRef = useRef<Landmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFrameRef = useRef<PoseFrame | null>(null);
  const lastVTRef = useRef(-1);
  const modeRef = useRef<'cam' | 'file' | null>(null);
  const mirrorRef = useRef(false);

  const [spec, setSpec] = useState<EffectiveSpec | null>(null);
  const [limits, setLimits] = useState<ClientLimit[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [running, setRunning] = useState(false);
  const [hint, setHint] = useState('');
  const [diag, setDiag] = useState<TechniqueEngine['diag']>(null);
  const [liveAlert, setLiveAlert] = useState<{ level: 'advertencia' | 'alto'; text: string } | null>(null);
  const [live, setLive] = useState<Measures | null>(null);
  const [match, setMatch] = useState<number | null>(null);
  const [summary, setSummary] = useState<AnalysisSummary | null>(null);
  const [selRep, setSelRep] = useState(-1);
  const [finished, setFinished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [mirror, setMirror] = useState(false);

  // 1) Ficha + límites
  useEffect(() => {
    const q = new URLSearchParams({ exercise_id: exerciseId });
    if (clientId) q.set('client_id', clientId);
    fetch(`/api/gym/technique/session?${q}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('No se pudo cargar la ficha'))))
      .then((d: { spec: EffectiveSpec; limits: ClientLimit[] }) => {
        setSpec(d.spec);
        setLimits(d.limits ?? []);
        if (!d.spec?.analyzable) setLoadError(d.spec?.not_analyzable_reason ?? 'Este ejercicio no se puede analizar por video.');
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [exerciseId, clientId]);

  // 2) Modelo de postura (corre en el dispositivo)
  useEffect(() => {
    let alive = true;
    loadLandmarker()
      .then((l) => { if (alive) { lmkRef.current = l; setModelReady(true); } })
      .catch(() => alive && setLoadError('No se pudo cargar el modelo de postura. Revisa tu conexión.'));
    return () => { alive = false; };
  }, []);

  const stopSource = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRunning(false);
  }, []);

  useEffect(() => () => stopSource(), [stopSource]);

  const draw = useCallback((target: Landmark[] | null, others: Landmark[][], m: Measures | null) => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const W = cv.width, H = cv.height, mir = mirrorRef.current;
    const P = (lm: Landmark[], i: number) => ({ x: (mir ? 1 - lm[i].x : lm[i].x) * W, y: lm[i].y * H, v: lm[i].visibility ?? 1 });
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(170,170,170,.35)';
    ctx.lineWidth = Math.max(1, W / 400);
    for (const lm of others)
      for (const [a, b] of CON) {
        const A = P(lm, a), B = P(lm, b);
        if (A.v < 0.3 || B.v < 0.3) continue;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }
    if (!target || !m) return;
    const lw = Math.max(2, W / 200);
    ctx.lineWidth = lw;
    const mine = (i: number) => (i % 2 === 1) === (m.o === 0);
    for (const [a, b] of CON) {
      const A = P(target, a), B = P(target, b);
      if (A.v < 0.3 || B.v < 0.3) continue;
      ctx.strokeStyle = mine(a) && mine(b) ? '#d4ff3a' : 'rgba(212,255,58,.3)';
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    for (const i of [11, 13, 15, 23, 25, 27].map((x) => x + m.o)) {
      const p = P(target, i);
      ctx.beginPath(); ctx.arc(p.x, p.y, lw * 1.6, 0, 7); ctx.fill();
    }
    const joint = engineRef.current?.spec.joint ?? 'knee';
    const j = P(target, JIDX[joint][m.o]);
    const fs = Math.max(16, W / 18);
    ctx.font = `700 ${fs}px Inter, sans-serif`;
    const txt = `${Math.round((m as unknown as Record<string, number>)[joint])}°`;
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(j.x + fs * 0.6, j.y - fs, tw + fs * 0.6, fs * 1.3);
    ctx.fillStyle = '#3fd0c9';
    ctx.fillText(txt, j.x + fs * 0.9, j.y);
  }, []);

  const grabPixels = useCallback((video: HTMLVideoElement) => {
    if (!sampleRef.current) sampleRef.current = document.createElement('canvas');
    const sc = sampleRef.current;
    const w = 160, h = Math.max(1, Math.round((160 * video.videoHeight) / video.videoWidth));
    if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; }
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    if (!sctx) return null;
    sctx.drawImage(video, 0, 0, w, h);
    return { data: sctx.getImageData(0, 0, w, h).data, w, h };
  }, []);

  const loop = useCallback(() => {
    rafRef.current = requestAnimationFrame(loop);
    const video = videoRef.current, cv = canvasRef.current, eng = engineRef.current, lmk = lmkRef.current;
    if (!video || !cv || !eng || !lmk || video.readyState < 2 || !video.videoWidth) return;
    if (modeRef.current === 'file') {
      if (video.currentTime === lastVTRef.current) return;
      lastVTRef.current = video.currentTime;
    }
    if (cv.width !== video.videoWidth || cv.height !== video.videoHeight) {
      cv.width = video.videoWidth;
      cv.height = video.videoHeight;
    }
    const now = performance.now();
    const res = lmk.detectForVideo(video, now);
    const frame: PoseFrame = { landmarks: res.landmarks ?? [], worldLandmarks: res.worldLandmarks };
    lastFrameRef.current = frame;
    const t = modeRef.current === 'file' ? video.currentTime * 1000 : now;
    const out = eng.process(frame, cv.width, cv.height, t, now, frame.landmarks.length ? grabPixels(video) : null);
    draw(out.target, out.others, out.measures);
    setHint(out.hint);
    if (testMode) setDiag(eng.diag ? { ...eng.diag } : null);
    setLiveAlert(out.liveAlert);
    setMatch(out.match);
    if (out.measures) setLive({ ...out.measures });
    if (out.liveAlert?.level === 'alto') {
      try { navigator.vibrate?.(120); } catch { /* iOS no vibra */ }
    }
    if (out.repsChanged) {
      const s = eng.summary();
      setSummary(s);
      setSelRep(s.reps.length - 1);
    }
  }, [draw, grabPixels]);

  const start = useCallback(() => {
    if (!spec?.spec) return;
    engineRef.current = new TechniqueEngine(spec.spec, limits);
    lastVTRef.current = -1;
    setSummary(null);
    setSelRep(-1);
    setFinished(false);
    setSaved(false);
    setRunning(true);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(loop);
  }, [spec, limits, loop]);

  const startCamera = useCallback(async (face: 'user' | 'environment') => {
    stopSource();
    const video = videoRef.current;
    if (!video) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1280 } }, audio: false });
      streamRef.current = stream;
      video.removeAttribute('src');
      video.srcObject = stream;
      modeRef.current = 'cam';
      mirrorRef.current = face === 'user';
      setMirror(face === 'user');
      await video.play();
      start();
    } catch (e) {
      toast.error(`No se pudo abrir la cámara${e instanceof Error ? `: ${e.message}` : ''}`);
    }
  }, [start, stopSource]);

  const startFile = useCallback(async (file: File) => {
    stopSource();
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = null;
    video.src = URL.createObjectURL(file);
    modeRef.current = 'file';
    mirrorRef.current = false;
    setMirror(false);
    video.playbackRate = 0.5;
    try {
      await video.play();
      start();
    } catch {
      toast.error('No se pudo reproducir el video');
    }
  }, [start, stopSource]);

  const finish = useCallback(() => {
    stopSource();
    videoRef.current?.pause();
    const eng = engineRef.current;
    if (!eng) return;
    eng.finish();
    const s = eng.summary();
    setSummary(s);
    setSelRep(s.reps.length ? 0 : -1);
    setFinished(true);
    setLiveAlert(null);
    setHint('');
  }, [stopSource]);

  const save = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng || !summary?.reps_count) return;
    setSaving(true);
    try {
      const res = await fetch('/api/gym/technique/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exercise_id: exerciseId, client_id: clientId, summary, violations: eng.violations() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Error al guardar');
      setSaved(true);
      toast.success('Análisis guardado');
      window.dispatchEvent(new Event('technique-analysis-saved'));
      onSaved?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  }, [summary, exerciseId, clientId, onSaved]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cv = canvasRef.current, eng = engineRef.current, frame = lastFrameRef.current, video = videoRef.current;
    if (!cv || !eng || !frame?.landmarks.length || !video || !running) return;
    const r = cv.getBoundingClientRect();
    const k = Math.min(r.width / cv.width, r.height / cv.height);
    const ox = (r.width - cv.width * k) / 2, oy = (r.height - cv.height * k) / 2;
    let nx = (e.clientX - r.left - ox) / k / cv.width;
    const ny = (e.clientY - r.top - oy) / k / cv.height;
    if (mirrorRef.current) nx = 1 - nx;
    if (eng.lockAt(nx, ny, frame, grabPixels(video))) {
      setSummary(null);
      toast.success('Persona fijada: solo se mide a esta persona');
    }
  };

  const s = spec?.spec;
  const isHold = s?.kind === 'hold';
  const rep = summary && selRep >= 0 ? summary.reps[selRep] : null;
  const ready = modelReady && !!s && !loadError;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{testMode ? 'Prueba de la ficha (no se guarda)' : 'Análisis de técnica'}</p>
          <h2 className="truncate text-base font-semibold">{exerciseName}</h2>
        </div>
        <button type="button" onClick={() => { stopSource(); onClose(); }} className="rounded-md p-2 hover:bg-muted" aria-label="Cerrar">
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-5xl gap-4 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <section className="space-y-3">
            {limits.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Límites de tu entrenador</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {limits.map((l) => (
                      <li key={l.id}>
                        {limitHuman(l)}
                        {l.warn_angle != null && <span className="text-xs"> · aviso desde {l.warn_angle}°</span>}
                        {l.motivo && <span className="text-xs text-amber-800/80 dark:text-amber-200/80"> · {l.motivo}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {loadError ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{loadError}</div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => startCamera(facing)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" /> {running && modeRef.current === 'cam' ? 'Reiniciar' : 'Usar cámara'}
                  </button>
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => {
                      const next = facing === 'user' ? 'environment' : 'user';
                      setFacing(next);
                      if (running && modeRef.current === 'cam') startCamera(next);
                    }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm disabled:opacity-50"
                  >
                    <RefreshCw className="h-4 w-4" /> {facing === 'user' ? 'Frontal' : 'Trasera'}
                  </button>
                  <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${!ready ? 'pointer-events-none opacity-50' : ''}`}>
                    <Upload className="h-4 w-4" /> Subir video
                    <input
                      type="file"
                      accept="video/*"
                      hidden
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) startFile(f); e.target.value = ''; }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!running}
                    onClick={finish}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-300 px-3 text-sm text-red-700 disabled:opacity-40"
                  >
                    <Square className="h-4 w-4" /> Terminar
                  </button>
                </div>
                {!modelReady && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando modelo de postura (la primera vez tarda un poco)…
                  </p>
                )}
                {testMode && (
                  <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    Modo prueba: haz unas repeticiones y compara los valores medidos con los rangos de la ficha para ajustarlos.
                  </p>
                )}
                {!testMode && spec?.status === 'borrador' && (
                  <p className="text-xs text-muted-foreground">Ficha en versión beta: los rangos se están afinando.</p>
                )}
              </>
            )}

            <div className="relative mx-auto aspect-[9/16] max-h-[65vh] w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                onEnded={() => modeRef.current === 'file' && finish()}
                className={`absolute inset-0 h-full w-full object-contain ${mirror ? '-scale-x-100' : ''}`}
              />
              <canvas ref={canvasRef} onClick={onCanvasClick} className="absolute inset-0 h-full w-full object-contain" />
              {liveAlert && (
                <div
                  role="alert"
                  className={`absolute inset-x-3 top-3 rounded-lg px-3 py-2 text-center text-sm font-bold text-white ${liveAlert.level === 'alto' ? 'bg-red-600/95' : 'bg-amber-500/95'}`}
                >
                  ⚠️ {liveAlert.text}
                </div>
              )}
              {!running && !finished && !loadError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/80">
                  <Video className="h-8 w-8" />
                  <p>
                    Pon el teléfono fijo, de {s?.camera_view === 'frontal' ? 'frente' : 'lado'}, a 2–3 m. Que se vea tu cuerpo completo.
                  </p>
                </div>
              )}
              {testMode && diag && running && (
                <div className="absolute inset-x-3 top-3 rounded-lg bg-black/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-white">
                  <div>
                    Estado: <b>{diag.state}</b>
                    {diag.why.length > 0 && <span className="text-amber-300"> ({diag.why.join(', ')})</span>}
                  </div>
                  <div>
                    {JOINT_LABEL[diag.joint as keyof typeof JOINT_LABEL] ?? diag.joint} {Math.round(diag.value)}°
                    {diag.base != null && <> · base {Math.round(diag.base)}° · sube {Math.round(diag.value - diag.base)}°</>}
                    {' '}· piernas {Math.round(diag.jv * 100)}% · pie {Math.round(diag.fv * 100)}%
                  </div>
                </div>
              )}
              {hint && <div className="absolute inset-x-3 bottom-3 rounded-lg bg-black/65 px-3 py-2 text-center text-xs text-white">{hint}</div>}
            </div>
            <p className="text-xs text-muted-foreground">
              El video no sale de tu teléfono: solo se guardan los ángulos y tiempos. Si hay más gente, toca tu cuerpo en el video para fijarte.
            </p>
          </section>

          <section className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-2xl font-bold tabular-nums">
                  {isHold ? (summary?.reps.at(-1)?.hold?.total.toFixed(0) ?? '0') : (summary?.reps_count ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground">{isHold ? 'segundos' : 'repeticiones'}</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-2xl font-bold tabular-nums">{summary?.avg_score ?? '–'}</p>
                <p className="text-xs text-muted-foreground">puntuación</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-2xl font-bold tabular-nums">{match == null ? '–' : `${match}%`}</p>
                <p className="text-xs text-muted-foreground">persona fijada</p>
              </div>
            </div>

            {live && running && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border p-3 text-sm">
                {(['knee', 'hip', 'elbow', 'shoulder', 'torso', 'ankle'] as const).map((k) => (
                  <div key={k} className="flex justify-between">
                    <span className="text-muted-foreground">{JOINT_LABEL[k]}</span>
                    <span className="tabular-nums font-medium">{Math.round(live[k])}°</span>
                  </div>
                ))}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Lado</span>
                  <span className="font-medium">{live.side}</span>
                </div>
              </div>
            )}

            {summary && summary.reps.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">{isHold ? 'Series' : 'Repeticiones'}</h3>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {summary.reps.map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSelRep(i)}
                      className={`flex w-16 shrink-0 flex-col items-center rounded-lg border py-2 ${i === selRep ? 'border-primary ring-1 ring-primary' : ''}`}
                    >
                      <span className="text-[10px] text-muted-foreground">{isHold ? 'serie' : 'rep'} {i + 1}</span>
                      <span className={`text-lg font-bold ${r.score >= 90 ? 'text-green-600' : r.score >= 70 ? 'text-amber-600' : 'text-red-600'}`}>
                        {r.score}{r.outOfSafeRange ? ' ⚠' : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {rep && (
              <div>
                <h3 className="mb-1 text-sm font-semibold">Chequeos · {isHold ? 'serie' : 'repetición'} {selRep + 1}</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {rep.checks.map((c) => (
                      <tr key={c.id} className="border-t">
                        <td className="py-1.5 pr-2">
                          <span className={`mr-2 inline-block h-2 w-2 rounded-full ${DOT_CLS[c.status]}`} />
                          {c.label}
                        </td>
                        <td className="whitespace-nowrap py-1.5 text-right tabular-nums">
                          {c.unit.trim() === 's' ? c.value.toFixed(2) : Math.round(c.value)}{c.unit}
                        </td>
                        <td className={`whitespace-nowrap py-1.5 pl-2 text-right ${STATUS_CLS[c.status]}`}>{STATUS_TXT[c.status]}</td>
                      </tr>
                    ))}
                    {!isHold && (
                      <tr className="border-t text-muted-foreground">
                        <td className="py-1.5">Tiempo de {s?.ph1} / {s?.ph2}</td>
                        <td className="py-1.5 text-right tabular-nums" colSpan={2}>{rep.t1.toFixed(1)} s / {rep.t2.toFixed(1)} s</td>
                      </tr>
                    )}
                    {isHold && rep.hold && (
                      <tr className="border-t text-muted-foreground">
                        <td className="py-1.5">En buena forma / total</td>
                        <td className="py-1.5 text-right tabular-nums" colSpan={2}>
                          {rep.hold.good.toFixed(0)} s / {rep.hold.total.toFixed(0)} s
                          {rep.hold.firstFault != null && ` · fallo desde seg ${rep.hold.firstFault.toFixed(0)}`}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {finished && (
              <div className="space-y-3">
                <div>
                  <h3 className="mb-1 text-sm font-semibold">Próxima sesión: qué mejorar</h3>
                  {summary?.plan.length ? (
                    <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                      {summary.plan.map((p) => (
                        <li key={p.label}>
                          <b>{p.label}</b> ({p.count} de {summary.reps_count}). {p.fix}
                        </li>
                      ))}
                    </ol>
                  ) : summary?.reps_count ? (
                    <p className="text-sm">Técnica sólida en todas las repeticiones. ¡Buen trabajo!</p>
                  ) : (
                    <p className="text-sm text-muted-foreground">No se detectaron repeticiones completas. Revisa el ángulo de la cámara.</p>
                  )}
                </div>
                {!!summary?.reps_count && !testMode && (
                  <button
                    type="button"
                    onClick={save}
                    disabled={saving || saved}
                    className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium ${saved ? 'bg-green-100 text-green-700' : 'bg-primary text-primary-foreground'} disabled:opacity-70`}
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <><CheckCircle2 className="h-4 w-4" /> Guardado</> : clientId ? 'Guardar en la ficha del cliente' : 'Guardar y enviar a mi entrenador'}
                  </button>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">Guía de técnica orientativa. No reemplaza la valoración de un entrenador o profesional de salud.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
