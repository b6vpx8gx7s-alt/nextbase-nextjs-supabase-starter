import { NextResponse } from 'next/server';
import { createGymAdminClient, getClientAndContext } from '../../_helpers';
import {
  categoryOf,
  loadAllSpecRows,
  loadRoutineUsage,
  loadTemplates,
  loadVisibleExercises,
  type SpecCategory,
  type SpecRowFull,
} from '@/lib/technique/specs-admin';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// GET /api/gym/technique/specs?q=&filter=rutinas|beta|aprobado|desactivado|no|todos&template=&offset=
// Solo entrenadores. Lista las fichas de análisis tal como las ve su negocio.
export async function GET(request: Request) {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const q = norm((searchParams.get('q') ?? '').trim()).slice(0, 80);
    const filter = searchParams.get('filter') ?? 'rutinas';
    const template = searchParams.get('template') ?? '';
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);
    const LIMIT = 40;

    const admin = createGymAdminClient();
    const [exercises, rows, usage, templates] = await Promise.all([
      loadVisibleExercises(admin, ctx.businessId),
      loadAllSpecRows(admin, ctx.businessId),
      loadRoutineUsage(admin, ctx.businessId),
      loadTemplates(admin),
    ]);
    const tpl = Object.fromEntries(templates.map((t) => [t.key, t]));
    const byEx: Record<string, { global: SpecRowFull | null; own: SpecRowFull | null }> = {};
    for (const r of rows) {
      const e = (byEx[r.exercise_id] ??= { global: null, own: null });
      if (r.business_id) e.own = r;
      else e.global = r;
    }

    const all = exercises.map((e) => {
      const pair = byEx[e.id] ?? { global: null, own: null };
      const row = pair.own ?? pair.global;
      const category: SpecCategory = categoryOf(row, tpl);
      return {
        exercise_id: e.id,
        nombre: e.nombre,
        patron: e.patron,
        equipo: e.equipo,
        own_exercise: !!e.business_id,
        category,
        template: row?.template ?? null,
        template_name: row?.template ? tpl[row.template]?.name ?? row.template : row?.spec?.rules?.length ? 'Ficha propia' : null,
        reason: category === 'no' ? row?.not_analyzable_reason ?? 'Sin ficha de análisis.' : null,
        source: row?.source ?? null,
        customized: !!pair.own,
        uses: usage[e.id] ?? 0,
      };
    });

    const counts = { rutinas: 0, beta: 0, aprobado: 0, desactivado: 0, no: 0, todos: all.length };
    for (const x of all) {
      counts[x.category]++;
      if (x.uses) counts.rutinas++;
    }

    const filtered = all
      .filter((x) => (filter === 'todos' ? true : filter === 'rutinas' ? x.uses > 0 : x.category === filter))
      .filter((x) => !template || x.template === template)
      .filter((x) => !q || norm(x.nombre).includes(q))
      .sort((a, b) => b.uses - a.uses || a.nombre.localeCompare(b.nombre, 'es'));

    return NextResponse.json({
      items: filtered.slice(offset, offset + LIMIT),
      total: filtered.length,
      counts,
      templates: templates.map((t) => ({ key: t.key, name: t.name })),
    });
  } catch (err) {
    console.error('[GET /api/gym/technique/specs]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
