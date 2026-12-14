import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { createGymAdminClient, getClientAndContext } from '../../../../_helpers';
import { loadSpecPair, loadTemplates, writeOwnRow, type TemplateRow } from '@/lib/technique/specs-admin';
import { parseSpec, SpecError } from '@/lib/technique/validate';

export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;

function buildPrompt(ex: { nombre: string; patron: string | null; equipo: string | null; grupo_muscular: string | null; descripcion_breve: string | null }, templates: TemplateRow[]) {
  const tpl = templates
    .map((t) => {
      const s = t.spec;
      const head = t.kind === 'hold' ? 'isométrico (línea del cuerpo)' : `${s.joint} ${s.mode === 'up' ? 'sube' : 'baja'} ${s.rest}→${s.peak}`;
      return `- ${t.key}: ${t.name} · vista ${t.camera_view} · ${head} · reglas: ${s.rules.map((r) => r.label).join(', ')}`;
    })
    .join('\n');
  return `Eres un entrenador experto en biomecánica. Configuras el análisis automático de técnica por video para una app de gimnasio.
El análisis usa MediaPipe Pose en un video 2D grabado con el celular y mide ángulos así:
- knee: cadera–rodilla–tobillo (180° = pierna estirada)
- hip: hombro–cadera–rodilla (180° = cuerpo recto; 90° = sentado)
- elbow: hombro–codo–muñeca (180° = brazo estirado)
- shoulder: cadera–hombro–codo (0° = brazo pegado al cuerpo, 90° = al frente u horizontal, 180° = sobre la cabeza)
- torso: inclinación del tronco respecto a la vertical (0° = erguido, 90° = horizontal o acostado)
- body: línea hombro–cadera–tobillo (180° = recto)
- ankle: rodilla–tobillo–punta del pie (90–100° = pie plano, 130–150° = en puntas de pie; el pie se detecta peor, úsalo solo si el movimiento es del tobillo)
Una repetición se cuenta con la articulación principal: en modo "down" el ángulo parte por encima de "rest" y debe bajar de "peak"; en modo "up" parte por debajo de "rest" y debe subir de "peak".
Métricas de las reglas: ext (el valor extremo de la repetición en la articulación principal), t1 (segundos hasta el extremo), t2 (segundos de regreso), atExt.X (ángulo X en el momento extremo), max.X / min.X / range.X (máximo, mínimo o recorrido de X durante la repetición), lineDev (desviación de la línea del cuerpo).
Cada regla tiene ok [mín, máx] (zona verde) y warn [mín, máx] (zona amarilla, debe contener a la verde); usa null para un extremo abierto.

Plantillas disponibles:
${tpl}

Ejercicio a configurar:
- Nombre: ${ex.nombre}
- Patrón: ${ex.patron ?? 'sin dato'}
- Equipo: ${ex.equipo ?? 'sin dato'}
- Grupo muscular: ${ex.grupo_muscular ?? 'sin dato'}
- Descripción: ${ex.descripcion_breve ?? 'sin dato'}

Decide UNA opción:
1) "template": si una plantilla describe bien el movimiento (es lo preferido).
2) "custom": solo si ninguna plantilla encaja pero el movimiento es claro en un plano visible y lo domina una articulación. Solo repeticiones ("kind":"reps").
3) "no": si el video 2D no puede medirlo con fiabilidad (rotaciones, movimientos en plano horizontal, explosivos, estiramientos, articulaciones pequeñas como muñeca o escápula, máquinas que tapan el cuerpo, movimientos alternos o combinados) o si el nombre no es un ejercicio reconocible.
Sé conservador: es mejor "no" que una ficha que cuente mal.

Responde SOLO con JSON válido, sin texto adicional, con una de estas formas:
{"decision":"template","template":"<key>","motivo":"<una frase>"}
{"decision":"custom","motivo":"<una frase>","spec":{"kind":"reps","camera_view":"lateral|frontal","joint":"knee|hip|elbow|shoulder|torso|ankle","mode":"down|up","rest":<n>,"peak":<n>,"ph1":"<fase 1>","ph2":"<fase 2>","rules":[{"id":"<id>","label":"<nombre corto>","metric":"<métrica>","ok":[<n|null>,<n|null>],"warn":[<n|null>,<n|null>],"fix":"<corrección en una frase, tuteando>"}]}}
{"decision":"no","motivo":"<una frase para el entrenador>"}
Reglas obligatorias para "custom":
- Incluye una regla con metric "ext" y entre 2 y 4 reglas en total, en español.
- "rest" y "peak" deben separarse al menos 20°. En modo "down": rest > peak (el ángulo de partida es mayor que rest y baja de peak). En modo "up": peak > rest.
- Elige como articulación principal la que más ángulo recorre en el ejercicio (mínimo unos 40° de recorrido). Si ninguna recorre tanto, responde "no".
- En cada regla, warn contiene a ok: si ok es [null, 90], warn es [null, ≥90]; si ok es [160, null], warn es [≤160, null].`;
}

