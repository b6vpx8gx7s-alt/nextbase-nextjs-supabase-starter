'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, RotateCcw, Search, Sparkles, X, Ban, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { TechniqueAnalyzer } from './TechniqueAnalyzer';
import { JOINT_LABEL, type AnalysisSpec, type Metric, type SpecRule } from '@/lib/technique/types';

type Category = 'aprobado' | 'beta' | 'desactivado' | 'no';
type Filter = 'rutinas' | 'beta' | 'aprobado' | 'desactivado' | 'no' | 'todos';

interface Item {
  exercise_id: string;
  nombre: string;
  equipo: string | null;
  own_exercise: boolean;
  category: Category;
  template: string | null;
  template_name: string | null;
  reason: string | null;
  source: string | null;
  customized: boolean;
  uses: number;
}

interface Detail {
  exercise: { id: string; nombre: string; patron: string | null; equipo: string | null };
  category: Category;
  status: 'borrador' | 'aprobado' | 'desactivado';
  template: string | null;
  source: string | null;
  reason: string | null;
  customized: boolean;
  base: AnalysisSpec | null;
  spec: AnalysisSpec | null;
  templates: { key: string; name: string; camera_view: string }[];
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'rutinas', label: 'En tus rutinas' },
  { key: 'beta', label: 'Beta' },
  { key: 'aprobado', label: 'Aprobadas' },
  { key: 'desactivado', label: 'Desactivadas' },
  { key: 'no', label: 'No analizables' },
  { key: 'todos', label: 'Todas' },
];

