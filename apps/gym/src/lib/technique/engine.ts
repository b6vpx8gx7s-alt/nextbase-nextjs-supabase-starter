// Motor de análisis de técnica. Sin dependencias de DOM: recibe los landmarks de
// MediaPipe Pose (hasta 4 personas), fija a una persona por firma corporal,
// cuenta repeticiones (o mide isométricos), evalúa las reglas de la ficha y
// vigila los límites de movimiento del cliente.

import type {
  AnalysisSpec,
  AnalysisSummary,
  CheckResult,
  ClientLimit,
  EvaluatedRep,
  LimitHit,
  Measures,
  Metric,
  RepRecord,
} from './types';
import { JOINT_LABEL, limitHuman, limitText } from './types';

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrame {
  landmarks: Landmark[][];
  worldLandmarks?: Landmark[][];
}

export interface Pixels {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

export interface FrameOutput {
  target: Landmark[] | null;
  others: Landmark[][];
  measures: Measures | null;
  /** Mensaje de estado para mostrar sobre el video (vacío = nada) */
  hint: string;
  liveAlert: { level: 'advertencia' | 'alto'; text: string } | null;
  match: number | null;
  repsChanged: boolean;
}

type Sig = {
  col: [number, number, number][];
  prop: [number, number] | null;
  hc: { x: number; y: number };
  h: number;
  box: [number, number, number, number];
};

const KEYS: Metric[] = ['knee', 'hip', 'elbow', 'shoulder', 'torso', 'body', 'arm', 'ankle'];
const MIN_T1 = 0.35;
const MIN_REP = 0.8;
const READY_MS = 700;
const MIN_VIS = 0.6;
const MAX_JUMP = 35;
const LOCK_FRAMES = 12;
const LIMIT = 2.0;
const LIMIT_TOL = 2;

function ang(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) {
  const x1 = a.x - b.x, y1 = a.y - b.y, x2 = c.x - b.x, y2 = c.y - b.y;
  const d = (x1 * x2 + y1 * y2) / (Math.hypot(x1, y1) * Math.hypot(x2, y2) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

function bodyAng(sh: { x: number; y: number }, hp: { x: number; y: number }, an: { x: number; y: number }) {
  const a = ang(sh, hp, an);
  const dx = an.x - sh.x;
  const ly = Math.abs(dx) < 1e-6 ? hp.y : sh.y + ((an.y - sh.y) * (hp.x - sh.x)) / dx;
  return hp.y > ly ? a : 360 - a;
}

const vis = (p: Landmark) => p.visibility ?? 1;

function inRange(v: number, r: [number | null, number | null]) {
  return (r[0] == null || v >= r[0]) && (r[1] == null || v <= r[1]);
}

export function metricValue(metric: string, r: RepRecord): number {
  switch (metric) {
    case 'ext': return r.ext;
    // Cuánto se movió la articulación desde la posición inicial de la persona.
    case 'rise': return r.base == null ? 0 : Math.abs(r.ext - r.base);
    case 't1': return r.t1;
    case 't2': return r.t2;
    case 'lineDev': return Math.abs(180 - r.atExt.body);
    case 'pct': return r.hold?.pct ?? 0;
    case 'maxSag': return r.hold?.maxSag ?? 0;
    case 'maxPike': return r.hold?.maxPike ?? 0;
    case 'arm': return r.hold?.arm ?? r.atExt.arm;
  }
  const [k, j] = metric.split('.') as [string, Metric];
  if (k === 'atExt') return r.atExt[j];
  if (k === 'max') return r.max[j];
  if (k === 'min') return r.min[j];
  if (k === 'range') return r.max[j] - r.min[j];
  return NaN;
}

export function evaluateRep(spec: AnalysisSpec, r: RepRecord): EvaluatedRep {
  const checks: CheckResult[] = spec.rules.map((u) => {
    const v = metricValue(u.metric, r);
    let s: 0 | 1 | 2 = inRange(v, u.ok) ? 0 : inRange(v, u.warn) ? 1 : 2;
    // Un límite del entrenador sobre la misma articulación gana a la regla estándar
    // (ej. "más profundo es mejor" deja de serlo si el cliente no debe pasar de 90°).
    if (u.metric === 'ext' || u.metric === 'rise') {
      for (const h of r.hits) if (h.joint === spec.joint) s = Math.max(s, h.level === 'alto' ? 2 : 1) as 0 | 1 | 2;
    }
    return { id: u.id, label: u.label, value: v, unit: u.unit, status: s, fix: u.fix };
  });
  for (const h of r.hits) {
    checks.push({
      id: `lim_${h.limit_id}`,
      label: `Límite de tu entrenador: ${limitText(h)}`,
      value: h.worst,
      unit: '°',
      status: h.level === 'alto' ? 2 : 1,
      fix: `Respeta el límite de tu entrenador: ${limitHuman(h)}.`,
      fromLimit: true,
    });
  }
  let score = Math.max(0, 100 - checks.filter((c) => c.status === 1).length * 8 - checks.filter((c) => c.status === 2).length * 20);
  const outOfSafeRange = r.hits.some((h) => h.level === 'alto');
  if (outOfSafeRange) score = Math.min(score, 50);
  return { score, checks, outOfSafeRange };
}

export class TechniqueEngine {
  readonly spec: AnalysisSpec;
  readonly limits: ClientLimit[];
  reps: RepRecord[] = [];

  private st: Record<string, any> = { phase: 'idle' };
  private sm: Measures | null = null;
  private sideAcc = 0;
  private prevRaw: Measures | null = null;
  private target: Sig | null = null;
  private lockBuf: Sig[] = [];
  private lostSince: number | null = null;
  private repHits: Record<string, LimitHit> = {};
  private pix: Pixels | null = null;
  lastMatch = 0;
  diag: { state: string; why: string[]; fv: number; jv: number; value: number; base: number | null; joint: string } | null = null;
  private needsFoot = false;

  constructor(spec: AnalysisSpec, limits: ClientLimit[]) {
    this.spec = spec;
    this.limits = limits.filter((l) => l.active);
    // Si la ficha o algún límite usa el tobillo, solo se cuentan cuadros con el pie bien visible.
    this.needsFoot = spec.joint === 'ankle' || spec.rules.some((r) => r.metric.endsWith('.ankle')) || this.limits.some((l) => l.joint === 'ankle');
  }

  get locked() {
    return this.target != null;
  }

  // ---------- firma corporal ----------
  private patch(x: number, y: number): [number, number, number] {
    const p = this.pix;
    if (!p) return [0.33, 0.33, 0];
    const cx = Math.round(x * (p.w - 1)), cy = Math.round(y * (p.h - 1));
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const px = cx + dx, py = cy + dy;
        if (px < 0 || py < 0 || px >= p.w || py >= p.h) continue;
        const k = (py * p.w + px) * 4;
        r += p.data[k]; g += p.data[k + 1]; b += p.data[k + 2]; n++;
      }
    if (!n) return [0.33, 0.33, 0];
    const s = r + g + b || 1;
    return [r / s, g / s, s / (765 * n)];
  }

  private sig(lm: Landmark[], wl?: Landmark[]): Sig {
    const mid = (a: number, b: number) => ({ x: (lm[a].x + lm[b].x) / 2, y: (lm[a].y + lm[b].y) / 2 });
    const t = { x: (lm[11].x + lm[12].x + lm[23].x + lm[24].x) / 4, y: (lm[11].y + lm[12].y + lm[23].y + lm[24].y) / 4 };
    const a1 = mid(23, 25), a2 = mid(24, 26), b1 = mid(25, 27), b2 = mid(26, 28);
    const col = [
      this.patch(t.x, t.y),
      this.patch((a1.x + a2.x) / 2, (a1.y + a2.y) / 2),
      this.patch((b1.x + b2.x) / 2, (b1.y + b2.y) / 2),
    ];
    let prop: [number, number] | null = null;
    if (wl) {
      const d3 = (p: Landmark, q: Landmark) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      const m3 = (a: number, b: number): Landmark => ({ x: (wl[a].x + wl[b].x) / 2, y: (wl[a].y + wl[b].y) / 2, z: (wl[a].z + wl[b].z) / 2 });
      const torso = d3(m3(11, 12), m3(23, 24));
      const thigh = (d3(wl[23], wl[25]) + d3(wl[24], wl[26])) / 2;
      const shin = (d3(wl[25], wl[27]) + d3(wl[26], wl[28])) / 2;
      if (thigh > 0 && shin > 0) prop = [torso / thigh, thigh / shin];
    }
    const v = lm.filter((p) => vis(p) > 0.3);
    const xs = v.map((p) => p.x), ys = v.map((p) => p.y);
    const box: Sig['box'] = xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];
    return { col, prop, hc: mid(23, 24), h: box[3] - box[1], box };
  }

  private static sigDist(a: Sig, b: Sig, usePos: boolean) {
    let c = 0;
    for (let i = 0; i < 3; i++)
      c += Math.hypot(a.col[i][0] - b.col[i][0], a.col[i][1] - b.col[i][1]) * 10 + Math.abs(a.col[i][2] - b.col[i][2]) * 2;
    c /= 3;
    const p = a.prop && b.prop ? Math.abs(a.prop[0] - b.prop[0]) + Math.abs(a.prop[1] - b.prop[1]) : 0;
    const q = usePos ? Math.hypot(a.hc.x - b.hc.x, a.hc.y - b.hc.y) : 0;
    return c + 2 * p + 3 * q;
  }

  private static fullBody(lm: Landmark[]) {
    const ok = (ids: number[]) => ids.every((i) => (lm[i].visibility ?? 0) > 0.6);
    return ok([11, 23, 25, 27]) || ok([12, 24, 26, 28]);
  }

  private static avgSig(list: Sig[]): Sig {
    const n = list.length, last = list[n - 1];
    const col = last.col.map((cc, i) => cc.map((_, j) => list.reduce((s, x) => s + x.col[i][j], 0) / n)) as Sig['col'];
    const ps = list.filter((x) => x.prop);
    const prop = ps.length ? ([0, 1].map((j) => ps.reduce((s, x) => s + x.prop![j], 0) / ps.length) as [number, number]) : null;
    return { col, prop, hc: last.hc, h: last.h, box: last.box };
  }

  /** Fija manualmente a la persona tocada en pantalla (coordenadas normalizadas del frame). */
  lockAt(nx: number, ny: number, frame: PoseFrame, pixels: Pixels | null) {
    this.pix = pixels;
    let pick = -1, bd = Infinity;
    frame.landmarks.forEach((lm, i) => {
      const s = this.sig(lm, frame.worldLandmarks?.[i]);
      const [x0, y0, x1, y1] = s.box;
      const d = nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1 ? 0 : Math.hypot(nx - s.hc.x, ny - s.hc.y);
      if (d < bd) { bd = d; pick = i; }
    });
    if (pick < 0) return false;
    this.resetCounting();
    this.target = this.sig(frame.landmarks[pick], frame.worldLandmarks?.[pick]);
    this.lostSince = null;
    return true;
  }

  private pickTarget(frame: PoseFrame, now: number): { lm: Landmark[] | null; others: Landmark[][]; locking: boolean } {
    const L = frame.landmarks, WL = frame.worldLandmarks ?? [];
    const cands = L.map((lm, i) => ({ lm, s: this.sig(lm, WL[i]), full: TechniqueEngine.fullBody(lm) }));
    if (!this.target) {
      // Tamaño = dimensión mayor del cuerpo: así también se fija a alguien acostado (plancha, banca, abdominales).
      const size = (x: typeof cands[number]) => Math.max(x.s.h, x.s.box[2] - x.s.box[0]);
      const full = cands.filter((x) => x.full && size(x) > 0.35);
      if (!full.length) { this.lockBuf = []; return { lm: null, others: cands.map((x) => x.lm), locking: true }; }
      let pick = full.reduce((p, q) => (size(q) > size(p) ? q : p));
      if (this.lockBuf.length) {
        const pv = this.lockBuf[this.lockBuf.length - 1].hc;
        const dd = (x: typeof pick) => Math.hypot(x.s.hc.x - pv.x, x.s.hc.y - pv.y);
        pick = full.reduce((p, q) => (dd(q) < dd(p) ? q : p));
      }
      this.lockBuf.push(pick.s);
      if (this.lockBuf.length >= LOCK_FRAMES) {
        this.target = TechniqueEngine.avgSig(this.lockBuf);
        this.lockBuf = [];
        this.lastMatch = 100;
      }
      return { lm: pick.lm, others: cands.filter((x) => x !== pick).map((x) => x.lm), locking: !this.target };
    }
    const usePos = this.lostSince == null || now - this.lostSince < 1000;
    let best = cands[0], bd = Infinity;
    for (const x of cands) {
      const d = TechniqueEngine.sigDist(this.target, x.s, usePos);
      if (d < bd) { bd = d; best = x; }
    }
    const others = cands.filter((x) => x !== best).map((x) => x.lm);
    if (bd > LIMIT) {
      this.lastMatch = 0;
      if (!this.reps.length && this.lostSince != null && now - this.lostSince > 3000 && cands.length === 1 && cands[0].full) {
        this.target = null;
        this.lockBuf = [];
      }
      return { lm: null, others: [...others, best.lm], locking: false };
    }
    this.lastMatch = Math.round(Math.max(0, 1 - bd / LIMIT) * 100);
    const s = best.s, k = bd < LIMIT * 0.5 ? 0.1 : 0;
    this.target.col = this.target.col.map((cc, i) => cc.map((v, j) => v * (1 - k) + s.col[i][j] * k)) as Sig['col'];
    if (s.prop && this.target.prop) this.target.prop = this.target.prop.map((v, j) => v * (1 - k) + s.prop![j] * k) as [number, number];
    else if (s.prop) this.target.prop = s.prop;
    this.target.hc = s.hc; this.target.h = s.h; this.target.box = s.box;
    return { lm: best.lm, others, locking: false };
  }

  // ---------- medidas ----------
  private measures(lm: Landmark[], W: number, H: number): Measures {
    const P = (i: number) => ({ x: lm[i].x * W, y: lm[i].y * H });
    const v = (ids: number[]) => ids.reduce((s, i) => s + (lm[i].visibility ?? 0), 0);
    const left = v([11, 13, 15, 23, 25, 27]), right = v([12, 14, 16, 24, 26, 28]);
    this.sideAcc = Math.max(-40, Math.min(40, this.sideAcc + (left - right)));
    const o: 0 | 1 = this.sideAcc >= 0 ? 0 : 1;
    const g = (i: number) => P(i + o);
    const sh = g(11), el = g(13), wr = g(15), hp = g(23), kn = g(25), an = g(27), toe = g(31);
    return {
      side: o ? 'derecho' : 'izquierdo', o,
      vis: (o ? right : left) / 6,
      jv: Math.min(...[23, 25, 27].map((i) => lm[i + o].visibility ?? 0)),
      fv: Math.min(...[27, 31].map((i) => lm[i + o].visibility ?? 0)),
      knee: ang(hp, kn, an), hip: ang(sh, hp, kn), elbow: ang(sh, el, wr), shoulder: ang(hp, sh, el),
      torso: (Math.atan2(Math.abs(sh.x - hp.x), Math.abs(hp.y - sh.y)) * 180) / Math.PI,
      body: bodyAng(sh, hp, an),
      arm: (Math.atan2(Math.abs(sh.x - el.x), Math.abs(el.y - sh.y)) * 180) / Math.PI,
      // Tobillo: rodilla–tobillo–punta del pie (≈90° pie plano, >130° en puntas).
      ankle: ang(kn, an, toe),
    };
  }

  private smooth(m: Measures): Measures {
    if (!this.sm) { this.sm = { ...m }; return this.sm; }
    for (const k of KEYS) (this.sm as any)[k] = (this.sm as any)[k] * 0.55 + (m as any)[k] * 0.45;
    this.sm.side = m.side; this.sm.o = m.o; this.sm.vis = m.vis; this.sm.jv = m.jv; this.sm.fv = m.fv;
    return this.sm;
  }

  private resetCounting() {
    this.st = { phase: 'idle' };
    this.reps = [];
    this.sm = null;
    this.sideAcc = 0;
    this.prevRaw = null;
    this.repHits = {};
  }

  // ---------- conteo ----------
  private stepReps(m: Measures, t: number) {
    const ex = this.spec, st = this.st;
    const a = (m as any)[ex.joint] as number, up = ex.mode === 'up';

    // Ficha relativa: primero se mide la posición inicial de la persona (quieta ~1 s).
    if (ex.relative && st.base == null) {
      const w: [number, number][] = (st.calib ??= []);
      w.push([t, a]);
      while (w.length && t - w[0][0] > READY_MS + 300) w.shift();
      const vals = w.map((x) => x[1]);
      if (t - w[0][0] >= READY_MS && Math.max(...vals) - Math.min(...vals) < 9) {
        st.base = vals.reduce((s, v) => s + v, 0) / vals.length;
        st.phase = 'rest';
      }
      return;
    }
    const dir = up ? 1 : -1;
    const rest = ex.relative ? st.base + dir * (ex.rest ?? 0) : ex.rest;
    const peak = ex.relative ? st.base + dir * (ex.peak ?? 0) : ex.peak;
    const atRest = up ? a < (rest ?? 0) : a > (rest ?? 180);
    const atPeak = up ? a > (peak ?? 180) : a < (peak ?? 0);
    if (st.phase === 'idle') {
      if (!atRest) { st.since = null; return; }
      if (st.since == null) st.since = t;
      if (t - st.since >= READY_MS) st.phase = 'rest';
      return;
    }
    // En reposo, la base se reajusta despacio (la persona se acomoda o cambia de apoyo).
    if (ex.relative && st.phase === 'rest' && atRest) st.base = st.base * 0.97 + a * 0.03;
    if (st.phase === 'rest') {
      if (st.last) for (const k of ['knee', 'hip', 'elbow', 'shoulder'] as Metric[]) st.last.max[k] = Math.max(st.last.max[k], m[k]);
      if (!atRest) {
        Object.assign(st, { phase: 'go', t0: t, ext: a, tExt: t, atExt: { ...m }, max: { ...m }, min: { ...m }, reached: false, last: null });
        this.repHits = {};
      }
      return;
    }
    for (const k of KEYS) { st.max[k] = Math.max(st.max[k], m[k]); st.min[k] = Math.min(st.min[k], m[k]); }
    if (up ? a > st.ext : a < st.ext) { st.ext = a; st.tExt = t; st.atExt = { ...m }; }
    if (atPeak) st.reached = true;
    if (atRest) {
      if (st.reached && (st.tExt - st.t0) / 1000 >= MIN_T1 && (t - st.t0) / 1000 >= MIN_REP) {
        const r: RepRecord = {
          kind: 'reps', ext: st.ext, atExt: st.atExt, max: st.max, min: st.min,
          t1: (st.tExt - st.t0) / 1000, t2: (t - st.tExt) / 1000,
          base: ex.relative ? st.base : undefined,
          hits: Object.values(this.repHits).filter((h) => h.frames >= 3),
        };
        this.reps.push(r);
        st.last = r;
      }
      this.repHits = {};
      st.phase = 'rest';
    }
  }

  private stepHold(m: Measures, t: number) {
    const st = this.st;
    const inPos = m.torso > 60;
    if (st.phase === 'idle' || st.phase === 'rest') {
      if (!inPos) { st.since = null; return; }
      if (st.since == null) st.since = t;
      if (t - st.since >= READY_MS) {
        Object.assign(st, { phase: 'hold', t0: t, prevT: t, total: 0, good: 0, armSum: 0, n: 0, badSince: null, firstFault: null, outSince: null, samples: [] as [number, number][], atExt: { ...m }, max: { ...m }, min: { ...m } });
        this.repHits = {};
      }
      return;
    }
    const dt = Math.min(200, t - st.prevT);
    st.prevT = t;
    if (!inPos) {
      if (st.outSince == null) st.outSince = t;
      if (t - st.outSince >= 1000) this.closeHold();
      return;
    }
    st.outSince = null;
    const dev = 180 - m.body;
    st.total += dt; st.n++; st.armSum += m.arm;
    st.samples.push([t, dev]);
    for (const k of KEYS) { st.max[k] = Math.max(st.max[k], m[k]); st.min[k] = Math.min(st.min[k], m[k]); }
    if (Math.abs(dev) <= 10 && m.arm <= 15) { st.good += dt; st.badSince = null; }
    else {
      if (st.badSince == null) st.badSince = t;
      if (st.firstFault == null && t - st.badSince >= 1000) st.firstFault = (st.badSince - st.t0) / 1000;
    }
  }

  private closeHold() {
    const st = this.st;
    if (st.phase !== 'hold') return;
    if (st.total >= 3000) {
      const tA = st.t0 + 1000, tB = st.prevT - 1000;
      const all = st.samples as [number, number][];
      const core = all.filter((s) => s[0] >= tA && s[0] <= tB).map((s) => s[1]);
      const use = core.length >= 10 ? core : all.map((s) => s[1]);
      const p95 = (arr: number[]) => { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y); return a[Math.floor(0.95 * (a.length - 1))]; };
      const hold = {
        total: st.total / 1000, good: st.good / 1000, pct: (st.good / st.total) * 100,
        maxSag: Math.max(0, p95(use)), maxPike: Math.max(0, p95(use.map((v) => -v))),
        arm: st.armSum / Math.max(1, st.n), firstFault: st.firstFault,
      };
      this.reps.push({
        kind: 'hold', ext: 0, atExt: st.atExt, max: st.max, min: st.min, t1: hold.total, t2: 0, hold,
        hits: Object.values(this.repHits).filter((h) => h.frames >= 3),
      });
    }
    this.repHits = {};
    st.phase = 'rest';
    st.since = null;
  }