function extractJSON(text: string): Record<string, unknown> {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new SpecError('La IA no devolvió una ficha válida. Intenta de nuevo.');
  return JSON.parse(text.slice(a, b + 1));
}

// POST /api/gym/technique/specs/[exerciseId]/generate — propuesta de ficha con IA (solo entrenador).
// Se guarda como borrador del negocio; el entrenador la revisa y la aprueba.
export async function POST(_req: Request, { params }: { params: Promise<{ exerciseId: string }> }) {
  try {
    const { exerciseId } = await params;
    if (!UUID.test(exerciseId)) return NextResponse.json({ error: 'Ejercicio inválido' }, { status: 400 });
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'La IA no está configurada' }, { status: 503 });

    const admin = createGymAdminClient();
    const { data: ex } = await admin
      .from('exercises')
      .select('id, nombre, patron, equipo, grupo_muscular, descripcion_breve')
      .eq('id', exerciseId)
      .or(`business_id.is.null,business_id.eq.${ctx.businessId}`)
      .maybeSingle();
    if (!ex) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    const [templates, { own }] = await Promise.all([loadTemplates(admin), loadSpecPair(admin, exerciseId, ctx.businessId)]);
    if (own?.status === 'aprobado')
      return NextResponse.json({ error: 'Esta ficha ya está aprobada. Restáurala si quieres generarla de nuevo.' }, { status: 409 });

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const tpl = Object.fromEntries(templates.map((t) => [t.key, t]));
    type Proposal =
      | { decision: 'template'; template: string; motivo: string | null }
      | { decision: 'custom'; spec: ReturnType<typeof parseSpec>; motivo: string | null }
      | { decision: 'no'; motivo: string | null };

    // La IA tiene hasta 3 intentos: si su propuesta no pasa el validador, se le
    // devuelve el motivo exacto para que la corrija. Nunca se guarda algo inválido.
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: buildPrompt(ex, templates) }];
    let proposal: Proposal | null = null;
    let lastError = 'respuesta vacía';
    for (let attempt = 0; attempt < 3 && !proposal; attempt++) {
      const msg = await anthropic.messages.create({ model: 'claude-sonnet-4-6', max_tokens: 1500, messages });
      const raw = msg.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
      try {
        const out = extractJSON(raw);
        const motivo = typeof out.motivo === 'string' ? out.motivo.slice(0, 200) : null;
        if (out.decision === 'template') {
          if (typeof out.template !== 'string' || !tpl[out.template]) throw new SpecError(`La plantilla "${String(out.template)}" no existe. Usa una de la lista.`);
          proposal = { decision: 'template', template: out.template, motivo };
        } else if (out.decision === 'custom') {
          proposal = { decision: 'custom', spec: parseSpec(out.spec), motivo };
        } else if (out.decision === 'no') {
          proposal = { decision: 'no', motivo };
        } else {
          throw new SpecError('El campo "decision" debe ser "template", "custom" o "no".');
        }
      } catch (e) {
        lastError = e instanceof SpecError ? e.message : 'El JSON no es válido.';
        messages.push({ role: 'assistant', content: raw || '{}' });
        messages.push({ role: 'user', content: `Tu propuesta fue rechazada por el validador: ${lastError}\nCorrígela (o elige una plantilla, o responde "no" si no es medible) y responde SOLO con el JSON.` });
      }
    }
    if (!proposal) throw new SpecError(`La IA no logró una ficha coherente (${lastError}). Asígnale una plantilla manualmente.`);
    const motivo = proposal.motivo;

    let result: { decision: 'template' | 'custom' | 'no'; template?: string; motivo: string | null };
    if (proposal.decision === 'template') {
      const t = tpl[proposal.template];
      await writeOwnRow(admin, exerciseId, ctx.businessId, {
        template: t.key, spec: {}, kind: t.kind, camera_view: t.camera_view,
        analyzable: true, not_analyzable_reason: null, source: 'ia', status: 'borrador', approved_by: null, approved_at: null,
      });
      result = { decision: 'template', template: t.key, motivo };
    } else if (proposal.decision === 'custom') {
      const spec = proposal.spec;
      await writeOwnRow(admin, exerciseId, ctx.businessId, {
        template: null, spec: { ...spec }, kind: spec.kind, camera_view: spec.camera_view,
        analyzable: true, not_analyzable_reason: null, source: 'ia', status: 'borrador', approved_by: null, approved_at: null,
      });
      result = { decision: 'custom', motivo };
    } else {
      await writeOwnRow(admin, exerciseId, ctx.businessId, {
        template: null, spec: {}, kind: 'reps', camera_view: 'lateral',
        analyzable: false, not_analyzable_reason: motivo ?? 'La IA considera que el video no puede medirlo con fiabilidad.',
        source: 'ia', status: 'borrador', approved_by: null, approved_at: null,
      });
      result = { decision: 'no', motivo };
    }
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error('[POST /api/gym/technique/specs/:id/generate]', err);
    return NextResponse.json({ error: 'No se pudo generar la ficha. Intenta de nuevo.' }, { status: 500 });
  }
}
