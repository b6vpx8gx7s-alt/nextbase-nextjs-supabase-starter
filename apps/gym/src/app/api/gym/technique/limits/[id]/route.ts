import { NextResponse } from 'next/server';
import { createGymAdminClient, getClientAndContext } from '../../../_helpers';
import { parseLimitBody } from '../validate';

const FIELDS = 'id, joint, side, limit_kind, angle, warn_angle, severity, applies_to, templates, exercise_ids, motivo, active, created_at';

// PATCH /api/gym/technique/limits/[id] — solo entrenador del negocio
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });

    const admin = createGymAdminClient();
    const { data: current } = await admin
      .from('gym_client_motion_limits')
      .select(FIELDS)
      .eq('id', id)
      .eq('business_id', ctx.businessId)
      .maybeSingle();
    if (!current) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    const parsed = parseLimitBody({ ...current, ...(await request.json()) });
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data, error } = await admin
      .from('gym_client_motion_limits')
      .update(parsed.value)
      .eq('id', id)
      .eq('business_id', ctx.businessId)
      .select(FIELDS)
      .single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ limit: data });
  } catch (err) {
    console.error('[PATCH /api/gym/technique/limits/[id]]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

// DELETE /api/gym/technique/limits/[id] — solo entrenador del negocio
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    const { error } = await createGymAdminClient()
      .from('gym_client_motion_limits')
      .delete()
      .eq('id', id)
      .eq('business_id', ctx.businessId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/gym/technique/limits/[id]]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
