// Tipos compartidos del análisis de técnica por video (MediaPipe Pose).
// Las fichas viven en Supabase: exercise_analysis_templates (plantilla) +
// exercise_analysis_specs (por ejercicio, con overrides opcionales).

export type Joint = 'knee' | 'hip' | 'elbow' | 'shoulder' | 'torso' | 'ankle';
export type Metric = Joint | 'body' | 'arm';

export interface SpecRule {
  id: string;
  label: string;
  /** ext | t1 | t2 | lineDev | pct | maxSag | maxPike | arm | atExt.X | max.X | min.X | range.X */
  metric: string;
  unit: string;
  ok: [number | null, number | null];
  warn: [number | null, number | null];
  fix: string;
}

export interface AnalysisSpec {
  kind: 'reps' | 'hold';
  camera_view: 'lateral' | 'frontal';
  joint: Metric;
  mode?: 'down' | 'up';
  rest?: number;
  peak?: number;
  /**
   * Umbrales relativos: rest y peak son grados sobre la posición inicial de cada persona,
   * medida al empezar (quieto 1 s). Para articulaciones cuyo ángulo de reposo varía mucho
   * entre personas y calzado (tobillo).
   */
  relative?: boolean;
  ph1?: string;
  ph2?: string;
  rules: SpecRule[];
}

export interface EffectiveSpec {
  exercise_id: string;
  exercise_name: string;
  analyzable: boolean;
  status: 'borrador' | 'aprobado' | 'desactivado';
  template: string | null;
  not_analyzable_reason: string | null;
  spec: AnalysisSpec | null;
}

export interface ClientLimit {
  id: string;
  joint: Joint;
  side: 'ambos' | 'izquierdo' | 'derecho';
  limit_kind: 'min_angle' | 'max_angle';
  angle: number;
  warn_angle: number | null;
  severity: 'advertencia' | 'alto';
  applies_to: 'todos' | 'plantillas' | 'ejercicios';
  templates: string[];
  exercise_ids: string[];
  motivo: string | null;
  active: boolean;
}

export interface Measures {
  side: 'izquierdo' | 'derecho';
  o: 0 | 1;
  vis: number;
  jv: number;
  /** Visibilidad del pie (tobillo + punta): el pie es lo que peor detecta MediaPipe. */
  fv: number;
  knee: number;
  hip: number;
  elbow: number;
  shoulder: number;
  torso: number;
  body: number;
  arm: number;
  ankle: number;
}

export interface LimitHit {
  limit_id: string;
  joint: Joint;
  limit_kind: ClientLimit['limit_kind'];
  angle: number;
  /** 'alto' = pasó el límite; 'advertencia' = pasó solo la zona amarilla o el límite es de nivel advertencia */
  level: 'advertencia' | 'alto';
  worst: number;
  frames: number;
}

export interface HoldData {
  total: number;
  good: number;
  pct: number;
  maxSag: number;
  maxPike: number;
  arm: number;
  firstFault: number | null;
}

export interface RepRecord {
  kind: 'reps' | 'hold';
  ext: number;
  atExt: Measures;
  max: Record<Metric, number>;
  min: Record<Metric, number>;
  t1: number;
  t2: number;
  /** Ángulo base de la persona (solo fichas relativas). */
  base?: number;
  hold?: HoldData;
  hits: LimitHit[];
}

export interface CheckResult {
  id: string;
  label: string;
  value: number;
  unit: string;
  status: 0 | 1 | 2;
  fix: string;
  fromLimit?: boolean;
}

export interface EvaluatedRep {
  score: number;
  checks: CheckResult[];
  outOfSafeRange: boolean;
}

export interface AnalysisSummary {
  reps_count: number;
  avg_score: number | null;
  plan: { label: string; fix: string; count: number }[];
  reps: (EvaluatedRep & { t1: number; t2: number; hold?: HoldData })[];
}