const CAT_STYLE: Record<Category, { label: string; cls: string }> = {
  aprobado: { label: 'Aprobada', cls: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' },
  beta: { label: 'Beta', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  desactivado: { label: 'Desactivada', cls: 'bg-muted text-muted-foreground' },
  no: { label: 'No analizable', cls: 'bg-muted text-muted-foreground' },
};

function metricText(metric: string, spec: AnalysisSpec): string {
  const j = (k: string) => JOINT_LABEL[k as Metric]?.toLowerCase() ?? k;
  if (metric === 'ext') return `${JOINT_LABEL[spec.joint]} en el punto extremo`;
  if (metric === 'rise') return `Grados que sube ${JOINT_LABEL[spec.joint].toLowerCase()} desde tu posición inicial`;
  if (metric === 't1') return `Segundos de ${spec.ph1 ?? 'ida'}`;
  if (metric === 't2') return `Segundos de ${spec.ph2 ?? 'regreso'}`;
  if (metric === 'lineDev') return 'Desviación de la línea del cuerpo';
  if (metric === 'pct') return '% del tiempo en buena forma';
  if (metric === 'maxSag') return 'Cadera caída (peor momento)';
  if (metric === 'maxPike') return 'Cadera elevada (peor momento)';
  if (metric === 'arm') return 'Inclinación del brazo';
  const [k, x] = metric.split('.');
  if (k === 'atExt') return `${JOINT_LABEL[x as Metric] ?? x} en el punto extremo`;
  if (k === 'max') return `Máximo de ${j(x)}`;
  if (k === 'min') return `Mínimo de ${j(x)}`;
  if (k === 'range') return `Cuánto se mueve ${j(x)}`;
  return metric;
}

function countingText(spec: AnalysisSpec): string {
  if (spec.kind === 'hold') return 'Isométrico: mide la línea del cuerpo mientras sostienes la posición.';
  const j = JOINT_LABEL[spec.joint];
  if (spec.relative)
    return `Al empezar mide tu posición inicial (quieto 1 s). Cuenta una repetición cuando ${j.toLowerCase()} ${spec.mode === 'up' ? 'sube' : 'baja'} más de ${spec.peak}° desde ahí y vuelve.`;
  return spec.mode === 'up'
    ? `Cuenta una repetición cuando ${j.toLowerCase()} sube de ${spec.rest}° a más de ${spec.peak}° y vuelve.`
    : `Cuenta una repetición cuando ${j.toLowerCase()} baja de ${spec.rest}° a menos de ${spec.peak}° y vuelve.`;
}

type Draft = Record<string, { ok: [string, string]; warn: [string, string] }>;
const toStr = (v: number | null) => (v === null ? '' : String(v));
const draftOf = (spec: AnalysisSpec | null): Draft =>
  Object.fromEntries((spec?.rules ?? []).map((r) => [r.id, { ok: [toStr(r.ok[0]), toStr(r.ok[1])], warn: [toStr(r.warn[0]), toStr(r.warn[1])] }]));
const toNum = (s: string) => (s.trim() === '' ? null : Number(s));

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Error');
  return data as T;
}

// ─────────────────────────────────────────────────────────────

export function TechniqueSpecsPanel() {
  const [filter, setFilter] = useState<Filter>('rutinas');
  const [q, setQ] = useState('');
  const [template, setTemplate] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<Filter, number> | null>(null);
  const [templates, setTemplates] = useState<{ key: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const reqId = useRef(0);
  const closeEditor = useCallback(() => setOpenId(null), []);

  const load = useCallback(
    async (offset = 0) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const p = new URLSearchParams({ filter, q, template, offset: String(offset) });
        const d = await api<{ items: Item[]; total: number; counts: Record<Filter, number>; templates: { key: string; name: string }[] }>(`/api/gym/technique/specs?${p}`);
        if (id !== reqId.current) return;
        setItems((prev) => (offset ? [...prev, ...d.items] : d.items));
        setTotal(d.total);
        setCounts(d.counts);
        setTemplates(d.templates);
      } catch (e) {
        if (id === reqId.current) toast.error(e instanceof Error ? e.message : 'Error al cargar');
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [filter, q, template]
  );

  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  // Pide ficha a la IA para los ejercicios de las rutinas que hoy no se pueden analizar.
  const pendingInRoutines = useMemo(() => items.filter((x) => x.uses > 0 && x.category === 'no' && !x.customized), [items]);
  async function generateBulk() {
    const list = pendingInRoutines.slice(0, 15);
    setBulk({ done: 0, total: list.length });
    let ok = 0;
    for (const [i, it] of list.entries()) {
      try {
        const r = await api<{ decision: string }>(`/api/gym/technique/specs/${it.exercise_id}/generate`, { method: 'POST' });
        if (r.decision !== 'no') ok++;
      } catch {
        /* sigue con el siguiente */
      }
      setBulk({ done: i + 1, total: list.length });
    }
    setBulk(null);
    toast.success(`IA: ${ok} de ${list.length} ejercicios ahora tienen ficha (en beta para que la revises).`);
    load(0);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground shadow-sm">
        Las fichas en <b className="text-foreground">beta</b> ya funcionan, pero tus clientes ven el aviso &quot;versión beta&quot;. Cuando una ficha te convenza,
        apruébala. Los cambios solo aplican a tu negocio.
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${filter === f.key ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
          >
            {f.label}
            {counts && <span className="ml-1 opacity-70">{counts[f.key]}</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar ejercicio…"
            className="h-10 w-full rounded-md border bg-background pl-9 pr-3 text-sm"
          />
        </label>
        <select value={template} onChange={(e) => setTemplate(e.target.value)} className="h-10 rounded-md border bg-background px-3 text-sm">
          <option value="">Todas las plantillas</option>
          {templates.map((t) => (
            <option key={t.key} value={t.key}>{t.name}</option>
          ))}
        </select>
      </div>

      {filter === 'rutinas' && pendingInRoutines.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            {pendingInRoutines.length} ejercicio{pendingInRoutines.length === 1 ? '' : 's'} de tus rutinas no tiene{pendingInRoutines.length === 1 ? '' : 'n'} ficha.
          </p>
          <button
            type="button"
            onClick={generateBulk}
            disabled={!!bulk}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {bulk ? <><Loader2 className="h-4 w-4 animate-spin" /> {bulk.done}/{bulk.total}</> : <><Sparkles className="h-4 w-4" /> Pedir ficha a la IA</>}
          </button>
        </div>
      )}

      <ul className="divide-y rounded-lg border bg-card shadow-sm">
        {items.map((it) => (
          <li key={it.exercise_id}>
            <button type="button" onClick={() => setOpenId(it.exercise_id)} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{it.nombre}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {it.category === 'no' ? it.reason : it.template_name}
                  {it.uses > 0 && ` · en ${it.uses} rutina${it.uses === 1 ? '' : 's'}`}
                  {it.customized && ' · ajustada por ti'}
                  {!it.customized && it.source === 'ia' && it.category !== 'no' && ' · generada por IA'}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${CAT_STYLE[it.category].cls}`}>{CAT_STYLE[it.category].label}</span>
            </button>
          </li>
        ))}
        {!loading && !items.length && <li className="px-4 py-8 text-center text-sm text-muted-foreground">No hay ejercicios con este filtro.</li>}
        {loading && (
          <li className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
          </li>
        )}
      </ul>

      {!loading && items.length < total && (
        <button type="button" onClick={() => load(items.length)} className="mx-auto block rounded-md border px-4 py-2 text-sm hover:bg-muted">
          Ver más ({total - items.length})
        </button>
      )}

      {openId && <SpecEditor exerciseId={openId} onClose={closeEditor} onChanged={() => load(0)} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────

function SpecEditor({ exerciseId, onClose, onChanged }: { exerciseId: string; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [tplChoice, setTplChoice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const apply = useCallback((x: Detail) => {
    setD(x);
    setDraft(draftOf(x.spec));
    setTplChoice(x.template ?? '');
  }, []);

  useEffect(() => {
    api<Detail>(`/api/gym/technique/specs/${exerciseId}`)
      .then(apply)
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Error');
        onClose();
      });
  }, [exerciseId, apply, onClose]);

  const dirty = useMemo(() => {
    if (!d) return false;
    if ((d.template ?? '') !== tplChoice) return true;
    return JSON.stringify(draft) !== JSON.stringify(draftOf(d.spec));
  }, [d, draft, tplChoice]);

  async function act(action: string, extra: Record<string, unknown> = {}, label = action) {
    setBusy(label);
    try {
      const x = await api<Detail>(`/api/gym/technique/specs/${exerciseId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      apply(x);
      onChanged();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  function rulesPayload(spec: AnalysisSpec): Pick<SpecRule, 'id' | 'ok' | 'warn'>[] {
    return spec.rules.map((r) => {
      const v = draft[r.id];
      return { id: r.id, ok: [toNum(v.ok[0]), toNum(v.ok[1])], warn: [toNum(v.warn[0]), toNum(v.warn[1])] };
    });
  }

  async function save(approve: boolean) {
    if (!d) return;
    if (tplChoice && tplChoice !== (d.template ?? '')) {
      // Cambio de plantilla: se parte de sus rangos originales.
      if (await act('save', { template: tplChoice, approve }, approve ? 'approve' : 'save')) toast.success('Plantilla asignada');
      return;
    }
    if (!d.spec) return;
    const extra = d.template ? { rules: rulesPayload(d.spec) } : { spec: { ...d.spec, rules: d.spec.rules.map((r, i) => ({ ...r, ...rulesPayload(d.spec!)[i] })) } };
    if (await act('save', { ...extra, approve }, approve ? 'approve' : 'save')) toast.success(approve ? 'Ficha guardada y aprobada' : 'Cambios guardados (en beta)');
  }

  async function generate() {
    setBusy('ia');
    try {
      const r = await api<{ decision: 'template' | 'custom' | 'no'; motivo: string | null }>(`/api/gym/technique/specs/${exerciseId}/generate`, { method: 'POST' });
      if (r.decision === 'no') toast(`La IA no lo recomienda: ${r.motivo ?? ''}`, { duration: 8000 });
      else toast.success('Ficha propuesta por la IA: revísala, pruébala y apruébala.', { duration: 6000 });
      apply(await api<Detail>(`/api/gym/technique/specs/${exerciseId}`));
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(null);
    }
  }

  const setVal = (id: string, kind: 'ok' | 'warn', i: 0 | 1, v: string) =>
    setDraft((p) => ({ ...p, [id]: { ...p[id], [kind]: (i === 0 ? [v, p[id][kind][1]] : [p[id][kind][0], v]) as [string, string] } }));

  if (testing && d) {
    return <TechniqueAnalyzer exerciseId={exerciseId} exerciseName={d.exercise.nombre} testMode onClose={() => setTesting(false)} />;
  }

  const spec = d?.spec ?? null;
  const tplChanged = !!d && tplChoice !== (d.template ?? '');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-background shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-background px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{d?.exercise.nombre ?? 'Cargando…'}</h2>
            {d && (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className={`rounded-full px-2 py-0.5 font-medium ${CAT_STYLE[d.category].cls}`}>{CAT_STYLE[d.category].label}</span>
                {d.source === 'ia' && <span>Generada por IA</span>}
                {d.source === 'manual' && <span>Ajustada por ti</span>}
                {spec && <span>Cámara {spec.camera_view === 'frontal' ? 'de frente' : 'de lado'}</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-2 hover:bg-muted" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </header>

        {!d ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando ficha…
          </div>
        ) : (
          <div className="space-y-5 p-5">
            {d.category === 'no' && (
              <div className="rounded-lg bg-muted p-3 text-sm">
                <p className="font-medium">Hoy no se analiza</p>
                <p className="mt-1 text-muted-foreground">{d.reason ?? 'Sin ficha de análisis.'}</p>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Plantilla de movimiento</span>
              <select value={tplChoice} onChange={(e) => setTplChoice(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">{d.template === null && spec ? 'Ficha propia (generada por IA)' : '— Sin plantilla —'}</option>
                {d.templates.map((t) => (
                  <option key={t.key} value={t.key}>{t.name} · cámara {t.camera_view === 'frontal' ? 'de frente' : 'de lado'}</option>
                ))}
              </select>
              {tplChanged && <span className="block text-xs text-amber-700 dark:text-amber-300">Al guardar se usan los rangos originales de la nueva plantilla.</span>}
            </label>

            {spec && !tplChanged && (
              <>
                <p className="text-sm text-muted-foreground">{countingText(spec)}</p>
                <div className="space-y-3">
                  {spec.rules.map((r) => {
                    const v = draft[r.id];
                    if (!v) return null;
                    const base = d.base?.rules.find((b) => b.id === r.id);
                    return (
                      <div key={r.id} className="rounded-lg border p-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-sm font-medium">{r.label}</p>
                          <p className="text-xs text-muted-foreground">{metricText(r.metric, spec)}</p>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-3">
                          {(['ok', 'warn'] as const).map((kind) => (
                            <div key={kind}>
                              <p className={`mb-1 text-xs font-medium ${kind === 'ok' ? 'text-green-700 dark:text-green-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                {kind === 'ok' ? 'Ideal' : 'Aviso'}
                              </p>
                              <div className="flex items-center gap-1.5 text-sm">
                                {([0, 1] as const).map((i) =>
                                  r[kind][i] === null ? null : (
                                    <label key={i} className="flex items-center gap-1">
                                      <span className="text-xs text-muted-foreground">{i === 0 ? '≥' : '≤'}</span>
                                      <input
                                        inputMode="decimal"
                                        value={v[kind][i]}
                                        onChange={(e) => setVal(r.id, kind, i, e.target.value.replace(/[^0-9.]/g, ''))}
                                        className="h-9 w-16 rounded-md border bg-background px-2 text-sm"
                                      />
                                      <span className="text-xs text-muted-foreground">{r.unit.trim()}</span>
                                    </label>
                                  )
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">Corrección: {r.fix}</p>
                        {base && JSON.stringify([base.ok, base.warn]) !== JSON.stringify([r.ok, r.warn]) && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Plantilla original: ideal {base.ok.map((x) => x ?? '–').join('–')}, aviso {base.warn.map((x) => x ?? '–').join('–')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex flex-wrap gap-2 border-t pt-4">
              {spec && d.category !== 'no' && (
                <button
                  type="button"
                  onClick={() => setTesting(true)}
                  disabled={dirty || !!busy}
                  title={dirty ? 'Guarda los cambios antes de probar' : undefined}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm hover:bg-muted disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" /> Probar con cámara
                </button>
              )}
              {(tplChoice || spec) && (
                <>
                  <button
                    type="button"
                    onClick={() => save(false)}
                    disabled={!dirty || !!busy}
                    className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm hover:bg-muted disabled:opacity-50"
                  >
                    {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Guardar
                  </button>
                  {(dirty || d.category !== 'aprobado') && (
                    <button
                      type="button"
                      onClick={() => (dirty ? save(true) : act('approve', {}, 'approve').then((ok) => ok && toast.success('Ficha aprobada')))}
                      disabled={!!busy || (!dirty && d.category === 'no')}
                      className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
                    >
                      {busy === 'approve' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      {dirty ? 'Guardar y aprobar' : 'Aprobar'}
                    </button>
                  )}
                </>
              )}
              {(d.category === 'no' || d.template === null) && d.status !== 'aprobado' && (
                <button
                  type="button"
                  onClick={generate}
                  disabled={!!busy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm hover:bg-muted disabled:opacity-50"
                >
                  {busy === 'ia' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {busy === 'ia' ? 'Pensando…' : 'Generar con IA'}
                </button>
              )}
              {d.category !== 'desactivado' && d.category !== 'no' && (
                <button
                  type="button"
                  onClick={() => act('deactivate', {}, 'deactivate').then((ok) => ok && toast.success('Desactivada: tus clientes ya no verán el botón de analizar'))}
                  disabled={!!busy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/40"
                >
                  <Ban className="h-4 w-4" /> Desactivar
                </button>
              )}
              {d.customized && (
                <button
                  type="button"
                  onClick={() => act('reset', {}, 'reset').then((ok) => ok && toast.success('Ficha restaurada a la versión original'))}
                  disabled={!!busy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" /> Restaurar original
                </button>
              )}
            </div>
            {dirty && <p className="text-xs text-muted-foreground">Guarda los cambios para probarlos con la cámara.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
