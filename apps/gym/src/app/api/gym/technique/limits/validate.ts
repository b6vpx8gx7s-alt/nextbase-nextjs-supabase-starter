const JOINTS = ['knee', 'hip', 'elbow', 'shoulder', 'torso', 'ankle'] as const;
const SIDES = ['ambos', 'izquierdo', 'derecho'] as const;
const KINDS = ['min_angle', 'max_angle'] as const;
const SEVERITIES = ['advertencia', 'alto'] as const;
const APPLIES = ['todos', 'plantillas', 'ejercicios'] as const;

export interface LimitInput {
  joint: (typeof JOINTS)[number];
  side: (typeof SIDES)[number];
  limit_kind: (typeof KINDS)[number];
  angle: number;
  warn_angle: number | null;
  severity: (typeof SEVERITIES)[number];
  applies_to: (typeof APPLIES)[number];
  templates: string[];
  exercise_ids: string[];
  motivo: string | null;
  active: boolean;
}

const isOneOf = <T extends readonly string[]>(arr: T, v: unknown): v is T[number] =>
  typeof v === 'string' && (arr as readonly string[]).includes(v);

export function parseLimitBody(b: Record<string, unknown>): { value: LimitInput } | { error: string } {
  if (!isOneOf(JOINTS, b.joint)) return { error: 'Articulación inválida' };
  if (!isOneOf(KINDS, b.limit_kind)) return { error: 'Tipo de límite inválido' };
  const angle = Number(b.angle);
  if (!Number.isFinite(angle) || angle <= 0 || angle > 200) return { error: 'El ángulo debe estar entre 1 y 200' };
  let warn: number | null = null;
  if (b.warn_angle !== null && b.warn_angle !== undefined && b.warn_angle !== '') {
    warn = Number(b.warn_angle);
    if (!Number.isFinite(warn) || warn <= 0 || warn > 200) return { error: 'El ángulo de advertencia debe estar entre 1 y 200' };
    if (b.limit_kind === 'min_angle' && warn < angle) return { error: 'Para "no cerrar por debajo", la advertencia debe ser mayor o igual al límite' };
    if (b.limit_kind === 'max_angle' && warn > angle) return { error: 'Para "no abrir por encima", la advertencia debe ser menor o igual al límite' };
  }
  const applies = isOneOf(APPLIES, b.applies_to) ? b.applies_to : 'todos';
  const templates = Array.isArray(b.templates) ? b.templates.filter((t): t is string => typeof t === 'string').slice(0, 30) : [];
  const exerciseIds = Array.isArray(b.exercise_ids)
    ? b.exercise_ids.filter((t): t is string => typeof t === 'string' && /^[0-9a-f-]{36}$/i.test(t)).slice(0, 100)
    : [];
  if (applies === 'plantillas' && !templates.length) return { error: 'Elige al menos un tipo de ejercicio' };
  if (applies === 'ejercicios' && !exerciseIds.length) return { error: 'Elige al menos un ejercicio' };
  return {
    value: {
      joint: b.joint,
      side: isOneOf(SIDES, b.side) ? b.side : 'ambos',
      limit_kind: b.limit_kind,
      angle,
      warn_angle: warn,
      severity: isOneOf(SEVERITIES, b.severity) ? b.severity : 'alto',
      applies_to: applies,
      templates: applies === 'plantillas' ? templates : [],
      exercise_ids: applies === 'ejercicios' ? exerciseIds : [],
      motivo: typeof b.motivo === 'string' && b.motivo.trim() ? b.motivo.trim().slice(0, 300) : null,
      active: b.active === false ? false : true,
    },
  };
}
