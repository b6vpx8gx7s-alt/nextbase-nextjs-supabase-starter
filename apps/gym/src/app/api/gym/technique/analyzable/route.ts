import { NextResponse } from 'next/server';
import { createGymAdminClient } from '../../_helpers';
import { getActor, loadEffectiveSpecs } from '@/lib/technique/server';

// GET /api/gym/technique/analyzable?ids=uuid,uuid
// Qué ejercicios de una rutina se pueden analizar por video.
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const ids = (searchParams.get('ids') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
      .slice(0, 100);

    const actor = await getActor(null);
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const specs = await loadEffectiveSpecs(createGymAdminClient(), ids, actor.businessId);
    const result = Object.fromEntries(
      Object.values(specs).map((s) => [
        s.exercise_id,
        { analyzable: s.analyzable, status: s.status, camera_view: s.spec?.camera_view ?? null, reason: s.not_analyzable_reason },
      ])
    );
    return NextResponse.json({ exercises: result });
  } catch (err) {
    console.error('[GET /api/gym/technique/analyzable]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
