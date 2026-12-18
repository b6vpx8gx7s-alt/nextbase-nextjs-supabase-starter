// Validación estricta de fichas de análisis (las escribe el entrenador o la IA).
// Todo lo que llega a la base pasa por aquí: nada de confiar en el JSON recibido.
import type { AnalysisSpec, Metric, SpecRule } from './types';

/** Error de validación: su mensaje es seguro para mostrar al usuario. */
export class SpecError extends Error {}

const METRICS: Metric[] = ['knee', 'hip', 'elbow', 'shoulder', 'torso', 'body', 'arm', 'ankle'];
const RULE_METRIC = /^(ext|rise|t1|t2|lineDev|pct|maxSag|maxPike|arm|(atExt|max|min|range)\.(knee|hip|elbow|shoulder|torso|body|arm|ankle))$/;

const num = (v: unknown, lo: number, hi: number): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new SpecError(`Valor fuera de rango (${lo}–${hi})`);
  return Math.round(n * 10) / 10;
};
const text = (v: unknown, max: number, field: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new SpecError(`Falta ${field}`);
  return v.trim().slice(0, max);
};

function rangeOf(v: unknown, field: string): [number | null, number | null] {
  if (!Array.isArray(v) || v.length !== 2) throw new SpecError(`${field} debe ser [mín, máx]`);
  const lo = num(v[0], 0, 360), hi = num(v[1], 0, 360);
  if (lo === null && hi === null) throw new SpecError(`${field}: indica al menos un extremo`);
  if (lo !== null && hi !== null && lo > hi) throw new SpecError(`${field}: el mínimo supera al máximo`);
  return [lo, hi];
}

/** Valida que la zona amarilla contenga a la verde (si no, la regla nunca sería coherente). */
function checkNested(ok: [number | null, number | null], warn: [number | null, number | null], label: string) {
  if (ok[0] !== null && warn[0] !== null && warn[0] > ok[0]) throw new SpecError(`"${label}": el aviso inferior debe ser ≤ al rango ideal`);
  if (ok[1] !== null && warn[1] !== null && warn[1] < ok[1]) throw new SpecError(`"${label}": el aviso superior debe ser ≥ al rango ideal`);
}

export function parseRule(raw: unknown): SpecRule {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = text(r.id, 32, 'id').replace(/[^a-z0-9_]/gi, '_');
  const label = text(r.label, 80, 'nombre de la regla');
  const metric = text(r.metric, 40, 'métrica');
  if (!RULE_METRIC.test(metric)) throw new SpecError(`Métrica no válida: ${metric}`);
  const ok = rangeOf(r.ok, `"${label}" ideal`);
  const warn = rangeOf(r.warn, `"${label}" aviso`);
  checkNested(ok, warn, label);
  const unit = metric === 't1' || metric === 't2' ? ' s' : metric === 'pct' ? '%' : '°';
  return { id, label, metric, unit, ok, warn, fix: text(r.fix, 200, 'corrección') };
}

/** Ficha completa (para fichas propias sin plantilla). */
export function parseSpec(raw: unknown): AnalysisSpec {
  const s = (raw ?? {}) as Record<string, unknown>;
  const kind = s.kind === 'hold' ? 'hold' : 'reps';
  const camera_view = s.camera_view === 'frontal' ? 'frontal' : 'lateral';
  if (!METRICS.includes(s.joint as Metric)) throw new SpecError('Articulación principal no válida');
  const joint = s.joint as Metric;
  if (!Array.isArray(s.rules) || !s.rules.length || s.rules.length > 6) throw new SpecError('La ficha debe tener entre 1 y 6 reglas');
  const rules = s.rules.map(parseRule);
  if (new Set(rules.map((r) => r.id)).size !== rules.length) throw new SpecError('Hay reglas con el mismo id');
  if (kind === 'hold') {
    if (joint !== 'body') throw new SpecError('Por ahora los isométricos solo usan la línea del cuerpo (plancha)');
    return { kind, camera_view, joint, rules };
  }
  const mode = s.mode === 'up' ? 'up' : 'down';
  const rest = num(s.rest, 0, 180), peak = num(s.peak, 0, 180);
  if (rest === null || peak === null) throw new SpecError('Faltan los umbrales de reposo y de pico');
  const relative = s.relative === true;
  if (relative) {
    // Umbrales en grados sobre la posición inicial de la persona.
    if (rest > 30 || peak > 60 || peak - rest < 5) throw new SpecError('En una ficha relativa, el pico debe superar al reposo en al menos 5° (y ambos ser pequeños)');
  } else {
    if (mode === 'down' ? peak >= rest : peak <= rest) throw new SpecError(mode === 'down' ? 'En modo "baja", el pico debe ser menor que el reposo' : 'En modo "sube", el pico debe ser mayor que el reposo');
    if (Math.abs(rest - peak) < 10) throw new SpecError('Reposo y pico deben separarse al menos 10° para contar bien');
  }
  if (!rules.some((r) => r.metric === 'ext' || r.metric === 'rise')) throw new SpecError('Falta la regla principal (métrica ext o rise)');
  return {
    kind, camera_view, joint, mode, rest, peak, ...(relative ? { relative } : {}),
    ph1: typeof s.ph1 === 'string' ? s.ph1.slice(0, 20) : undefined,
    ph2: typeof s.ph2 === 'string' ? s.ph2.slice(0, 20) : undefined,
    rules,
  };
}

/** Ajustes de rangos sobre una plantilla: solo cambia ok/warn de reglas existentes. */
export function parseRuleOverrides(raw: unknown, base: AnalysisSpec): Pick<SpecRule, 'id' | 'ok' | 'warn'>[] {
  if (!Array.isArray(raw)) throw new SpecError('Formato de ajustes inválido');
  return raw.map((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    const b = base.rules.find((y) => y.id === r.id);
    if (!b) throw new SpecError('Regla desconocida');
    const ok = rangeOf(r.ok, `"${b.label}" ideal`);
    const warn = rangeOf(r.warn, `"${b.label}" aviso`);
    checkNested(ok, warn, b.label);
    // No se puede quitar un extremo que la plantilla usa ni añadir uno nuevo: cambia el sentido de la regla.
    for (const i of [0, 1] as const) {
      if ((b.ok[i] === null) !== (ok[i] === null) || (b.warn[i] === null) !== (warn[i] === null))
        throw new SpecError(`"${b.label}": conserva los mismos extremos de la plantilla`);
    }
    return { id: b.id, ok, warn };
  });
}
