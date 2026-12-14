'use client';

import type { Joint } from '@/lib/technique/types';
import { ANGLE_REFERENCE, JOINT_LABEL } from '@/lib/technique/types';

interface Props {
  joint: Joint;
  limitKind: 'min_angle' | 'max_angle';
  angle: number;
  warnAngle?: number | null;
}

const W = 240, H = 170, CX = 120, CY = 80, R = 62;
const rad = (d: number) => (d * Math.PI) / 180;
const pt = (deg: number, r = R) => ({ x: CX + r * Math.cos(rad(deg)), y: CY + r * Math.sin(rad(deg)) });

// Ángulo en pantalla (0° = derecha, 90° = abajo) del segmento fijo y del móvil
// para cada articulación, y hacia dónde crece el ángulo.
function geometry(joint: Joint) {
  switch (joint) {
    case 'knee': return { fixed: 90, dir: 1, fixedLabel: 'pierna', movingLabel: 'muslo', max: 180 };
    case 'hip': return { fixed: 90, dir: -1, fixedLabel: 'muslo', movingLabel: 'torso', max: 180 };
    case 'elbow': return { fixed: 90, dir: 1, fixedLabel: 'brazo', movingLabel: 'antebrazo', max: 180 };
    case 'shoulder': return { fixed: 90, dir: -1, fixedLabel: 'torso', movingLabel: 'brazo', max: 180 };
    case 'torso': return { fixed: -90, dir: 1, fixedLabel: 'vertical', movingLabel: 'torso', max: 90 };
    // Pierna hacia arriba; a 90° el pie queda horizontal y al subir en puntas apunta hacia abajo.
    case 'ankle': return { fixed: -90, dir: 1, fixedLabel: 'pierna', movingLabel: 'pie', max: 180 };
  }
}

function wedge(fromDeg: number, toDeg: number, r: number) {
  const a = pt(fromDeg, r), b = pt(toDeg, r);
  const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
  const sweep = toDeg > fromDeg ? 1 : 0;
  return `M${CX},${CY} L${a.x},${a.y} A${r},${r} 0 ${large} ${sweep} ${b.x},${b.y} Z`;
}

/**
 * Dibujo de referencia: muestra la articulación con el ángulo límite y, en rojo,
 * la zona que el cliente no debe pasar. Se actualiza mientras el entrenador escribe.
 */
export function AngleDiagram({ joint, limitKind, angle, warnAngle }: Props) {
  const g = geometry(joint);
  const a = Math.max(0, Math.min(g.max, Number.isFinite(angle) ? angle : 0));
  const toScreen = (deg: number) => g.fixed + g.dir * deg;
  const lim = toScreen(a);
  const forbidden = limitKind === 'min_angle' ? wedge(g.fixed, lim, R - 6) : wedge(lim, toScreen(g.max), R - 6);
  const end = pt(lim);
  const fixedEnd = pt(g.fixed);
  const label = pt(toScreen(a / 2), 30);
  const warn = warnAngle != null && Number.isFinite(warnAngle) ? pt(toScreen(Math.max(0, Math.min(g.max, warnAngle)))) : null;
  const isTorso = joint === 'torso';

  return (
    <figure className="flex flex-col items-center gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:items-center">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full max-w-[240px] shrink-0" role="img" aria-label={`Referencia de ángulo de ${JOINT_LABEL[joint].toLowerCase()}: límite ${a}°`}>
        {/* zona prohibida */}
        <path d={forbidden} fill="rgba(239,68,68,0.18)" stroke="rgba(239,68,68,0.5)" strokeWidth={1} />
        {/* segmento fijo */}
        <line x1={CX} y1={CY} x2={fixedEnd.x} y2={fixedEnd.y} stroke="currentColor" strokeOpacity={isTorso ? 0.35 : 0.55} strokeWidth={isTorso ? 2 : 6} strokeDasharray={isTorso ? '4 4' : undefined} strokeLinecap="round" />
        {/* aviso previo */}
        {warn && <line x1={CX} y1={CY} x2={warn.x} y2={warn.y} stroke="#f59e0b" strokeWidth={2} strokeDasharray="5 4" strokeLinecap="round" />}
        {/* segmento en el límite */}
        <line x1={CX} y1={CY} x2={end.x} y2={end.y} stroke="#ef4444" strokeWidth={6} strokeLinecap="round" />
        <circle cx={CX} cy={CY} r={7} fill="#3fd0c9" />
        <text x={label.x} y={label.y + 4} textAnchor="middle" fontSize={13} fontWeight={700} fill="currentColor">{a}°</text>
        <text x={fixedEnd.x + (isTorso ? 8 : 0)} y={fixedEnd.y + (g.fixed === 90 ? 16 : -6)} textAnchor={isTorso ? 'start' : 'middle'} fontSize={10} fill="currentColor" fillOpacity={0.6}>{g.fixedLabel}</text>
        <text x={end.x + (end.x >= CX ? 6 : -6)} y={end.y - 6} textAnchor={end.x >= CX ? 'start' : 'end'} fontSize={10} fill="#ef4444">{g.movingLabel}</text>
      </svg>
      <figcaption className="space-y-1 text-xs text-muted-foreground">
        <p><b className="text-foreground">{JOINT_LABEL[joint]}:</b> {ANGLE_REFERENCE[joint]}</p>
        <p><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-red-500/40 align-middle" />Zona que el cliente no debe pasar.</p>
        {warn && <p><span className="mr-1 inline-block h-0.5 w-3 bg-amber-500 align-middle" />Desde aquí recibe un aviso amarillo.</p>}
      </figcaption>
    </figure>
  );
}
