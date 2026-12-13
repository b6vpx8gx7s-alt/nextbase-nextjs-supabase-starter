import { NextResponse } from 'next/server';
import { createGymAdminClient } from '../../_helpers';
import { getActor } from '@/lib/technique/server';
import { parseLimitBody } from './validate';

const FIELDS = 'id, joint, side, limit_kind, angle, warn_angle, severity, applies_to, templates, exercise_ids, motivo, active, created_at';

// GET /api/gym/technique/limits?client_id=...
// Entrenador: límites del cliente + plantillas disponibles. Cliente: sus propios límites.
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const actor = await getActor(searchParams.get('client_id'));
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!actor.clientId) return NextResponse.json({ error: 'client_id requerido' }, { status: 400 });

    const admin = createGymAdminClient();
    const [{ data: limits, error }, { data: templates }] = await Promise.all([
      admin
        .from('gym_client_motion_limits')
        .select(FIELDS)
        .eq('client_id', actor.clientId)
        .eq('business_id', actor.businessId)
        .order('created_at'),
      admin.from('exercise_analysis_templates').select('key, name').order('name'),
    ]);
    if (error) throw new Error(error.message);
    return NextResponse.json({ limits: limits ?? [], templates: templates ?? [] });
  } catch (err) {
    console.error('[GET /api/gym/technique/limits]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

// POST /api/gym/technique/limits — solo entrenador
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const actor = await getActor(body?.client_id);
    if (!actor || actor.type !== 'trainer' || !actor.clientId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }
    const parsed = parseLimitBody(body);
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data, error } = await createGymAdminClient()
      .from('gym_client_motion_limits')
      .insert({ ...parsed.value, business_id: actor.businessId, client_id: actor.clientId, created_by: actor.userId })
      .select(FIELDS)
      .single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ limit: data }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/gym/technique/limits]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
