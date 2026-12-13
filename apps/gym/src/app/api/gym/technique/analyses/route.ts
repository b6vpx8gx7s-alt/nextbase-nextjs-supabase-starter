import { NextResponse } from 'next/server';
import { createGymAdminClient } from '../../_helpers';
import { getActor, loadEffectiveSpecs } from '@/lib/technique/server';

const FIELDS =
  'id, client_id, exercise_id, template, recorded_role, reps_count, avg_score, results, limit_violations, violations_count, trainer_feedback, feedback_at, client_seen_at, created_at, exercises(nombre)';

// GET /api/gym/technique/analyses?client_id=... (entrenador) — el cliente ve solo los suyos
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const actor = await getActor(searchParams.get('client_id'));
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!actor.clientId) return NextResponse.json({ error: 'client_id requerido' }, { status: 400 });

    const { data, error } = await createGymAdminClient()
      .from('gym_technique_analyses')
      .select(FIELDS)
      .eq('client_id', actor.clientId)
      .eq('business_id', actor.businessId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return NextResponse.json({ analyses: data ?? [] });
  } catch (err) {
    console.error('[GET /api/gym/technique/analyses]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

// POST /api/gym/technique/analyses
// Body: { exercise_id, client_id? (entrenador), summary, violations }
// Solo se guardan números (ángulos, tiempos, puntajes). El video nunca sale del dispositivo.
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      exercise_id?: string;
      client_id?: string;
      summary?: { reps_count?: number; avg_score?: number | null; plan?: unknown[]; reps?: unknown[] };
      violations?: unknown[];
    };
    const actor = await getActor(body.client_id ?? null);
    if (!actor) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!actor.clientId) return NextResponse.json({ error: 'client_id requerido' }, { status: 400 });
    if (!body.exercise_id || !body.summary) return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 });

    const raw = JSON.stringify(body.summary);
    if (raw.length > 200_000) return NextResponse.json({ error: 'Resultado demasiado grande' }, { status: 413 });

    const admin = createGymAdminClient();
    const specs = await loadEffectiveSpecs(admin, [body.exercise_id], actor.businessId);
    const spec = specs[body.exercise_id];
    if (!spec?.analyzable) return NextResponse.json({ error: 'Ejercicio no analizable' }, { status: 400 });

    const violations = Array.isArray(body.violations) ? body.violations.slice(0, 200) : [];
    const repsCount = Math.max(0, Math.min(500, Math.round(Number(body.summary.reps_count) || 0)));
    const avg = body.summary.avg_score == null ? null : Math.max(0, Math.min(100, Number(body.summary.avg_score)));

    const { data, error } = await admin
      .from('gym_technique_analyses')
      .insert({
        business_id: actor.businessId,
        client_id: actor.clientId,
        exercise_id: body.exercise_id,
        template: spec.template,
        recorded_by: actor.userId,
        recorded_role: actor.type === 'trainer' ? 'entrenador' : 'cliente',
        reps_count: repsCount,
        avg_score: avg,
        results: { plan: body.summary.plan ?? [], reps: body.summary.reps ?? [] },
        limit_violations: violations,
        violations_count: violations.length,
        client_seen_at: actor.type === 'client' ? new Date().toISOString() : null,
      })
      .select(FIELDS)
      .single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ analysis: data }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/gym/technique/analyses]', err);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
