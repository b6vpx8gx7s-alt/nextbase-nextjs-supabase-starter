import { NextResponse } from 'next/server';
import { createGymAdminClient, getClientAndContext } from '../../../_helpers';
import { categoryOf, loadSpecPair, loadTemplates, resolveSpec, writeOwnRow } from '@/lib/technique/specs-admin';
import { parseRuleOverrides, parseSpec, SpecError } from '@/lib/technique/validate';

const UUID = /^[0-9a-f-]{36}$/i;

async function loadExercise(admin: ReturnType<typeof createGymAdminClient>, exerciseId: string, businessId: string) {
  const { data } = await admin
    .from('exercises')
    .select('id, nombre, patron, equipo, grupo_muscular, descripcion_breve, business_id')
    .eq('id', exerciseId)
    .or(`business_id.is.null,business_id.eq.${businessId}`)
    .maybeSingle();
  return data;
}

async function detail(admin: ReturnType<typeof createGymAdminClient>, exerciseId: string, businessId: string) {
  const [exercise, pair, templates] = await Promise.all([
    loadExercise(admin, exerciseId, businessId),
    loadSpecPair(admin, exerciseId, businessId),
    loadTemplates(admin),
  ]);
  if (!exercise) return null;
  const tpl = Object.fromEntries(templates.map((t) => [t.key, t]));
  const row = pair.own ?? pair.global;
  const { base, spec } = resolveSpec(row, tpl);
  return {
    exercise: { id: exercise.id, nombre: exercise.nombre, patron: exercise.patron, equipo: exercise.equipo },
    category: categoryOf(row, tpl),
    status: row?.status ?? 'borrador',
    template: row?.template ?? null,
    source: row?.source ?? null,
    reason: row?.not_analyzable_reason ?? null,
    customized: !!pair.own,
    approved_at: row?.approved_at ?? null,
    base,
    spec,
    templates: templates.map((t) => ({ key: t.key, name: t.name, camera_view: t.camera_view })),
  };
}

// GET /api/gym/technique/specs/[exerciseId] — ficha efectiva + plantilla base (solo entrenador)
export async function GET(_req: Request, { params }: { params: Promise<{ exerciseId: string }> }) {
  try {
    const { exerciseId } = await params;
    if (!UUID.test(exerciseId)) return NextResponse.json({ error: 'Ejercicio inválido' }, { status: 400 });
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    const d = await detail(createGymAdminClient(), exerciseId, ctx.businessId);
    if (!d) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    return NextResponse.json(d);
  } catch (err) {
    console.error('[GET /api/gym/technique/specs/:id]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

// PATCH /api/gym/technique/specs/[exerciseId]
// { action: 'save', template?, rules?, spec?, approve? } | { action: 'approve' } | { action: 'deactivate' } | { action: 'reset' }
export async function PATCH(request: Request, { params }: { params: Promise<{ exerciseId: string }> }) {
  try {
    const { exerciseId } = await params;
    if (!UUID.test(exerciseId)) return NextResponse.json({ error: 'Ejercicio inválido' }, { status: 400 });
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });

    const admin = createGymAdminClient();
    if (!(await loadExercise(admin, exerciseId, ctx.businessId))) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const [{ global, own }, templates] = await Promise.all([loadSpecPair(admin, exerciseId, ctx.businessId), loadTemplates(admin)]);
    const tpl = Object.fromEntries(templates.map((t) => [t.key, t]));
    const current = own ?? global;
    const approvedFields = (on: boolean) =>
      on ? { status: 'aprobado' as const, approved_by: ctx.userId, approved_at: new Date().toISOString() } : { status: 'borrador' as const, approved_by: null, approved_at: null };

    switch (body.action) {
      case 'reset': {
        if (own) await admin.from('exercise_analysis_specs').delete().eq('id', own.id).eq('business_id', ctx.businessId);
        break;
      }
      case 'deactivate': {
        await writeOwnRow(admin, exerciseId, ctx.businessId, {
          template: current?.template ?? null,
          spec: current?.spec ?? {},
          kind: current?.kind ?? 'reps',
          camera_view: current?.camera_view ?? 'lateral',
          analyzable: current?.analyzable ?? false,
          not_analyzable_reason: current?.not_analyzable_reason ?? null,
          source: current?.source ?? 'entrenador',
          status: 'desactivado',
          approved_by: null,
          approved_at: null,
        });
        break;
      }
      case 'approve': {
        if (!current || categoryOf({ ...current, status: 'borrador' }, tpl) === 'no')
          return NextResponse.json({ error: 'Este ejercicio no tiene una ficha analizable. Asígnale una plantilla o genérala con IA primero.' }, { status: 400 });
        await writeOwnRow(admin, exerciseId, ctx.businessId, {
          template: current.template,
          spec: current.spec ?? {},
          kind: current.kind,
          camera_view: current.camera_view,
          analyzable: true,
          not_analyzable_reason: null,
          source: current.source,
          ...approvedFields(true),
        });
        break;
      }
      case 'save': {
        let template = current?.template ?? null;
        let spec: Record<string, unknown> = {};
        let kind = current?.kind ?? 'reps';
        let camera_view = current?.camera_view ?? 'lateral';

        if (body.spec !== undefined) {
          // Ficha propia completa (sin plantilla)
          const parsed = parseSpec(body.spec);
          template = null;
          spec = { ...parsed };
          kind = parsed.kind;
          camera_view = parsed.camera_view;
        } else {
          if (typeof body.template === 'string' && body.template !== template) {
            if (!tpl[body.template]) return NextResponse.json({ error: 'Plantilla desconocida' }, { status: 400 });
            template = body.template;
          } else if (template && current?.spec?.rules && body.rules === undefined) {
            spec = { rules: current.spec.rules };
          }
          if (!template || !tpl[template]) return NextResponse.json({ error: 'Elige una plantilla' }, { status: 400 });
          const t = tpl[template];
          kind = t.kind;
          camera_view = t.camera_view;
          if (body.rules !== undefined) {
            const base = { ...t.spec, kind: t.kind, camera_view: t.camera_view };
            const overrides = parseRuleOverrides(body.rules, base).filter((o) => {
              const b = base.rules.find((r) => r.id === o.id)!;
              return JSON.stringify([b.ok, b.warn]) !== JSON.stringify([o.ok, o.warn]);
            });
            spec = overrides.length ? { rules: overrides } : {};
          }
        }
        await writeOwnRow(admin, exerciseId, ctx.businessId, {
          template,
          spec,
          kind,
          camera_view,
          analyzable: true,
          not_analyzable_reason: null,
          source: 'entrenador',
          ...approvedFields(body.approve === true),
        });
        break;
      }
      default:
        return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });
    }

    return NextResponse.json(await detail(admin, exerciseId, ctx.businessId));
  } catch (err) {
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('[PATCH /api/gym/technique/specs/:id]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