  // ---------- límites ----------
  private checkLimits(m: Measures): FrameOutput['liveAlert'] {
    if (!this.limits.length) return null;
    let alert: FrameOutput['liveAlert'] = null;
    const counting = this.st.phase === 'go' || this.st.phase === 'hold';
    for (const l of this.limits) {
      const v = m[l.joint];
      const past = (thr: number) => (l.limit_kind === 'min_angle' ? v < thr - LIMIT_TOL : v > thr + LIMIT_TOL);
      let level: 'advertencia' | 'alto' | null = null;
      if (past(l.angle)) level = l.severity;
      else if (l.warn_angle != null && past(l.warn_angle)) level = 'advertencia';
      if (!level) continue;
      const text = past(l.angle)
        ? `${JOINT_LABEL[l.joint]} a ${Math.round(v)}°: tu entrenador fijó ${limitText(l)}`
        : `${JOINT_LABEL[l.joint]} a ${Math.round(v)}°: te acercas a tu límite (${limitText(l)})`;
      if (!alert || (alert.level === 'advertencia' && level === 'alto')) alert = { level, text };
      if (counting) {
        const cur = this.repHits[l.id];
        const worse = !cur || (l.limit_kind === 'min_angle' ? v < cur.worst : v > cur.worst);
        const lvl = cur?.level === 'alto' || level === 'alto' ? 'alto' : 'advertencia';
        this.repHits[l.id] = {
          limit_id: l.id, joint: l.joint, limit_kind: l.limit_kind, angle: l.angle, level: lvl,
          worst: worse ? v : cur.worst, frames: (cur?.frames ?? 0) + 1,
        };
      }
    }
    return alert;
  }

