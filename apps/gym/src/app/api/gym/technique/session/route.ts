import { NextResponse } from 'next/server';
import { createGymAdminClient } from '../../_helpers';
import { getActor, loadEffectiveSpecs, loadLimitsFor } from '@/lib/technique/server';

// GET /api/gym/technique/session?exercise_id=...&client_id=... (client_id solo para entrenadores)
// Devuelve la ficha efectiva del ejercicio + los límites del cliente que aplican.
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const exerciseId = searchParams.get('exercise_id');
    if (!exerciseId) return NextResponse.json({ error: 'exercise_id requerido' }, { status: 400 });

    const actor = await getActor(searchParams.get('client_id'));
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    // Sin client_id solo puede entrar el entrenador, en modo prueba (no se guarda nada ni aplica límites).
    if (!actor.clientId && actor.type !== 'trainer') return NextResponse.json({ error: 'client_id requerido' }, { status: 400 });

    const admin = createGymAdminClient();
    const specs = await loadEffectiveSpecs(admin, [exerciseId], actor.businessId);
    const spec = specs[exerciseId];
    const limits = spec?.analyzable && actor.clientId
      ? await loadLimitsFor(admin, actor.clientId, actor.businessId, exerciseId, spec.template)
      : [];

    return NextResponse.json({ spec, limits, role: actor.type });
  } catch (err) {
    console.error('[GET /api/gym/technique/session]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
