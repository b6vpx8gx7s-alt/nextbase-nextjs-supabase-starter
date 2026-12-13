// Tipos compartidos del análisis de técnica por video (MediaPipe Pose).
// Las fichas viven en Supabase: exercise_analysis_templates (plantilla) +
// exercise_analysis_specs (por ejercicio, con overrides opcionales).

export type Joint = 'knee' | 'hip' | 'elbow' | 'shoulder' | 'torso';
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
  knee: number;
  hip: number;
  elbow: number;
  shoulder: number;
  torso: number;
  body: number;
  arm: number;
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
};

export function limitText(l: Pick<ClientLimit, 'joint' | 'limit_kind' | 'angle'>): string {
  return `${JOINT_LABEL[l.joint]} ${l.limit_kind === 'min_angle' ? '≥' : '≤'} ${l.angle}°`;
}

export function limitHuman(l: Pick<ClientLimit, 'joint' | 'limit_kind' | 'angle'>): string {
  const art: Record<Joint, string> = { knee: 'la rodilla', hip: 'la cadera', elbow: 'el codo', shoulder: 'el hombro', torso: 'el torso' };
  const j = art[l.joint];
  if (l.joint === 'torso') {
    return l.limit_kind === 'max_angle'
      ? `no inclinar el torso más de ${l.angle}°`
      : `mantener el torso inclinado al menos ${l.angle}°`;
  }
  return l.limit_kind === 'min_angle'
    ? `no cerrar ${j} por debajo de ${l.angle}°`
    : `no abrir ${j} por encima de ${l.angle}°`;
}