  // ---------- frame ----------
  process(frame: PoseFrame, W: number, H: number, t: number, now: number, pixels: Pixels | null): FrameOutput {
    const out: FrameOutput = { target: null, others: [], measures: null, hint: '', liveAlert: null, match: null, repsChanged: false };
    if (!frame.landmarks.length) { out.hint = 'No detecto a ninguna persona en el cuadro.'; return out; }
    this.pix = pixels;
    const { lm, others, locking } = this.pickTarget(frame, now);
    out.others = others;
    if (!lm) {
      if (this.target) {
        if (this.lostSince == null) this.lostSince = now;
        out.hint = 'Persona perdida: vuelve al cuadro. Las demás personas se ignoran.';
      } else out.hint = 'Aléjate hasta que se vea tu cuerpo completo, de cabeza a pies, para fijarte.';
      out.match = this.target ? 0 : null;
      return out;
    }
    this.lostSince = null;
    out.target = lm;
    out.match = this.target ? this.lastMatch : null;
    if (locking) out.hint = 'Fijando persona… quédate quieto un momento.';

    const raw = this.measures(lm, W, H);
    const jk = this.spec.joint;
    const jump = this.prevRaw ? Math.abs((raw as any)[jk] - (this.prevRaw as any)[jk]) : 0;
    this.prevRaw = raw;
    const okFrame = raw.vis >= MIN_VIS && raw.jv >= 0.5 && jump <= MAX_JUMP && (!this.needsFoot || raw.fv >= 0.35);
    const m = okFrame ? this.smooth(raw) : this.sm ?? this.smooth(raw);
    out.measures = m;
    if (!locking && raw.vis < 0.5) out.hint = 'Se ve poco el cuerpo: graba de lado, cuerpo completo y con buena luz.';
    else if (!locking && this.needsFoot && raw.fv < 0.35) out.hint = 'No veo bien el pie: baja la cámara a la altura de los tobillos y usa buena luz.';
    else if (!locking && this.spec.relative && this.st.base == null && this.locked) out.hint = 'Quédate quieto 1 segundo en la posición inicial para calibrar…';

    // Diagnóstico para el modo prueba del entrenador: por qué cuenta o no cuenta.
    {
      const why: string[] = [];
      if (raw.vis < MIN_VIS) why.push('cuerpo poco visible');
      if (raw.jv < 0.5) why.push('cadera/rodilla/tobillo poco visibles');
      if (jump > MAX_JUMP) why.push('salto brusco de la detección');
      if (this.needsFoot && raw.fv < 0.35) why.push('pie poco visible');
      const j = this.spec.joint;
      const base = this.st.base as number | undefined;
      const state = !this.target
        ? 'buscando persona'
        : why.length
          ? 'cuadro descartado'
          : this.spec.kind === 'hold'
            ? this.st.phase
            : this.spec.relative && base == null
              ? 'calibrando (quieto)'
              : this.st.phase === 'idle'
                ? 'esperando posición inicial'
                : this.st.phase === 'rest'
                  ? 'listo: haz la repetición'
                  : 'midiendo repetición';
      this.diag = { state, why, fv: raw.fv, jv: raw.jv, value: (m as any)[j], base: base ?? null, joint: j };
    }

    const before = this.reps.length;
    if (okFrame && this.target) {
      if (this.spec.kind === 'hold') this.stepHold(m, t);
      else this.stepReps(m, t);
      out.liveAlert = this.checkLimits(m);
    }
    out.repsChanged = this.reps.length !== before;
    return out;
  }

