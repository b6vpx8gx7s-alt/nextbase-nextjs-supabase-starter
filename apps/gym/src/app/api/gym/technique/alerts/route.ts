import { NextResponse } from 'next/server';
import { createGymAdminClient, getClientAndContext } from '../../_helpers';

// GET /api/gym/technique/alerts — entrenador
// Análisis de los últimos 14 días con reps fuera de los límites y sin comentario del entrenador.
export async function GET() {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const since = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
    const { data, error } = await createGymAdminClient()
      .from('gym_technique_analyses')
      .select('id, client_id, reps_count, violations_count, limit_violations, created_at, gym_clients(nombre), exercises(nombre)')
      .eq('business_id', ctx.businessId)
      .gt('violations_count', 0)
      .is('trainer_feedback', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    return NextResponse.json({ alerts: data ?? [] });
  } catch (err) {
    console.error('[GET /api/gym/technique/alerts]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
