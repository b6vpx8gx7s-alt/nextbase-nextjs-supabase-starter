// Gestión de fichas de análisis por parte del entrenador (panel "Técnica").
// La ficha global (business_id null) es la base compartida; los cambios del
// entrenador se guardan como fila propia del negocio, que siempre gana.
import type { createGymAdminClient } from '@/app/api/gym/_helpers';
import type { AnalysisSpec, SpecRule } from './types';

type Admin = ReturnType<typeof createGymAdminClient>;

export interface SpecRowFull {
  id: string;
  exercise_id: string;
  business_id: string | null;
  analyzable: boolean;
  kind: 'reps' | 'hold';
  camera_view: 'lateral' | 'frontal';
  spec: Partial<AnalysisSpec> | null;
  source: string;
  status: 'borrador' | 'aprobado' | 'desactivado';
  template: string | null;
  not_analyzable_reason: string | null;
  approved_at: string | null;
  updated_at: string;
}

export interface TemplateRow {
  key: string;
  name: string;
  kind: 'reps' | 'hold';
  camera_view: 'lateral' | 'frontal';
  spec: AnalysisSpec;
}

export type SpecCategory = 'aprobado' | 'beta' | 'desactivado' | 'no';

const SPEC_FIELDS = 'id, exercise_id, business_id, analyzable, kind, camera_view, spec, source, status, template, not_analyzable_reason, approved_at, updated_at';

/** PostgREST corta en 1000 filas: pagina hasta traer todo. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function loadTemplates(admin: Admin): Promise<TemplateRow[]> {
  const { data } = await admin.from('exercise_analysis_templates').select('key, name, kind, camera_view, spec').order('name');
  return (data ?? []) as TemplateRow[];
}

/** Ejercicios que ve el negocio (catálogo global + los suyos). */
export async function loadVisibleExercises(admin: Admin, businessId: string) {
  return fetchAll<{ id: string; nombre: string; patron: string | null; equipo: string | null; grupo_muscular: string | null; business_id: string | null }>((a, b) =>
    admin
      .from('exercises')
      .select('id, nombre, patron, equipo, grupo_muscular, business_id')
      .or(`business_id.is.null,business_id.eq.${businessId}`)
      .order('nombre')
      .range(a, b)
  );
}

export async function loadAllSpecRows(admin: Admin, businessId: string): Promise<SpecRowFull[]> {
  return fetchAll<SpecRowFull>((a, b) =>
    admin
      .from('exercise_analysis_specs')
      .select(SPEC_FIELDS)
      .or(`business_id.is.null,business_id.eq.${businessId}`)
      .order('id')
      .range(a, b)
  );
}

/** Cuántas veces aparece cada ejercicio en las rutinas del negocio. */
export async function loadRoutineUsage(admin: Admin, businessId: string): Promise<Record<string, number>> {
  const routines = await fetchAll<{ id: string }>((a, b) => admin.from('gym_routines').select('id').eq('business_id', businessId).range(a, b));
  const usage: Record<string, number> = {};
  for (let i = 0; i < routines.length; i += 200) {
    const ids = routines.slice(i, i + 200).map((r) => r.id);
    const rows = await fetchAll<{ exercise_id: string }>((a, b) => admin.from('gym_routine_exercises').select('exercise_id').in('routine_id', ids).range(a, b));
    for (const r of rows) usage[r.exercise_id] = (usage[r.exercise_id] ?? 0) + 1;
  }
  return usage;
}

export async function loadSpecPair(admin: Admin, exerciseId: string, businessId: string) {
  const { data } = await admin
    .from('exercise_analysis_specs')
    .select(SPEC_FIELDS)
    .eq('exercise_id', exerciseId)
    .or(`business_id.is.null,business_id.eq.${businessId}`);
  const rows = (data ?? []) as SpecRowFull[];
  return { global: rows.find((r) => !r.business_id) ?? null, own: rows.find((r) => r.business_id === businessId) ?? null };
}

export function categoryOf(row: SpecRowFull | null, templates: Record<string, TemplateRow>): SpecCategory {
  if (!row) return 'no';
  if (row.status === 'desactivado') return 'desactivado';
  const hasSpec = (row.template && templates[row.template]) || (row.spec && Array.isArray(row.spec.rules) && row.spec.rules.length);
  if (!row.analyzable || !hasSpec) return 'no';
  return row.status === 'aprobado' ? 'aprobado' : 'beta';
}

/** Ficha resultante: plantilla + ajustes, o ficha propia completa. */
export function resolveSpec(row: SpecRowFull | null, templates: Record<string, TemplateRow>): { base: AnalysisSpec | null; spec: AnalysisSpec | null } {
  if (!row) return { base: null, spec: null };
  const t = row.template ? templates[row.template] : null;
  if (t) {
    const base: AnalysisSpec = { ...t.spec, kind: t.kind, camera_view: t.camera_view };
    const overrides = (row.spec?.rules ?? []) as Partial<SpecRule>[];
    const rules = base.rules.map((r) => {
      const o = overrides.find((x) => x.id === r.id);
      return o ? { ...r, ok: o.ok ?? r.ok, warn: o.warn ?? r.warn } : r;
    });
    return { base, spec: { ...base, rules } };
  }
  if (row.spec && Array.isArray(row.spec.rules) && row.spec.rules.length) {
    const spec = { ...(row.spec as AnalysisSpec), kind: row.kind, camera_view: row.camera_view };
    return { base: null, spec };
  }
  return { base: null, spec: null };
}

/** Crea o actualiza la fila del negocio (el índice único es parcial: no sirve upsert). */
export async function writeOwnRow(admin: Admin, exerciseId: string, businessId: string, values: Partial<SpecRowFull> & Record<string, unknown>) {
  const { own } = await loadSpecPair(admin, exerciseId, businessId);
  const payload = { ...values, updated_at: new Date().toISOString() };
  if (own) {
    const { error } = await admin.from('exercise_analysis_specs').update(payload).eq('id', own.id).eq('business_id', businessId);
    if (error) throw error;
  } else {
    const { error } = await admin.from('exercise_analysis_specs').insert({ exercise_id: exerciseId, business_id: businessId, ...payload });
    if (error) throw error;
  }
}
