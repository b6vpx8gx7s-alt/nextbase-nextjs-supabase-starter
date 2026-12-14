import { createGymAdminClient, getVerifiedUser } from '@/app/api/gym/_helpers';
import type { AnalysisSpec, ClientLimit, EffectiveSpec, SpecRule } from './types';

type Admin = ReturnType<typeof createGymAdminClient>;

export type Actor =
  | { type: 'trainer'; userId: string; businessId: string; clientId: string | null }
  | { type: 'client'; userId: string; businessId: string; clientId: string };

/**
 * Identifica quién llama: un entrenador (perfil con business_id) o un cliente del
 * portal (gym_client_users). Para entrenadores, si se pasa clientId se verifica
 * que el cliente pertenezca a su negocio.
 */
export async function getActor(requestedClientId?: string | null): Promise<Actor | null> {
  // Una sola validación por petición (evita renovar el token dos veces).
  const { user } = await getVerifiedUser();
  if (!user) return null;
  const admin = createGymAdminClient();

  const { data: profile } = await admin.from('profiles').select('business_id').eq('user_id', user.id).maybeSingle();
  if (profile?.business_id) {
    if (requestedClientId) {
      const { data } = await admin
        .from('gym_clients')
        .select('id')
        .eq('id', requestedClientId)
        .eq('business_id', profile.business_id)
        .maybeSingle();
      if (!data) return null;
    }
    return { type: 'trainer', userId: user.id, businessId: profile.business_id, clientId: requestedClientId ?? null };
  }

  const { data: link } = await admin
    .from('gym_client_users')
    .select('gym_client_id')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (!link) return null;
  const { data: client } = await admin
    .from('gym_clients')
    .select('id, business_id')
    .eq('id', link.gym_client_id)
    .maybeSingle();
  if (!client) return null;
  return { type: 'client', userId: user.id, businessId: client.business_id, clientId: client.id };
}

function mergeSpec(base: AnalysisSpec, override: Partial<AnalysisSpec> | null | undefined): AnalysisSpec {
  if (!override || !Object.keys(override).length) return base;
  const rules: SpecRule[] = [...base.rules];
  for (const r of override.rules ?? []) {
    const i = rules.findIndex((x) => x.id === r.id);
    if (i >= 0) rules[i] = { ...rules[i], ...r };
    else rules.push(r);
  }
  return { ...base, ...override, rules };
}

interface SpecRow {
  exercise_id: string;
  business_id: string | null;
  analyzable: boolean;
  kind: 'reps' | 'hold';
  camera_view: 'lateral' | 'frontal';
  spec: Partial<AnalysisSpec> | null;
  status: EffectiveSpec['status'];
  template: string | null;
  not_analyzable_reason: string | null;
}

/** Fichas efectivas (plantilla + overrides; la versión del negocio gana a la global). */
export async function loadEffectiveSpecs(admin: Admin, exerciseIds: string[], businessId: string): Promise<Record<string, EffectiveSpec>> {
  if (!exerciseIds.length) return {};
  const [{ data: rows }, { data: exercises }] = await Promise.all([
    admin
      .from('exercise_analysis_specs')
      .select('exercise_id, business_id, analyzable, kind, camera_view, spec, status, template, not_analyzable_reason')
      .in('exercise_id', exerciseIds)
      .or(`business_id.is.null,business_id.eq.${businessId}`),
    admin.from('exercises').select('id, nombre').in('id', exerciseIds),
  ]);
  const byExercise: Record<string, SpecRow> = {};
  for (const r of (rows ?? []) as SpecRow[]) {
    const prev = byExercise[r.exercise_id];
    if (!prev || (r.business_id && !prev.business_id)) byExercise[r.exercise_id] = r;
  }
  const templateKeys = [...new Set(Object.values(byExercise).map((r) => r.template).filter(Boolean))] as string[];
  const { data: templates } = templateKeys.length
    ? await admin.from('exercise_analysis_templates').select('key, kind, camera_view, spec').in('key', templateKeys)
    : { data: [] as { key: string; kind: 'reps' | 'hold'; camera_view: 'lateral' | 'frontal'; spec: AnalysisSpec }[] };
  const tpl = Object.fromEntries((templates ?? []).map((t) => [t.key, t]));
  const names = Object.fromEntries((exercises ?? []).map((e) => [e.id, e.nombre as string]));

  const out: Record<string, EffectiveSpec> = {};
  for (const id of exerciseIds) {
    const r = byExercise[id];
    if (!r) {
      out[id] = { exercise_id: id, exercise_name: names[id] ?? '', analyzable: false, status: 'borrador', template: null, not_analyzable_reason: 'Sin ficha de análisis.', spec: null };
      continue;
    }
    const t = r.template ? tpl[r.template] : null;
    let spec: AnalysisSpec | null = null;
    if (t) spec = mergeSpec({ ...(t.spec as AnalysisSpec), kind: t.kind, camera_view: t.camera_view }, r.spec);
    else if (r.spec && (r.spec as AnalysisSpec).rules?.length) spec = { ...(r.spec as AnalysisSpec), kind: r.kind, camera_view: r.camera_view };
    out[id] = {
      exercise_id: id,
      exercise_name: names[id] ?? '',
      analyzable: r.analyzable && r.status !== 'desactivado' && !!spec,
      status: r.status,
      template: r.template,
      not_analyzable_reason: r.not_analyzable_reason,
      spec,
    };
  }
  return out;
}

/** Límites activos del cliente que aplican a un ejercicio concreto. */
export async function loadLimitsFor(admin: Admin, clientId: string, businessId: string, exerciseId: string | null, template: string | null): Promise<ClientLimit[]> {
  const { data } = await admin
    .from('gym_client_motion_limits')
    .select('id, joint, side, limit_kind, angle, warn_angle, severity, applies_to, templates, exercise_ids, motivo, active')
    .eq('client_id', clientId)
    .eq('business_id', businessId)
    .eq('active', true);
  return ((data ?? []) as ClientLimit[])
    .map((l) => ({ ...l, angle: Number(l.angle), warn_angle: l.warn_angle == null ? null : Number(l.warn_angle) }))
    .filter((l) =>
      l.applies_to === 'todos' ||
      (l.applies_to === 'plantillas' && !!template && l.templates.includes(template)) ||
      (l.applies_to === 'ejercicios' && !!exerciseId && l.exercise_ids.includes(exerciseId))
    );
}
