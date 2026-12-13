'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Video, MessageSquare, Loader2, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { TechniqueAnalyzer } from './TechniqueAnalyzer';

interface Check { id: string; label: string; value: number; unit: string; status: 0 | 1 | 2; fromLimit?: boolean }
interface RepEval { score: number; checks: Check[]; outOfSafeRange: boolean; t1: number; t2: number; hold?: { total: number; good: number } }
interface Analysis {
  id: string;
  exercise_id: string | null;
  recorded_role: 'cliente' | 'entrenador';
  reps_count: number;
  avg_score: number | null;
  results: { plan?: { label: string; fix: string; count: number }[]; reps?: RepEval[] };
  violations_count: number;
  trainer_feedback: string | null;
  feedback_at: string | null;
  client_seen_at: string | null;
  created_at: string;
  exercises: { nombre: string } | null;
}

interface Props {
  role: 'trainer' | 'client';
  /** Requerido para el entrenador */
  clientId?: string;
  /** Ejercicios de la rutina activa, para que el entrenador grabe un análisis */
  routineExercises?: { id: string; nombre: string }[];
}

const DOT = ['bg-green-500', 'bg-amber-500', 'bg-red-500'];

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function TechniqueHistory({ role, clientId, routineExercises = [] }: Props) {
  const [items, setItems] = useState<Analysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [analyzable, setAnalyzable] = useState<Record<string, { analyzable: boolean }>>({});
  const [pickEx, setPickEx] = useState('');
  const [recording, setRecording] = useState<{ id: string; nombre: string } | null>(null);

  const load = useCallback(() => {
    const q = role === 'trainer' && clientId ? `?client_id=${clientId}` : '';
    fetch(`/api/gym/technique/analyses${q}`)
      .then((r) => (r.ok ? r.json() : { analyses: [] }))
      .then((d: { analyses: Analysis[] }) => setItems(d.analyses ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [role, clientId]);

  useEffect(() => {
    load();
    const h = () => load();
    window.addEventListener('technique-analysis-saved', h);
    return () => window.removeEventListener('technique-analysis-saved', h);
  }, [load]);

  const exKey = routineExercises.map((e) => e.id).join(',');
  useEffect(() => {
    if (role !== 'trainer' || !exKey) return;
    fetch(`/api/gym/technique/analyzable?ids=${exKey}`)
      .then((r) => (r.ok ? r.json() : { exercises: {} }))
      .then((d) => setAnalyzable(d.exercises ?? {}))
      .catch(() => {});
  }, [role, exKey]);

  async function toggle(a: Analysis) {
    const next = open === a.id ? null : a.id;
    setOpen(next);
    if (next && role === 'client' && a.trainer_feedback && !a.client_seen_at) {
      fetch(`/api/gym/technique/analyses/${a.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seen: true }),
      }).then(() => setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, client_seen_at: new Date().toISOString() } : x))));
    }
  }

  async function saveFeedback(a: Analysis) {
    setSavingId(a.id);
    try {
      const res = await fetch(`/api/gym/technique/analyses/${a.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trainer_feedback: drafts[a.id] ?? a.trainer_feedback ?? '' }),
      });
      if (!res.ok) throw new Error();
      const { analysis } = await res.json();
      setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, ...analysis } : x)));
      toast.success('Comentario enviado al cliente');
    } catch {
      toast.error('No se pudo guardar el comentario');
    } finally {
      setSavingId(null);
    }
  }

  const recordable = routineExercises.filter((e) => analyzable[e.id]?.analyzable);
  const unseen = role === 'client' ? items.filter((a) => a.trainer_feedback && !a.client_seen_at).length : 0;

  if (role === 'client' && !loading && !items.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Video className="h-5 w-5" />
          {role === 'trainer' ? 'Análisis de técnica' : 'Mis análisis de técnica'}
          {unseen > 0 && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
              {unseen} comentario{unseen > 1 ? 's' : ''} nuevo{unseen > 1 ? 's' : ''}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          {role === 'trainer'
            ? 'Análisis por video que graba el cliente (o tú). Solo se guardan ángulos y tiempos.'
            : 'Tus análisis guardados y los comentarios de tu entrenador.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {role === 'trainer' && clientId && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={pickEx}
              onChange={(e) => setPickEx(e.target.value)}
              className="min-h-10 rounded-md border bg-background px-2 text-sm"
              aria-label="Ejercicio a analizar"
            >
              <option value="">{recordable.length ? 'Elegir ejercicio de la rutina…' : 'La rutina no tiene ejercicios analizables'}</option>
              {recordable.map((e) => (
                <option key={e.id} value={e.id}>{e.nombre}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!pickEx}
              onClick={() => {
                const ex = recordable.find((e) => e.id === pickEx);
                if (ex) setRecording(ex);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              <Video className="h-4 w-4" /> Grabar análisis
            </button>
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : !items.length ? (
          <p className="text-sm text-muted-foreground">Aún no hay análisis guardados.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((a) => {
              const isOpen = open === a.id;
              const reps = a.results?.reps ?? [];
              return (
                <li key={a.id}>
                  <button type="button" onClick={() => toggle(a)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{a.exercises?.nombre ?? 'Ejercicio'}</p>
                      <p className="text-xs text-muted-foreground">
                        {fmtDate(a.created_at)} · {a.reps_count} {reps[0]?.hold ? 'serie(s)' : 'reps'} · grabado por {a.recorded_role}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {a.violations_count > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
                          <ShieldAlert className="h-3 w-3" /> {a.violations_count} fuera de límite
                        </span>
                      )}
                      {a.trainer_feedback && <MessageSquare className={`h-4 w-4 ${role === 'client' && !a.client_seen_at ? 'text-primary' : 'text-muted-foreground'}`} />}
                      <span className="text-sm font-semibold tabular-nums">{a.avg_score ?? '–'}</span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="space-y-3 border-t bg-muted/20 px-3 py-3">
                      <div className="flex gap-1.5 overflow-x-auto">
                        {reps.map((r, i) => (
                          <span
                            key={i}
                            className={`shrink-0 rounded-md border px-2 py-1 text-xs font-semibold ${r.score >= 90 ? 'text-green-700' : r.score >= 70 ? 'text-amber-700' : 'text-red-700'}`}
                            title={r.checks.filter((c) => c.status).map((c) => c.label).join(' · ')}
                          >
                            {i + 1}: {r.score}{r.outOfSafeRange ? ' ⚠' : ''}
                          </span>
                        ))}
                      </div>
                      {!!a.results?.plan?.length && (
                        <ol className="list-decimal space-y-1 pl-5 text-sm">
                          {a.results.plan.map((p) => (
                            <li key={p.label}><b>{p.label}</b> ({p.count}). {p.fix}</li>
                          ))}
                        </ol>
                      )}
                      {reps.some((r) => r.checks.some((c) => c.fromLimit)) && (
                        <ul className="space-y-0.5 text-xs">
                          {reps.flatMap((r, i) =>
                            r.checks.filter((c) => c.fromLimit).map((c) => (
                              <li key={`${i}-${c.id}`} className="flex items-center gap-1.5">
                                <span className={`h-2 w-2 rounded-full ${DOT[c.status]}`} />
                                Rep {i + 1}: {c.label} — llegó a {Math.round(c.value)}°
                              </li>
                            ))
                          )}
                        </ul>
                      )}

                      {role === 'trainer' ? (
                        <div className="space-y-2">
                          <textarea
                            value={drafts[a.id] ?? a.trainer_feedback ?? ''}
                            onChange={(e) => setDrafts((d) => ({ ...d, [a.id]: e.target.value }))}
                            placeholder="Escribe tu comentario para el cliente…"
                            rows={3}
                            className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-muted-foreground">
                              {a.feedback_at ? `Enviado ${fmtDate(a.feedback_at)}${a.client_seen_at ? ' · visto por el cliente' : ''}` : 'Sin comentario aún'}
                            </span>
                            <button
                              type="button"
                              onClick={() => saveFeedback(a)}
                              disabled={savingId === a.id}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-60"
                            >
                              {savingId === a.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              Enviar comentario
                            </button>
                          </div>
                        </div>
                      ) : a.trainer_feedback ? (
                        <div className="rounded-md border-l-4 border-primary bg-background px-3 py-2 text-sm">
                          <p className="text-xs font-medium text-muted-foreground">Comentario de tu entrenador</p>
                          <p className="whitespace-pre-wrap">{a.trainer_feedback}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Tu entrenador aún no ha comentado este análisis.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      {recording && clientId && (
        <TechniqueAnalyzer
          exerciseId={recording.id}
          exerciseName={recording.nombre}
          clientId={clientId}
          onClose={() => setRecording(null)}
        />
      )}
    </Card>
  );
}