  get phase(): string {
    return this.st.phase;
  }

  /** Cierra una serie isométrica en curso (al detener). */
  finish() {
    if (this.spec.kind === 'hold') this.closeHold();
  }

  summary(): AnalysisSummary {
    const evals = this.reps.map((r) => ({ ...evaluateRep(this.spec, r), t1: r.t1, t2: r.t2, hold: r.hold }));
    const cnt: Record<string, { label: string; fix: string; count: number; w: number }> = {};
    for (const e of evals)
      for (const c of e.checks)
        if (c.status) {
          cnt[c.id] ??= { label: c.label, fix: c.fix, count: 0, w: 0 };
          cnt[c.id].count++;
          cnt[c.id].w += c.status + (c.fromLimit ? 2 : 0);
        }
    const plan = Object.values(cnt).sort((a, b) => b.w - a.w).slice(0, 3).map(({ label, fix, count }) => ({ label, fix, count }));
    return {
      reps_count: this.reps.length,
      avg_score: evals.length ? Math.round(evals.reduce((s, e) => s + e.score, 0) / evals.length) : null,
      plan,
      reps: evals,
    };
  }

  violations(): LimitHit[] {
    return this.reps.flatMap((r, i) => r.hits.map((h) => ({ ...h, rep: i + 1 }) as LimitHit & { rep: number }));
  }
}