export const JOINT_LABEL: Record<Metric, string> = {
  knee: 'Rodilla',
  hip: 'Cadera',
  elbow: 'Codo',
  shoulder: 'Hombro',
  torso: 'Torso',
  body: 'Línea del cuerpo',
  arm: 'Brazo',
  ankle: 'Tobillo',
};

export function limitText(l: Pick<ClientLimit, 'joint' | 'limit_kind' | 'angle'>): string {
  return `${JOINT_LABEL[l.joint]} ${l.limit_kind === 'min_angle' ? '≥' : '≤'} ${l.angle}°`;
}

/** Cómo se lee cada tipo de límite según la articulación (para entrenador y cliente). */
export const LIMIT_KIND_LABEL: Record<Joint, Record<'min_angle' | 'max_angle', string>> = {
  knee: { min_angle: 'No doblar más allá de…', max_angle: 'No estirar más de…' },
  hip: { min_angle: 'No doblar más allá de…', max_angle: 'No estirar más de…' },
  elbow: { min_angle: 'No doblar más allá de…', max_angle: 'No estirar más de…' },
  shoulder: { min_angle: 'No bajar el brazo de…', max_angle: 'No subir el brazo más de…' },
  torso: { min_angle: 'Mantener inclinado al menos…', max_angle: 'No inclinarse más de…' },
  ankle: { min_angle: 'No bajar el talón de…', max_angle: 'No subir en puntas más de…' },
};

/** Tipo de límite y ángulo sugeridos al elegir la articulación. */
export const LIMIT_DEFAULTS: Record<Joint, { limit_kind: 'min_angle' | 'max_angle'; angle: number; warn: number }> = {
  knee: { limit_kind: 'min_angle', angle: 90, warn: 95 },
  hip: { limit_kind: 'min_angle', angle: 90, warn: 95 },
  elbow: { limit_kind: 'min_angle', angle: 90, warn: 95 },
  shoulder: { limit_kind: 'max_angle', angle: 150, warn: 140 },
  torso: { limit_kind: 'max_angle', angle: 45, warn: 40 },
  ankle: { limit_kind: 'max_angle', angle: 145, warn: 138 },
};

/** Qué significan los grados en cada articulación. */
export const ANGLE_REFERENCE: Record<Joint, string> = {
  knee: '180° = pierna estirada · 90° = muslo paralelo al piso · 60° = sentadilla profunda',
  hip: '180° = de pie · 90° = torso y muslo en "L" · menos de 90° = cadera muy cerrada',
  elbow: '180° = brazo estirado · 90° = codo en "L" · 40° = codo muy doblado',
  shoulder: '0° = brazo pegado al cuerpo · 90° = brazo a la altura del hombro · 180° = brazo arriba',
  torso: '0° = espalda vertical · 45° = inclinado a medias · 90° = espalda horizontal',
  ankle: '≈110–120° = pie plano en el piso · 140–155° = en puntas de pie · menos de 105° = talón por debajo del escalón',
};

export function limitHuman(l: Pick<ClientLimit, 'joint' | 'limit_kind' | 'angle'>): string {
  const a = l.angle;
  switch (l.joint) {
    case 'knee':
      return l.limit_kind === 'min_angle' ? `no doblar la rodilla más allá de ${a}°` : `no estirar la rodilla más de ${a}°`;
    case 'hip':
      return l.limit_kind === 'min_angle' ? `no doblar la cadera más allá de ${a}°` : `no estirar la cadera más de ${a}°`;
    case 'elbow':
      return l.limit_kind === 'min_angle' ? `no doblar el codo más allá de ${a}°` : `no estirar el codo más de ${a}°`;
    case 'shoulder':
      return l.limit_kind === 'max_angle' ? `no subir el brazo más de ${a}°` : `no bajar el brazo de ${a}°`;
    case 'torso':
      return l.limit_kind === 'max_angle' ? `no inclinar el torso más de ${a}°` : `mantener el torso inclinado al menos ${a}°`;
    case 'ankle':
      return l.limit_kind === 'max_angle' ? `no subir en puntas de pie más de ${a}°` : `no bajar el talón de ${a}°`;
  }
}
