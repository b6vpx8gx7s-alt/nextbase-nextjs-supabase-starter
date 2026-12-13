import { NextResponse } from 'next/server';
import { createGymAdminClient } from '../../../_helpers';
import { getActor } from '@/lib/technique/server';

// PATCH /api/gym/technique/analyses/[id]
// Entrenador: { trainer_feedback } — Cliente: { seen: true } para marcar el comentario como leído.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await request.json()) as { trainer_feedback?: string; seen?: boolean };
    const actor = await getActor(null);
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const admin = createGymAdminClient();
    let query = admin.from('gym_technique_analyses').select('id, client_id').eq('id', id).eq('business_id', actor.businessId);
    if (actor.type === 'client') query = query.eq('client_id', actor.clientId);
    const { data: current } = await query.maybeSingle();
    if (!current) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    let update: Record<string, unknown>;
    if (actor.type === 'trainer') {
      const text = (body.trainer_feedback ?? '').trim().slice(0, 2000);
      update = text
        ? { trainer_feedback: text, feedback_by: actor.userId, feedback_at: new Date().toISOString(), client_seen_at: null }
        : { trainer_feedback: null, feedback_by: null, feedback_at: null };
    } else {
      if (!body.seen) return NextResponse.json({ error: 'Nada que actualizar' }, { status: 400 });
      update = { client_seen_at: new Date().toISOString() };
    }

    const { data, error } = await admin
      .from('gym_technique_analyses')
      .update(update)
      .eq('id', id)
      .select('id, trainer_feedback, feedback_at, client_seen_at')
      .single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ analysis: data });
  } catch (err) {
    console.error('[PATCH /api/gym/technique/analyses/[id]]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
